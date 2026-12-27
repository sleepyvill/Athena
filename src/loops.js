import { randomUUID } from 'node:crypto';

const DAY = 86400000;
const STOP = new Set('the a an to for about on in of my me i and or with at from this that it is are be as by please just really task'.split(' '));
const triggers =
  /\b(?:i should|i need to|i have to|i have got to|i gotta|i've got to|i ought to|i keep forgetting to|i forgot to|i still haven't|i haven't yet|i must|note to self:?|don't let me forget to|remind me to)\b(.+)/i;
const toldCommit = /\bi told ([^,.;!?]{1,30}?) i(?:'d| would) ([^,.;!?]+)/i;
const reject =
  /^(?:be|know|say|think|ask|see|hear|understand|mean|remember|guess|wonder|admit|mention|point out|note that|be able)\b/i;
const closeVerbs =
  /\b(?:sent|emailed|called|paid|booked|finished|done|renewed|replied|submitted|posted|picked up|ordered|sorted|scheduled|completed|fixed|messaged|texted)\b/i;

function keywords(text) {
  const out = [];
  for (const raw of String(text || '').toLowerCase().match(/[a-z0-9']+/g) || []) {
    const stem = raw.replace(/['’]s$/, '').replace(/(?:ing|ed|s)$/, '');
    const token = stem.length >= 3 ? stem : raw;
    if (token.length < 3 || STOP.has(token) || STOP.has(raw)) continue;
    if (!out.includes(token)) out.push(token);
    if (out.length >= 5) break;
  }
  return out;
}

function overlap(a, b) {
  const set = new Set(b);
  return a.filter((k) => set.has(k)).length;
}

export function extractCommitment(message) {
  const text = String(message || '').replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
  if (!text || text.length > 400 || /[?]/.test(text) || /^["'“]/.test(text)) return null;
  if (/\b(?:he said|she said|they said|someone said|you said)\b/i.test(text)) return null;
  let body = '';
  const told = text.match(toldCommit);
  if (told) body = 'get back to ' + told[1].trim() + ' about ' + told[2].trim();
  if (!body) {
    const m = text.match(triggers);
    if (!m) return null;
    body = m[1];
    if (reject.test(body.trim())) return null;
  }
  body = body
    .split(/[,;.!?\n]/)[0]
    .replace(/^(?:to|that|about)\s+/i, '')
    .replace(/\s+(?:please|maybe|sometime|later)$/i, '')
    .trim();
  if (body.length < 4 || body.length > 90) return null;
  if (/^(?:be|know|say|think|ask|see|understand|mean|guess|wonder)\b/i.test(body)) return null;
  if (!/[a-z]/i.test(body)) return null;
  return body.charAt(0).toLowerCase() + body.slice(1);
}

export function createLoops(db, save, clock = () => new Date()) {
  const data = (db.loops ??= { items: [] });
  data.items ??= [];
  const now = () => clock().getTime();
  const dayKey = (ms) => {
    const d = new Date(ms);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const open = () => data.items.filter((x) => x.state === 'open');
  const findSimilar = (text) => {
    const k = keywords(text);
    return data.items.find((x) => {
      if (!['open', 'candidate'].includes(x.state)) return false;
      const shared = overlap(k, x.keywords || keywords(x.text));
      return shared >= 2 || (k.length && shared / Math.max(1, Math.max(k.length, x.keywords?.length || 1)) >= 0.6);
    });
  };
  function prune() {
    const t = now();
    let changed = false;
    data.items = data.items.filter((x) => {
      if (x.state === 'candidate' && t - x.at > DAY) { changed = true; return false; }
      return true;
    });
    if (data.items.length > 400) {
      const done = data.items.filter((x) => ['done', 'dropped'].includes(x.state)).sort((a, b) => a.at - b.at);
      while (data.items.length > 400 && done.length) {
        const kill = done.shift();
        data.items = data.items.filter((x) => x !== kill);
        changed = true;
      }
    }
    return changed;
  }

  function observe(text, source = 'chat') {
    const body = extractCommitment(text);
    if (!body) return null;
    if (findSimilar(body)) return null;
    if (data.items.filter((x) => x.state === 'candidate').length >= 5) return null;
    if (open().length >= 60) return null;
    const item = {
      id: randomUUID(),
      text: body,
      keywords: keywords(body),
      state: 'candidate',
      from: source,
      at: now(),
      nudge: 0,
      lastNudge: 0
    };
    data.items.push(item);
    save();
    return { id: item.id, text: item.text };
  }

  function add(text) {
    const body = String(text || '').trim().slice(0, 90);
    if (body.length < 3) throw new Error('What should I keep an eye on?');
    const item = { id: randomUUID(), text: body, keywords: keywords(body), state: 'open', from: 'manual', at: now(), nudge: 0, lastNudge: 0 };
    data.items.push(item);
    save();
    return item;
  }

  function change(id, body) {
    const item = data.items.find((x) => x.id === id);
    if (!item) throw new Error('That loop is gone.');
    if (body.version !== undefined && Number(body.version) !== (item.version || 0)) throw new Error('That loop changed. Reopen it.');
    const action = body.action;
    if (action === 'keep') item.state = 'open';
    else if (action === 'drop') item.state = 'dropped';
    else if (action === 'close') {
      item.state = 'done';
      item.closedAt = now();
      item.closedBy = body.by || 'tap';
    } else if (action === 'reopen') {
      item.state = 'open';
      item.closedAt = 0;
      item.nudge = 0;
    } else if (action === 'edit') {
      const next = String(body.text || '').trim().slice(0, 90);
      if (next.length < 3) throw new Error('Write at least a few words.');
      item.text = next;
      item.keywords = keywords(next);
    } else throw new Error('Unknown loop action.');
    item.version = (item.version || 0) + 1;
    save();
    return item;
  }

  function matchOpen(query) {
    const k = keywords(query);
    if (!k.length) return null;
    let best = null;
    let score = 0;
    for (const item of open()) {
      const s = overlap(k, [ ...(item.keywords || []), ...keywords(item.text) ]);
      if (s > score) { score = s; best = item; }
    }
    return score >= 1 ? best : null;
  }

  function detectClose(text) {
    const raw = String(text || '');
    if (!closeVerbs.test(raw)) return null;
    const tokens = new Set(keywords(raw));
    if (!tokens.size) return null;
    let best = null;
    let score = 0;
    for (const item of open()) {
      let s = 0;
      for (const k of [...(item.keywords || []), ...keywords(item.text)]) {
        for (const t of tokens) {
          if (t === k || (t.length >= 4 && k.length >= 4 && (t.startsWith(k) || k.startsWith(t)))) s++;
        }
      }
      if (s > score) { score = s; best = item; }
    }
    return score >= 1 ? { id: best.id, text: best.text } : null;
  }

  function answer(text) {
    const t = String(text || '').trim().replace(/[.!?]+$/, '');
    if (/^(?:what(?:'s| is) hanging|open loops?|what am i forgetting|anything hanging|what(?:'s| is) on my loop list|what(?:'s| is) still hanging)$/i.test(t)) {
      const list = open().sort((a, b) => a.at - b.at).slice(0, 3);
      if (!list.length) return { reply: 'Nothing hanging. Rare.' };
      return {
        reply: list
          .map((x) => x.text + ' (' + Math.max(0, Math.floor((now() - x.at) / DAY)) + 'd)')
          .join('; ') + '.'
      };
    }
    let m;
    if ((m = t.match(/^(?:add (?:a )?loop|don't let me forget|note to self)[: ]+(.+)$/i))) {
      const item = add(m[1]);
      return { reply: 'Keeping an eye on: “' + item.text + '”.' };
    }
    if ((m = t.match(/^(?:close|done with) (?:the )?loop (?:about |to |for )?(.+)$/i))) {
      const hit = matchOpen(m[1]);
      if (!hit) return { reply: 'I could not match that to an open loop. Say “what’s hanging” to hear them.' };
      change(hit.id, { action: 'close', by: 'phrase' });
      return { reply: 'Closed: “' + hit.text + '”.' };
    }
    if ((m = t.match(/^(?:drop|forget) (?:the )?loop (?:about |to |for )?(.+)$/i))) {
      const hit = matchOpen(m[1]);
      if (!hit) return { reply: 'I could not match that to an open loop.' };
      change(hit.id, { action: 'drop' });
      return { reply: 'Dropped: “' + hit.text + '”.' };
    }
    return null;
  }

  function view() {
    if (prune()) save();
    const list = data.items.filter((x) => ['open', 'candidate'].includes(x.state)).map((x) => ({ ...x, version: x.version || 0, age: Math.max(0, Math.floor((now() - x.at) / DAY)) }));
    const stale = list.filter((x) => x.state === 'open').sort((a, b) => a.at - b.at)[0];
    return { items: list.sort((a, b) => a.at - b.at).slice(0, 40), stale: stale ? { id: stale.id, text: stale.text, age: stale.age } : null };
  }

  function briefLine() {
    const stale = open().sort((a, b) => a.at - b.at)[0];
    if (!stale) return '';
    const today = dayKey(now());
    if (stale.lastNudge && dayKey(stale.lastNudge) === today) return '';
    stale.nudge = (stale.nudge || 0) + 1;
    stale.lastNudge = now();
    stale.version = (stale.version || 0) + 1;
    save();
    dropCandidates();
    const age = Math.max(1, Math.floor((now() - stale.at) / DAY));
    return stale.nudge >= 3
      ? 'Still hanging: ' + stale.text + '. Drop it or do it?'
      : 'Still hanging: ' + stale.text + ' (' + age + 'd).';
  }

  function dropCandidates() {
    // Expire stale candidates lazily; keep view small.
    prune();
  }

  return { observe, detectClose, answer, change, add, view, briefLine, changeCount: () => data.items.length };
}
