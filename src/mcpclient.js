// Outbound Streamable-HTTP MCP client manager. Persists server configs, never exposes tokens.
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const PROTOCOL_VERSION = '2025-03-26';
const CLIENT_INFO = { name: 'athena', version: '1.5.0' };
const MAX_SERVERS = 10;
const MAX_URL = 500;
const MAX_NAME = 40;
const MAX_TOKEN = 300;
const MAX_RESPONSE = 2 * 1024 * 1024;
const MAX_TOOL_TEXT = 20000;
const TOOLS_TTL = 5 * 60 * 1000;
const TIMEOUT_MS = 15000;

const redact = (text, token) => {
  const s = String(text ?? '');
  return token ? s.split(token).join('[redacted]') : s;
};

function checkUrl(raw) {
  if (typeof raw !== 'string') throw new Error('url must be a string');
  const value = raw.trim();
  if (!value) throw new Error('url is required');
  if (value.length > MAX_URL) throw new Error(`url must be at most ${MAX_URL} characters`);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('url is not a valid URL');
  }
  const authority = value.slice(value.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (parsed.username || parsed.password || authority.includes('@')) {
    throw new Error('url must not include credentials');
  }
  if (parsed.protocol === 'https:') {
    // allowed
  } else if (parsed.protocol === 'http:') {
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
      throw new Error('http:// is only allowed for localhost or 127.0.0.1');
    }
  } else {
    throw new Error('url must use https:// or http://');
  }
  if (!parsed.hostname) throw new Error('url must include a hostname');
  return { value, href: parsed.href };
}

async function readText(res) {
  if (res && res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE) {
          try {
            await reader.cancel();
          } catch {}
          throw new Error('MCP response exceeded 2MB');
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {}
    }
    return Buffer.concat(chunks, total).toString('utf8');
  }
  const text = res && typeof res.text === 'function' ? await res.text() : '';
  if (Buffer.byteLength(text) > MAX_RESPONSE) throw new Error('MCP response exceeded 2MB');
  return text;
}

function parseResponse(text, contentType) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) throw new Error('MCP server returned an empty response');
  const firstLine = trimmed.split(/\r?\n/, 1)[0];
  const isSse = /text\/event-stream/i.test(contentType || '') || /^(data|event|id|retry):/.test(firstLine);
  if (isSse) {
    const data = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const m = /^data:\s*(.*)$/.exec(line);
      if (m && m[1].trim()) data.push(m[1].trim());
    }
    for (let i = data.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(data[i]);
      } catch {}
    }
    throw new Error('MCP server sent an invalid event stream');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error('MCP server returned invalid JSON');
  }
}

export function createMcpClient({ file, fetchImpl = (...a) => fetch(...a), clock = () => new Date() } = {}) {
  if (typeof file !== 'string' || !file.trim()) throw new Error('file is required');
  const servers = [];
  const cache = new Map();
  let seq = 0;

  const now = () => {
    const d = clock();
    return (d instanceof Date ? d : new Date(d)).getTime();
  };
  const nextId = () => ++seq;
  const toPublic = (s) => ({ id: s.id, name: s.name, url: s.url, enabled: s.enabled, created: s.created });

  function load() {
    let raw;
    try {
      raw = readFileSync(file, 'utf8');
    } catch {
      return;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }
    if (!data || !Array.isArray(data.servers)) return;
    const ids = new Set();
    const urls = new Set();
    for (const entry of data.servers) {
      if (servers.length >= MAX_SERVERS) break;
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.id !== 'string' || !entry.id || ids.has(entry.id)) continue;
      let normalized;
      try {
        normalized = checkUrl(entry.url);
      } catch {
        continue;
      }
      if (urls.has(normalized.href)) continue;
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!name || name.length > MAX_NAME) continue;
      const token = typeof entry.token === 'string' && entry.token.length <= MAX_TOKEN ? entry.token : '';
      servers.push({
        id: entry.id,
        name,
        url: normalized.value,
        token,
        enabled: entry.enabled !== false,
        created: typeof entry.created === 'string' ? entry.created : new Date(0).toISOString()
      });
      ids.add(entry.id);
      urls.add(normalized.href);
    }
  }

  function save() {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = file + '.new';
    writeFileSync(tmp, JSON.stringify({ servers }, null, 2) + '\n', { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
  }

  function find(serverId) {
    const server = servers.find((s) => s.id === serverId);
    if (!server) throw new Error('Unknown MCP server');
    return server;
  }

  load();

  function listServers() {
    return servers.map(toPublic);
  }

  function addServer({ name, url, token } = {}) {
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!cleanName || cleanName.length > MAX_NAME) {
      throw new Error(`name must be 1-${MAX_NAME} characters`);
    }
    const normalized = checkUrl(url);
    if (servers.some((s) => checkUrl(s.url).href === normalized.href)) {
      throw new Error('An MCP server with this URL already exists');
    }
    let cleanToken = '';
    if (token !== undefined && token !== null && token !== '') {
      if (typeof token !== 'string') throw new Error('token must be a string');
      if (token.length > MAX_TOKEN) throw new Error(`token must be at most ${MAX_TOKEN} characters`);
      cleanToken = token.trim();
    }
    if (servers.length >= MAX_SERVERS) throw new Error(`At most ${MAX_SERVERS} MCP servers are allowed`);
    const server = {
      id: randomUUID(),
      name: cleanName,
      url: normalized.value,
      token: cleanToken,
      enabled: true,
      created: new Date(now()).toISOString()
    };
    servers.push(server);
    save();
    return toPublic(server);
  }

  function removeServer(id) {
    const index = servers.findIndex((s) => s.id === id);
    if (index === -1) return false;
    servers.splice(index, 1);
    cache.delete(id);
    save();
    return true;
  }

  function setEnabled(id, enabled) {
    const server = find(id);
    server.enabled = Boolean(enabled);
    save();
    return toPublic(server);
  }

  async function request(server, method, params, { id } = {}) {
    if (!server || typeof server !== 'object') throw new Error('MCP server is required');
    if (typeof method !== 'string' || !method.trim()) throw new Error('method is required');
    const { value: url } = checkUrl(server.url);
    const token = typeof server.token === 'string' ? server.token : '';
    const isNotification = id === undefined;
    const payload = { jsonrpc: '2.0', method };
    if (!isNotification) payload.id = id;
    if (params !== undefined) payload.params = params;
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    };
    if (token) headers.authorization = `Bearer ${token}`;

    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (err) {
      const name = err && err.name;
      if (
        name === 'TimeoutError' ||
        name === 'AbortError' ||
        /timed?\s*out|timeout/i.test(String((err && err.message) || ''))
      ) {
        throw new Error(`MCP request timed out after ${TIMEOUT_MS / 1000}s`);
      }
      throw new Error('MCP request failed: ' + redact((err && err.message) || 'network error', token));
    }

    if (!res || !res.ok) {
      const status = res && Number.isInteger(res.status) ? res.status : 0;
      let detail = '';
      try {
        detail = (await readText(res)).trim().slice(0, 300).replace(/\s+/g, ' ');
      } catch {}
      throw new Error(
        `MCP server returned HTTP ${status || 'error'}${detail ? ': ' + redact(detail, token) : ''}`
      );
    }
    if (isNotification) return null;

    const text = await readText(res);
    const contentType =
      res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') || '' : '';
    let value;
    try {
      value = parseResponse(text, contentType);
    } catch (err) {
      throw new Error(redact((err && err.message) || 'MCP server returned an invalid response', token));
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('MCP server returned an invalid JSON-RPC response');
    }
    if (value.error) {
      const message =
        typeof value.error === 'object' ? value.error.message : String(value.error || 'MCP error');
      throw new Error(redact(message || 'MCP error', token));
    }
    return value.result;
  }

  async function fetchTools(server) {
    await request(
      server,
      'initialize',
      { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
      { id: nextId() }
    );
    try {
      await request(server, 'notifications/initialized', undefined, {});
    } catch {
      // best-effort notification; some servers ignore or reject it
    }
    const result = await request(server, 'tools/list', {}, { id: nextId() });
    const raw = result && Array.isArray(result.tools) ? result.tools : [];
    const list = [];
    for (const t of raw) {
      if (!t || typeof t !== 'object' || typeof t.name !== 'string' || !t.name) continue;
      list.push({
        name: t.name,
        description: typeof t.description === 'string' ? t.description : '',
        inputSchema:
          t.inputSchema && typeof t.inputSchema === 'object'
            ? t.inputSchema
            : { type: 'object', properties: {} }
      });
    }
    return list;
  }

  async function tools(serverId) {
    const server = find(serverId);
    const fresh = cache.get(serverId);
    if (fresh && now() - fresh.at < TOOLS_TTL) {
      return fresh.tools.map((t) => ({ ...t }));
    }
    const list = await fetchTools(server);
    cache.set(serverId, { at: now(), tools: list });
    return list.map((t) => ({ ...t }));
  }

  async function testServer({ url, token } = {}) {
    const normalized = checkUrl(url);
    let cleanToken = '';
    if (token !== undefined && token !== null && token !== '') {
      if (typeof token !== 'string') throw new Error('token must be a string');
      if (token.length > MAX_TOKEN) throw new Error(`token must be at most ${MAX_TOKEN} characters`);
      cleanToken = token.trim();
    }
    const probe = {
      id: '__test__',
      name: 'Test',
      url: normalized.value,
      token: cleanToken,
      enabled: true,
      created: new Date(now()).toISOString()
    };
    const list = await fetchTools(probe);
    return { ok: true, toolCount: list.length, tools: list.slice(0, 5).map((t) => t.name) };
  }

  async function call(serverId, tool, args = {}) {
    const server = find(serverId);
    if (!server.enabled) throw new Error('MCP server is disabled');
    if (typeof tool !== 'string' || !tool.trim()) throw new Error('tool name is required');
    const cached = cache.get(serverId);
    if (cached && !cached.tools.some((t) => t.name === tool)) {
      throw new Error(`Unknown tool: ${tool}`);
    }
    const input = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    const result = await request(
      server,
      'tools/call',
      { name: tool, arguments: input },
      { id: nextId() }
    );
    const content = result && Array.isArray(result.content) ? result.content : [];
    const text = content
      .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
      .slice(0, MAX_TOOL_TEXT);
    return { text, isError: Boolean(result && result.isError) };
  }

  async function searchTools(query) {
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    const enabled = servers.filter((s) => s.enabled);
    const results = await Promise.all(
      enabled.map(async (server) => {
        try {
          return await tools(server.id);
        } catch {
          return [];
        }
      })
    );
    const matches = [];
    for (let i = 0; i < enabled.length && matches.length < 20; i++) {
      const server = enabled[i];
      for (const t of results[i]) {
        if (matches.length >= 20) break;
        const haystack = `${t.name}\n${t.description}`.toLowerCase();
        if (q && !haystack.includes(q)) continue;
        matches.push({
          serverId: server.id,
          serverName: server.name,
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema
        });
      }
    }
    return matches;
  }

  return { listServers, addServer, removeServer, setEnabled, request, tools, call, searchTools, testServer };
}
