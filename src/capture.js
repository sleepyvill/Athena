import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const KINDS = new Set(['note', 'link', 'voice', 'snippet']);
const MAX_BODY = 60000;

export function isPrivateIp(address) {
  const ip = String(address || '').replace(/^\[|\]$/g, '').toLowerCase();
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (/^(?:fc|fd|fe8|fe9|fea|feb)/.test(ip)) return true;
    const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    const hex = ip.match(/^::ffff:([0-9a-f]{4}):([0-9a-f]{4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16);
      return isPrivateIp([hi >> 8, hi & 255, parseInt(hex[2], 16) >> 8, parseInt(hex[2], 16) & 255].join('.'));
    }
    return false;
  }
  return true;
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

export function extractPage(html) {
  const raw = String(html || '');
  const title =
    decodeEntities(raw.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)?.[1] ||
      raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  const description = decodeEntities(
    raw.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]+content=["']([^"']+)/i)?.[1] || ''
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  const text = decodeEntities(
    raw
      .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20000);
  return { title: title || 'Saved link', description, text };
}

export async function fetchLink(rawUrl, { fetchImpl = (...a) => fetch(...a), lookup = dnsLookup } = {}) {
  let url = new URL(String(rawUrl || '').trim());
  for (let hop = 0; hop < 5; hop++) {
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https links can be saved.');
    if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
      if (isPrivateIp(url.hostname)) throw new Error('Local and private addresses cannot be fetched.');
    } else {
      const found = await lookup(url.hostname, { all: true });
      const list = Array.isArray(found) ? found : [found];
      if (!list.length || list.some((x) => isPrivateIp(x.address))) throw new Error('Local and private addresses cannot be fetched.');
    }
    const r = await fetchImpl(url.href, {
      redirect: 'manual',
      headers: { 'User-Agent': 'Athena/1.0 (+local assistant)', Accept: 'text/html,text/plain;q=0.8' },
      signal: AbortSignal.timeout(10000)
    });
    if (r.status >= 300 && r.status < 400 && r.headers?.get?.('location')) {
      url = new URL(r.headers.get('location'), url);
      continue;
    }
    if (!r.ok) throw new Error('That page responded ' + r.status + '.');
    const text = await r.text();
    if (text.length > 2 * 1024 * 1024) throw new Error('That page is too large to save.');
    const type = r.headers?.get?.('content-type') || '';
    const page = /html/i.test(type) || /<html|<title/i.test(text) ? extractPage(text) : { title: url.hostname, description: '', text: text.slice(0, 20000) };
    return { url: url.href, ...page };
  }
  throw new Error('Too many redirects.');
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS captures(
  id TEXT PRIMARY KEY,
  space TEXT NOT NULL DEFAULT 'shared',
  kind TEXT NOT NULL DEFAULT 'note',
  title TEXT,
  body TEXT,
  url TEXT,
  tags TEXT DEFAULT '',
  source TEXT,
  created INTEGER NOT NULL,
  updated INTEGER,
  hash TEXT
);
CREATE VIRTUAL TABLE IF NOT EXISTS captures_fts USING fts5(
  title, body, tags, content='captures', content_rowid='rowid', tokenize='porter unicode61'
);
CREATE TRIGGER IF NOT EXISTS captures_ai AFTER INSERT ON captures BEGIN
  INSERT INTO captures_fts(rowid, title, body, tags) VALUES (new.rowid, new.title, new.body, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS captures_ad AFTER DELETE ON captures BEGIN
  INSERT INTO captures_fts(captures_fts, rowid, title, body, tags) VALUES('delete', old.rowid, old.title, old.body, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS captures_au AFTER UPDATE ON captures BEGIN
  INSERT INTO captures_fts(captures_fts, rowid, title, body, tags) VALUES('delete', old.rowid, old.title, old.body, old.tags);
  INSERT INTO captures_fts(rowid, title, body, tags) VALUES (new.rowid, new.title, new.body, new.tags);
END;
CREATE TABLE IF NOT EXISTS timeline(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  source TEXT,
  text TEXT
);
CREATE INDEX IF NOT EXISTS timeline_at ON timeline(at DESC);
`;

export function createCapture(file, { clock = () => new Date() } = {}) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA);
  const stmt = {
    insert: db.prepare(
      'INSERT INTO captures(id, space, kind, title, body, url, tags, source, created, updated, hash) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
    ),
    get: db.prepare('SELECT * FROM captures WHERE id = ? AND space = ?'),
    remove: db.prepare('DELETE FROM captures WHERE id = ? AND space = ?'),
    list: db.prepare('SELECT id, kind, title, url, tags, created, source, substr(body,1,220) AS preview FROM captures WHERE space = ? ORDER BY created DESC, id DESC LIMIT ?'),
    listTag: db.prepare(
      "SELECT id, kind, title, url, tags, created, source, substr(body,1,220) AS preview FROM captures WHERE space = ? AND tags LIKE ? ORDER BY created DESC, id DESC LIMIT ?"
    ),
    count: db.prepare('SELECT COUNT(*) AS n FROM captures WHERE space = ?'),
    search: db.prepare(
      `SELECT c.id, c.kind, c.title, c.url, c.tags, c.created, c.source,
              snippet(captures_fts, 1, '[', ']', '…', 14) AS snippet
       FROM captures_fts f JOIN captures c ON c.rowid = f.rowid
       WHERE captures_fts MATCH ? AND c.space = ? AND (? = '' OR c.tags LIKE ?)
       ORDER BY rank LIMIT ?`
    ),
    export: db.prepare('SELECT * FROM captures WHERE space = ? ORDER BY created'),
    exportRecent: db.prepare('SELECT * FROM captures WHERE space = ? ORDER BY created DESC, id DESC LIMIT ?'),
    exportTag: db.prepare(
      'SELECT * FROM captures WHERE space = ? AND tags LIKE ? ORDER BY created DESC, id DESC LIMIT ?'
    ),
    exportSearch: db.prepare(
      `SELECT c.* FROM captures_fts f JOIN captures c ON c.rowid = f.rowid
       WHERE captures_fts MATCH ? AND c.space = ? AND (? = '' OR c.tags LIKE ?)
       ORDER BY rank LIMIT ?`
    ),
    lastTimeline: db.prepare('SELECT id, text FROM timeline ORDER BY id DESC LIMIT 1'),
    insertTimeline: db.prepare('INSERT INTO timeline(at, source, text) VALUES (?,?,?)'),
    recentTimeline: db.prepare('SELECT id, at, source, text FROM timeline WHERE at >= ? ORDER BY at DESC LIMIT ?'),
    searchTimeline: db.prepare("SELECT id, at, source, text FROM timeline WHERE lower(text) LIKE '%' || lower(?) || '%' ORDER BY at DESC LIMIT ?"),
    pruneTimeline: db.prepare('DELETE FROM timeline WHERE id NOT IN (SELECT id FROM timeline ORDER BY id DESC LIMIT 5000)'),
    pruneTimelineBefore: db.prepare('DELETE FROM timeline WHERE at < ?'),
    clearTimeline: db.prepare('DELETE FROM timeline')
  };

  function add({ space = 'shared', kind = 'note', title, body, url, tags = '', source = 'ui' } = {}) {
    if (!KINDS.has(kind)) throw new Error('Unknown capture kind.');
    const clean = String(body || '').trim().slice(0, MAX_BODY);
    const rawTitle = String(title || clean.split('\n')[0] || 'Note').trim();
    const cleanTitle =
      rawTitle
        .replace(/(?:^|\s)#[\p{L}\p{N}_-]{1,24}(?=\s|$)/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200) || 'Note';
    const cleanTags = Array.isArray(tags)
      ? tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 8).join(',')
      : String(tags || '').toLowerCase().slice(0, 120);
    if (!clean && !url) throw new Error('Write something to save.');
    const now = clock().getTime();
    const id = randomUUID();
    const hash = createHash('sha256').update([cleanTitle, clean, url || ''].join('\n')).digest('hex');
    stmt.insert.run(id, String(space), kind, cleanTitle, clean, url ? String(url).slice(0, 1500) : '', cleanTags, String(source).slice(0, 40), now, now, hash);
    return { id, kind, title: cleanTitle, body: clean, url: url || '', tags: cleanTags, created: now };
  }

  function search(q, { space = 'shared', tag = '', limit = 30 } = {}) {
    const terms = String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const cap = Math.max(1, Math.min(100, Number(limit) || 30));
    const tagFilter = tag ? String(tag).toLowerCase().replace(/^#+/, '') : '';
    if (!terms.length)
      return tagFilter ? stmt.listTag.all(String(space), '%' + tagFilter + '%', cap) : stmt.list.all(String(space), cap);
    const match = terms.slice(0, 12).map((t) => '"' + t.replace(/"/g, '') + '"*').join(' ');
    return stmt.search.all(match, String(space), tagFilter, tagFilter ? '%' + tagFilter + '%' : '', cap);
  }

  return {
    add,
    search,
    list: ({ space = 'shared', limit = 30 } = {}) => stmt.list.all(String(space), Math.max(1, Math.min(100, Number(limit) || 30))),
    remove: (id, { space = 'shared' } = {}) => ({ removed: stmt.remove.run(String(id), String(space)).changes > 0 }),
    get: (id, { space = 'shared' } = {}) => stmt.get.get(String(id), String(space)) || null,
    count: ({ space = 'shared' } = {}) => stmt.count.get(String(space)).n,
    exportAll: ({ space = 'shared' } = {}) => stmt.export.all(String(space)),
    exportFiltered: ({ space = 'shared', q = '', tag = '', limit = 500 } = {}) => {
      const cap = Math.max(1, Math.min(500, Number(limit) || 500));
      const tagFilter = tag ? String(tag).toLowerCase().replace(/^#+/, '') : '';
      const terms = String(q || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
      if (!terms.length) {
        return tagFilter
          ? stmt.exportTag.all(String(space), '%' + tagFilter + '%', cap)
          : stmt.exportRecent.all(String(space), cap);
      }
      const match = terms.slice(0, 12).map((t) => '"' + t.replace(/"/g, '') + '"*').join(' ');
      return stmt.exportSearch.all(match, String(space), tagFilter, tagFilter ? '%' + tagFilter + '%' : '', cap);
    },
    addTimeline: ({ text, source = 'screen' } = {}) => {
      const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
      if (!clean) return null;
      const last = stmt.lastTimeline.get();
      if (last && last.text === clean) return null;
      stmt.insertTimeline.run(clock().getTime(), String(source).slice(0, 12), clean);
      stmt.pruneTimeline.run();
      return true;
    },
    timelineRecent: ({ since = 0, limit = 20 } = {}) =>
      stmt.recentTimeline.all(Number(since) || 0, Math.max(1, Math.min(100, Number(limit) || 20))),
    timelineSearch: (q, { limit = 20 } = {}) => {
      const term = String(q || '').trim().slice(0, 120);
      if (!term) return [];
      return stmt.searchTimeline.all(term, Math.max(1, Math.min(100, Number(limit) || 20)));
    },
    timelineClear: () => stmt.clearTimeline.run().changes,
    timelinePruneBefore: (cutoff) => {
      const ms = Number(cutoff);
      if (!Number.isFinite(ms) || ms <= 0) return 0;
      return stmt.pruneTimelineBefore.run(ms).changes;
    },
    close: () => db.close()
  };
}
