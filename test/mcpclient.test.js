import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createMcpClient } from '../src/mcpclient.js';

function tempFile(t, name = 'mcp-client.json') {
  const dir = mkdtempSync(join(tmpdir(), 'athena-mcpclient-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, '.local', name);
}

function mockFetch(handler) {
  const requests = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    const record = { url, options, body };
    requests.push(record);
    return handler(record, requests.length);
  };
  return { requests, fetchImpl };
}

const jsonRpc = (body, result) => Response.json({ jsonrpc: '2.0', id: body.id, result });

test('config persists atomically with mode 0600 and tolerates missing/malformed files', (t) => {
  const file = tempFile(t);
  const c = createMcpClient({ file, clock: () => new Date('2026-01-02T03:04:05.000Z') });
  assert.deepEqual(c.listServers(), []);
  const added = c.addServer({
    name: ' Notes ',
    url: 'https://mcp.example.com/mcp',
    token: 'super-secret-token'
  });
  assert.match(added.id, /^[0-9a-f-]{36}$/);
  assert.equal(added.name, 'Notes');
  assert.equal(added.url, 'https://mcp.example.com/mcp');
  assert.equal(added.enabled, true);
  assert.equal(added.created, '2026-01-02T03:04:05.000Z');
  assert.equal('token' in added, false);

  const onDisk = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(onDisk.servers.length, 1);
  assert.equal(onDisk.servers[0].token, 'super-secret-token');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(existsSync(file + '.new'), false);

  const reloaded = createMcpClient({ file });
  assert.deepEqual(reloaded.listServers(), [added]);
  assert.equal(JSON.stringify(reloaded.listServers()).includes('super-secret-token'), false);

  const malformed = tempFile(t, 'malformed.json');
  mkdirSync(dirname(malformed), { recursive: true });
  writeFileSync(malformed, '{not json');
  assert.deepEqual(createMcpClient({ file: malformed }).listServers(), []);
  writeFileSync(malformed, JSON.stringify({ servers: 'nope' }));
  assert.deepEqual(createMcpClient({ file: malformed }).listServers(), []);
  writeFileSync(malformed, JSON.stringify({ servers: [{ id: 'x', name: 'bad', url: 'http://evil.example' }] }));
  assert.deepEqual(createMcpClient({ file: malformed }).listServers(), []);
});

test('URL validation allows https and local http only', (t) => {
  const c = createMcpClient({ file: tempFile(t) });
  assert.throws(() => c.addServer({ name: 'a', url: 'http://example.com/mcp' }), /localhost/);
  assert.throws(() => c.addServer({ name: 'a', url: 'http://127.0.0.1.evil.com/mcp' }), /localhost/);
  assert.throws(() => c.addServer({ name: 'a', url: 'ftp://example.com/mcp' }), /https/);
  assert.throws(() => c.addServer({ name: 'a', url: 'file:///etc/passwd' }), /https/);
  assert.throws(
    () => c.addServer({ name: 'a', url: 'https://user:pass@example.com/mcp' }),
    /credentials/
  );
  assert.throws(() => c.addServer({ name: 'a', url: 'https://user@example.com/mcp' }), /credentials/);
  assert.throws(() => c.addServer({ name: 'a', url: 'https://@example.com/mcp' }), /credentials/);
  assert.throws(() => c.addServer({ name: 'a', url: 'https://example.com/' + 'a'.repeat(500) }), /500/);
  assert.throws(() => c.addServer({ name: 'a', url: 'not a url' }), /valid URL/);

  const local = c.addServer({ name: 'Local', url: 'http://127.0.0.1:8080/mcp' });
  const localhost = c.addServer({ name: 'Localhost', url: 'http://localhost:3000/mcp' });
  const remote = c.addServer({ name: 'Remote', url: 'https://mcp.example.com/mcp' });
  assert.equal(c.listServers().length, 3);
  assert.equal(local.url, 'http://127.0.0.1:8080/mcp');
  assert.equal(localhost.url, 'http://localhost:3000/mcp');
  assert.equal(remote.enabled, true);
});

test('addServer validates fields, rejects duplicates and caps at 10 servers', (t) => {
  const c = createMcpClient({ file: tempFile(t) });
  assert.throws(() => c.addServer({ name: '', url: 'https://a.example.com' }), /name/);
  assert.throws(() => c.addServer({ name: 'x'.repeat(41), url: 'https://a.example.com' }), /name/);
  assert.throws(
    () => c.addServer({ name: 'a', url: 'https://a.example.com', token: 42 }),
    /token/
  );
  assert.throws(
    () => c.addServer({ name: 'a', url: 'https://a.example.com', token: 't'.repeat(301) }),
    /token/
  );
  c.addServer({ name: 'a', url: 'https://a.example.com' });
  assert.throws(() => c.addServer({ name: 'b', url: 'https://a.example.com' }), /already exists/);
  assert.throws(() => c.addServer({ name: 'b', url: 'https://a.example.com/' }), /already exists/);
  for (let i = 1; i < 10; i++) {
    c.addServer({ name: 'server ' + i, url: `https://s${i}.example.com/mcp`, token: 'tok-' + i });
  }
  assert.equal(c.listServers().length, 10);
  assert.throws(
    () => c.addServer({ name: 'overflow', url: 'https://overflow.example.com/mcp' }),
    /10/
  );
  for (const s of c.listServers()) {
    assert.equal('token' in s, false);
    assert.deepEqual(Object.keys(s).sort(), ['created', 'enabled', 'id', 'name', 'url']);
  }
});

test('enable, disable, remove persist and call rejects disabled servers', async (t) => {
  const file = tempFile(t);
  const c = createMcpClient({ file });
  const s = c.addServer({ name: 'A', url: 'https://a.example.com/mcp', token: 'tok' });
  assert.equal(c.setEnabled(s.id, false).enabled, false);
  assert.equal(createMcpClient({ file }).listServers()[0].enabled, false);
  await assert.rejects(c.call(s.id, 'anything'), /disabled/);
  assert.equal(c.setEnabled(s.id, true).enabled, true);
  assert.throws(() => c.setEnabled('missing', true), /Unknown/);
  assert.equal(c.removeServer(s.id), true);
  assert.equal(c.removeServer(s.id), false);
  assert.deepEqual(createMcpClient({ file }).listServers(), []);
});

test('tools performs initialize, notifications/initialized, tools/list and caches for 5 minutes', async (t) => {
  let current = 1_000_000;
  const { requests, fetchImpl } = mockFetch(({ body }) => {
    if (body.method === 'initialize') return jsonRpc(body, { protocolVersion: '2025-03-26', capabilities: {} });
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (body.method === 'tools/list') {
      return jsonRpc(body, {
        tools: [
          {
            name: 'echo',
            description: 'Echo text back',
            inputSchema: { type: 'object', properties: { text: { type: 'string' } } }
          },
          { name: 'no_desc' }
        ]
      });
    }
    throw new Error('unexpected method ' + body.method);
  });
  const file = tempFile(t);
  const c = createMcpClient({ file, fetchImpl, clock: () => new Date(current) });
  const s = c.addServer({ name: 'Tools', url: 'https://mcp.example.com/mcp', token: 'secret-token-123' });

  const first = await c.tools(s.id);
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((r) => r.body.method),
    ['initialize', 'notifications/initialized', 'tools/list']
  );
  assert.equal(requests[0].url, 'https://mcp.example.com/mcp');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers['content-type'], 'application/json');
  assert.equal(requests[0].options.headers.accept, 'application/json, text/event-stream');
  assert.equal(requests[0].options.headers.authorization, 'Bearer secret-token-123');
  assert.ok(requests[0].options.signal);
  assert.deepEqual(requests[0].body.params, {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'athena', version: '1.5.0' }
  });
  assert.equal(typeof requests[0].body.id, 'number');
  assert.equal('id' in requests[1].body, false);
  assert.equal('params' in requests[1].body, false);
  assert.equal(typeof requests[2].body.id, 'number');
  assert.deepEqual(first, [
    {
      name: 'echo',
      description: 'Echo text back',
      inputSchema: { type: 'object', properties: { text: { type: 'string' } } }
    },
    { name: 'no_desc', description: '', inputSchema: { type: 'object', properties: {} } }
  ]);

  const second = await c.tools(s.id);
  assert.equal(requests.length, 3);
  assert.deepEqual(second, first);

  current += 5 * 60 * 1000 - 1;
  await c.tools(s.id);
  assert.equal(requests.length, 3);
  current += 1;
  await c.tools(s.id);
  assert.equal(requests.length, 6);
});

test('tools still succeeds when notifications/initialized is rejected', async (t) => {
  const { fetchImpl } = mockFetch(({ body }) => {
    if (body.method === 'initialize') return jsonRpc(body, {});
    if (body.method === 'notifications/initialized') {
      return Response.json({ error: 'unsupported' }, { status: 400 });
    }
    return jsonRpc(body, { tools: [{ name: 'ping', description: 'Ping' }] });
  });
  const c = createMcpClient({ file: tempFile(t), fetchImpl });
  const s = c.addServer({ name: 'S', url: 'https://s.example.com/mcp' });
  const list = await c.tools(s.id);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'ping');
});

test('call returns joined text content and isError, and rejects unknown cached tools', async (t) => {
  const { requests, fetchImpl } = mockFetch(({ body }) => {
    if (body.method === 'initialize' || body.method === 'notifications/initialized') {
      return body.method === 'initialize'
        ? jsonRpc(body, {})
        : new Response(null, { status: 202 });
    }
    if (body.method === 'tools/list') {
      return jsonRpc(body, {
        tools: [
          { name: 'echo', description: 'Echo' },
          { name: 'fail', description: 'Fail' }
        ]
      });
    }
    if (body.method === 'tools/call') {
      if (body.params.name === 'fail') {
        return jsonRpc(body, { content: [{ type: 'text', text: 'boom' }], isError: true });
      }
      return jsonRpc(body, {
        content: [
          { type: 'text', text: 'hello' },
          { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
          { type: 'text', text: 'world' }
        ],
        isError: false
      });
    }
    throw new Error('unexpected ' + body.method);
  });
  const c = createMcpClient({ file: tempFile(t), fetchImpl });
  const s = c.addServer({ name: 'S', url: 'https://s.example.com/mcp' });
  await c.tools(s.id);
  const before = requests.length;
  const ok = await c.call(s.id, 'echo', { text: 'hi' });
  assert.deepEqual(ok, { text: 'hello\nworld', isError: false });
  const callReq = requests[before];
  assert.equal(callReq.body.method, 'tools/call');
  assert.deepEqual(callReq.body.params, { name: 'echo', arguments: { text: 'hi' } });

  const bad = await c.call(s.id, 'fail', {});
  assert.deepEqual(bad, { text: 'boom', isError: true });

  const count = requests.length;
  await assert.rejects(c.call(s.id, 'missing', {}), /Unknown tool: missing/);
  assert.equal(requests.length, count);
});

test('JSON-RPC errors throw the server message with tokens redacted', async (t) => {
  const { fetchImpl } = mockFetch(({ body }) => {
    return Response.json({
      jsonrpc: '2.0',
      id: body.id,
      error: { code: -32601, message: 'Method not found for secret-token-123' }
    });
  });
  const c = createMcpClient({ file: tempFile(t), fetchImpl });
  const s = c.addServer({ name: 'S', url: 'https://s.example.com/mcp', token: 'secret-token-123' });
  await assert.rejects(c.tools(s.id), (err) => {
    assert.match(err.message, /Method not found/);
    assert.equal(err.message.includes('secret-token-123'), false);
    assert.match(err.message, /\[redacted\]/);
    return true;
  });
});

test('SSE response bodies use the last JSON data line', async (t) => {
  const { fetchImpl } = mockFetch(() => {
    const body = [
      'event: message',
      'data: {"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"first"}]}}',
      '',
      'data: {"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"second"}]}}',
      '',
      'data: not-json',
      ''
    ].join('\n');
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  const c = createMcpClient({ file: tempFile(t), fetchImpl });
  const s = c.addServer({ name: 'SSE', url: 'https://sse.example.com/mcp' });
  const result = await c.request(s, 'tools/call', { name: 'x' }, { id: 1 });
  assert.equal(result.content[0].text, 'second');
});

test('non-2xx, invalid JSON, network failures and timeouts reject cleanly without token leaks', async (t) => {
  const token = 'secret-token-123';
  const file = tempFile(t);
  const c = createMcpClient({
    file,
    fetchImpl: async () => Response.json({ error: 'unauthorized ' + token }, { status: 401 })
  });
  const s = c.addServer({ name: 'S', url: 'https://s.example.com/mcp', token });
  await assert.rejects(c.request({ ...s, token }, 'tools/list', {}, { id: 1 }), (err) => {
    assert.match(err.message, /HTTP 401/);
    assert.equal(err.message.includes(token), false);
    assert.match(err.message, /\[redacted\]/);
    return true;
  });

  const badJson = createMcpClient({
    file: tempFile(t, 'badjson.json'),
    fetchImpl: async () => new Response('not json ' + token, { status: 200 })
  });
  const sj = badJson.addServer({ name: 'S', url: 'https://s.example.com/mcp', token });
  await assert.rejects(badJson.request({ ...sj, token }, 'tools/list', {}, { id: 1 }), (err) => {
    assert.equal(err.message, 'MCP server returned invalid JSON');
    assert.equal(err.message.includes(token), false);
    return true;
  });

  const timeout = createMcpClient({
    file: tempFile(t, 'timeout.json'),
    fetchImpl: async () => {
      const err = new Error('The operation was aborted due to timeout ' + token);
      err.name = 'TimeoutError';
      throw err;
    }
  });
  const st = timeout.addServer({ name: 'S', url: 'https://s.example.com/mcp', token });
  await assert.rejects(timeout.request({ ...st, token }, 'tools/list', {}, { id: 1 }), (err) => {
    assert.match(err.message, /timed out/);
    assert.equal(err.message.includes(token), false);
    return true;
  });

  const network = createMcpClient({
    file: tempFile(t, 'net.json'),
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED ' + token);
    }
  });
  const sn = network.addServer({ name: 'S', url: 'https://s.example.com/mcp', token });
  await assert.rejects(network.request({ ...sn, token }, 'tools/list', {}, { id: 1 }), (err) => {
    assert.match(err.message, /MCP request failed/);
    assert.equal(err.message.includes(token), false);
    return true;
  });
});

test('searchTools searches enabled servers, swallows per-server failures and caps at 20', async (t) => {
  const serverTools = {
    'https://a.example.com/mcp': [
      { name: 'read_file', description: 'Read a file' },
      { name: 'list_dir', description: 'List directory' }
    ],
    'https://b.example.com/mcp': [
      { name: 'send_mail', description: 'Send email' },
      { name: 'read_mail', description: 'Read inbox' }
    ],
    'https://slow.example.com/mcp': [{ name: 'read_remote', description: 'Should fail' }]
  };
  const { requests, fetchImpl } = mockFetch(({ url, body }) => {
    if (url === 'https://slow.example.com/mcp') throw new Error('offline');
    if (body.method === 'initialize') return jsonRpc(body, {});
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    return jsonRpc(body, { tools: serverTools[url] });
  });
  const c = createMcpClient({ file: tempFile(t), fetchImpl });
  const a = c.addServer({ name: 'Alpha', url: 'https://a.example.com/mcp' });
  const b = c.addServer({ name: 'Beta', url: 'https://b.example.com/mcp' });
  c.addServer({ name: 'Broken', url: 'https://slow.example.com/mcp' });
  const off = c.addServer({ name: 'Off', url: 'https://off.example.com/mcp' });
  c.setEnabled(off.id, false);

  const read = await c.searchTools('read');
  assert.deepEqual(
    read.map((r) => r.name),
    ['read_file', 'read_mail']
  );
  assert.equal(read[0].serverId, a.id);
  assert.equal(read[0].serverName, 'Alpha');
  assert.equal(read[1].serverId, b.id);
  assert.equal(read[0].description, 'Read a file');
  assert.ok(read[0].inputSchema);

  const mail = await c.searchTools('MAIL');
  assert.deepEqual(
    mail.map((r) => r.name),
    ['send_mail', 'read_mail']
  );
  assert.equal(
    requests.some((r) => r.url === 'https://off.example.com/mcp'),
    false
  );

  const many = Array.from({ length: 25 }, (_, i) => ({ name: 'tool_' + i, description: 'many' }));
  const capFetch = mockFetch(({ body }) => {
    if (body.method === 'initialize') return jsonRpc(body, {});
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    return jsonRpc(body, { tools: many });
  });
  const c2 = createMcpClient({ file: tempFile(t, 'cap.json'), fetchImpl: capFetch.fetchImpl });
  c2.addServer({ name: 'Many', url: 'https://many.example.com/mcp' });
  const capped = await c2.searchTools('');
  assert.equal(capped.length, 20);
  assert.equal(capped[0].name, 'tool_0');
  assert.equal(capped[19].name, 'tool_19');
});

test('testServer probes tools without saving a server and rejects bad URL', async (t) => {
  let authSeen = '';
  const mock = mockFetch(({ body, options }) => {
    authSeen = options.headers.authorization || '';
    if (body.method === 'initialize') return jsonRpc(body, {});
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    return jsonRpc(body, {
      tools: [
        { name: 'lookup', description: 'Find telescope', inputSchema: { type: 'object' } },
        { name: 'second' }
      ]
    });
  });
  const file = tempFile(t);
  const c = createMcpClient({ file, fetchImpl: mock.fetchImpl });
  const result = await c.testServer({ url: 'https://probe.example.com/mcp', token: 'probe-token' });
  assert.deepEqual(result, { ok: true, toolCount: 2, tools: ['lookup', 'second'] });
  assert.equal(authSeen, 'Bearer probe-token');
  assert.equal(c.listServers().length, 0);
  assert.equal(existsSync(file), false);
  await assert.rejects(() => c.testServer({ url: 'http://example.com/mcp' }), /localhost/);
  await assert.rejects(() => c.testServer({ url: 'https://probe.example.com/mcp', token: 5 }), /token/);
});
