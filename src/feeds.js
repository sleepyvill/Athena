// language: JavaScript (ESM), file: src/feeds.js, runtime: Node 26
// RSS/Atom feeds for Athena: local config + cache, tolerant XML parsing, no external deps.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const FETCH_TIMEOUT_MS = 10000;
const STALE_MS = 30 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;
const MAX_FEEDS = 6;
const MAX_ITEMS = 60;
const MAX_TITLE = 200;
const MAX_SUMMARY = 400;
const MAX_DIGEST = 300;
const USER_AGENT = 'Athena/1.0';
const ACCEPT = 'application/rss+xml,application/atom+xml,application/xml,text/xml';

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' '
};

function readJson(file, fallback) {
  try {
    if (!existsSync(file)) return fallback;
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + '.new';
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

function decodeEntities(text) {
  return text.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, name) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    const key = name.toLowerCase();
    return Object.hasOwn(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : match;
  });
}

function stripTags(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<![^>]*>/g, ' ')
    .replace(/<\?[\s\S]*?\?>/g, ' ')
    .replace(/<\/([a-zA-Z][a-zA-Z0-9:-]*)\s*>/g, ' ')
    .replace(/<[a-zA-Z][a-zA-Z0-9:-]*(?:\s[^<>]*)?\/?>/g, ' ');
}

// CDATA is literal markup; plain text is entity-encoded. Decode once, strip tags, collapse spaces.
function cleanText(raw, cap) {
  if (raw == null) return '';
  let text = String(raw).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  text = decodeEntities(text);
  text = stripTags(text);
  text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  text = text.replace(/\s+/g, ' ').trim();
  if (cap && text.length > cap) text = text.slice(0, cap).trim();
  return text;
}

function findTag(block, names) {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = block.match(
      new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}\\s*>`, 'i')
    );
    if (match) return match[1];
  }
  return '';
}

function getAttr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  if (!match) return '';
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? '').trim();
}

function atomLink(block) {
  const links = block.match(/<link\b[^>]*>/gi) || [];
  let fallback = '';
  for (const tag of links) {
    const href = getAttr(tag, 'href');
    if (!href) continue;
    const rel = getAttr(tag, 'rel').toLowerCase();
    if (!rel || rel === 'alternate') return href;
    if (!fallback) fallback = href;
  }
  return fallback;
}

function safeLink(raw) {
  const text = cleanText(raw, 2000);
  if (!text) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function parseDate(raw, fallback) {
  const text = cleanText(raw, 200);
  if (!text) return fallback;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : fallback;
}

function itemId(source) {
  return createHash('sha1').update(source).digest('hex').slice(0, 20);
}

function parseBlocks(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}\\s*>`, 'gi');
  let match;
  while ((match = re.exec(xml))) out.push(match[1]);
  return out;
}

// Pure: tolerant RSS 2.0 + Atom parsing. Returns newest first, capped per feed.
export function parseFeedXml(xml, feedName, nowMs = Date.now()) {
  const text = typeof xml === 'string' ? xml : '';
  if (!text) return [];
  const feed = String(feedName ?? '').trim();
  let blocks = parseBlocks(text, 'item');
  if (!blocks.length) blocks = parseBlocks(text, 'entry');
  if (!blocks.length) return [];

  const seen = new Set();
  const items = [];
  for (const block of blocks) {
    const title = cleanText(findTag(block, ['title']), MAX_TITLE) || '(untitled)';
    const linkText = findTag(block, ['link']);
    const link = safeLink(linkText) || safeLink(atomLink(block));
    const summary = cleanText(
      findTag(block, ['description', 'summary', 'content:encoded', 'content']),
      MAX_SUMMARY
    );
    const published = parseDate(
      findTag(block, ['pubDate', 'published', 'updated', 'dc:date', 'date', 'created']),
      nowMs
    );
    const guid = cleanText(findTag(block, ['guid', 'id']), 500);
    const source = guid || link || `${title}|${summary}|${published}`;
    const id = itemId(source);
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ id, title, link, summary, published, feed });
  }
  items.sort((a, b) => b.published - a.published);
  return items.slice(0, MAX_ITEMS);
}

function normalizeUrl(raw) {
  const text = String(raw ?? '').trim();
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('Enter a valid feed URL (http or https).');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Feed URLs must use http or https.');
  }
  if (url.href.length > 1500) throw new Error('Feed URL is too long.');
  return url.href;
}

async function readFeedBody(res, url) {
  if (res.status === 304) return null;
  if (!res.ok) {
    const detail = res.statusText ? ` ${res.statusText}` : '';
    throw new Error(`Feed request failed (${res.status}${detail}): ${url}`);
  }
  const declared = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    throw new Error(`Feed response is too large (>1MB): ${url}`);
  }
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) {
    throw new Error(`Feed response is too large (>1MB): ${url}`);
  }
  return text;
}

export function createFeeds({ dir, fetchImpl = (...a) => fetch(...a), clock = () => new Date() } = {}) {
  const configFile = join(dir, 'feeds.json');
  const cacheFile = join(dir, 'feeds-cache.json');
  let config = readJson(configFile, { feeds: [] });
  if (!config || typeof config !== 'object') config = { feeds: [] };
  config.feeds = (Array.isArray(config.feeds) ? config.feeds : [])
    .filter((f) => f && typeof f === 'object' && f.id && f.url)
    .map((f) => ({ enabled: true, ...f }));
  let cache = readJson(cacheFile, { feeds: {} });
  if (!cache.feeds || typeof cache.feeds !== 'object' || Array.isArray(cache.feeds)) {
    cache.feeds = {};
  }

  const now = () => clock().getTime();
  const feedItems = (id) => (Array.isArray(cache.feeds[id]?.items) ? cache.feeds[id].items : []);
  const countFor = (id) => feedItems(id).length;
  const saveConfig = () => writeJson(configFile, config);
  const saveCache = () => writeJson(cacheFile, cache);
  const summaryOf = (feed) => ({
    id: feed.id,
    name: feed.name,
    count: countFor(feed.id),
    error: feed.error || null,
    lastFetch: feed.lastFetch || 0
  });

  function requestHeaders(feed) {
    const headers = { 'User-Agent': USER_AGENT, Accept: ACCEPT };
    if (feed?.etag) headers['If-None-Match'] = feed.etag;
    return headers;
  }

  async function addFeed({ url, name } = {}) {
    const href = normalizeUrl(url);
    if (config.feeds.length >= MAX_FEEDS) {
      throw new Error(`Feed limit reached (${MAX_FEEDS}). Remove a feed before adding another.`);
    }
    if (config.feeds.some((f) => f.url === href)) {
      throw new Error('That feed is already added.');
    }
    const label =
      String(name ?? '')
        .trim()
        .slice(0, 80) || new URL(href).hostname;
    if (!label) throw new Error('Feed name is required.');

    let text;
    let res;
    try {
      res = await fetchImpl(href, {
        headers: requestHeaders(null),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      text = await readFeedBody(res, href);
    } catch (err) {
      throw new Error(`Could not fetch feed "${label}": ${err?.message || 'request failed'}`);
    }
    const fetchedAt = now();
    const items = parseFeedXml(text || '', label, fetchedAt);
    if (!items.length) {
      throw new Error(`No RSS or Atom items found at ${href}.`);
    }

    const feed = {
      id: randomUUID(),
      name: label,
      url: href,
      enabled: true,
      lastFetch: fetchedAt,
      etag: res.headers?.get?.('etag') || undefined
    };
    if (!feed.etag) delete feed.etag;
    config.feeds.push(feed);
    cache.feeds[feed.id] = { items };
    saveConfig();
    saveCache();
    return { id: feed.id, name: feed.name, count: items.length };
  }

  function removeFeed(id) {
    const index = config.feeds.findIndex((f) => f.id === id);
    if (index === -1) return false;
    const [removed] = config.feeds.splice(index, 1);
    delete cache.feeds[removed.id];
    saveConfig();
    saveCache();
    return true;
  }

  async function refreshFeed(feed, fetchedAt) {
    let res;
    let text;
    try {
      res = await fetchImpl(feed.url, {
        headers: requestHeaders(feed),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
      });
      text = await readFeedBody(res, feed.url);
    } catch (err) {
      feed.error = err?.message || 'request failed';
      return;
    }

    if (res.status === 304) {
      feed.lastFetch = fetchedAt;
      delete feed.error;
      return;
    }

    const fresh = parseFeedXml(text || '', feed.name, fetchedAt);
    if (!fresh.length) {
      feed.error = 'No RSS or Atom items found in response.';
      return;
    }
    const merged = new Map();
    for (const item of feedItems(feed.id)) merged.set(item.id, item);
    for (const item of fresh) merged.set(item.id, item);
    const items = [...merged.values()].sort((a, b) => b.published - a.published).slice(0, MAX_ITEMS);
    cache.feeds[feed.id] = { items };
    feed.lastFetch = fetchedAt;
    delete feed.error;
    const etag = res.headers?.get?.('etag');
    if (etag) feed.etag = etag;
  }

  async function refresh({ force = false } = {}) {
    const fetchedAt = now();
    let changed = false;
    for (const feed of config.feeds) {
      if (!feed.enabled) continue;
      const last = Number(feed.lastFetch) || 0;
      if (!force && last && fetchedAt - last < STALE_MS) continue;
      await refreshFeed(feed, fetchedAt);
      changed = true;
    }
    if (changed) {
      saveConfig();
      saveCache();
    }
    return config.feeds.filter((f) => f.enabled).map(summaryOf);
  }

  function listFeeds() {
    return config.feeds.map(summaryOf);
  }

  function items({ limit = 20, since = 0 } = {}) {
    const out = [];
    const cutoff = Number(since) > 0 ? Number(since) : 0;
    for (const feed of config.feeds) {
      if (!feed.enabled) continue;
      for (const item of feedItems(feed.id)) {
        if (cutoff && !(item.published >= cutoff)) continue;
        out.push({ ...item, feed: feed.name, feedId: feed.id });
      }
    }
    out.sort((a, b) => b.published - a.published);
    const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : out.length;
    return out.slice(0, cap);
  }

  function search(q, { limit = 10 } = {}) {
    const terms = String(q ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (!terms.length) return [];
    const hits = [];
    for (const item of items({ limit: Infinity })) {
      const haystack = `${item.title} ${item.summary}`.toLowerCase();
      if (terms.every((term) => haystack.includes(term))) hits.push(item);
    }
    return hits.slice(0, Math.max(0, limit));
  }

  function digestLine() {
    const newest = items({ limit: 3 });
    if (!newest.length) return '';
    const parts = newest.map((item) => {
      const title = String(item.title || '')
        .replace(/"/g, "'")
        .trim();
      const feed = String(item.feed || '')
        .replace(/"/g, "'")
        .trim();
      return feed ? `"${title}" (${feed})` : `"${title}"`;
    });
    const fits = (body) => `Feeds: ${body}.`.length <= MAX_DIGEST;
    let body = '';
    for (const part of parts) {
      const next = body ? `${body}, ${part}` : part;
      if (!fits(next)) break;
      body = next;
    }
    if (!body) {
      const room = MAX_DIGEST - 'Feeds: '.length - 1;
      body = parts[0].slice(0, room).trimEnd();
    }
    return `Feeds: ${body}.`;
  }

  return { addFeed, removeFeed, refresh, items, search, digestLine, listFeeds };
}
