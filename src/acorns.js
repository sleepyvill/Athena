// src/acorns.js — buried acorns: sealed notes released when a condition fires.
import { randomUUID } from 'node:crypto';

const MAX_ITEMS = 100;
const TEXT_MAX = 1000;
const PREVIEW_MAX = 120;
const DAY = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string' && value.trim()) return Date.parse(value.trim());
  return NaN;
}

function cleanSpeech(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cleanCondition(condition, now) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition))
    throw new Error('An acorn needs a condition.');
  const type = condition.type;

  if (type === 'date') {
    const at = toMs(condition.at);
    if (!Number.isFinite(at)) throw new Error('Date condition needs a valid time.');
    if (at <= now) throw new Error('That time has already passed.');
    return { type: 'date', at };
  }

  if (type === 'days') {
    const days = condition.days;
    if (typeof days !== 'number' || !Number.isFinite(days) || days < 1 || days > 365)
      throw new Error('Days must be a number from 1 to 365.');
    return { type: 'date', at: now + Math.round(days * DAY) };
  }

  if (type === 'phrase') {
    if (typeof condition.phrase !== 'string') throw new Error('Phrase must be text.');
    const phrase = condition.phrase.trim().replace(/\s+/g, ' ').toLowerCase();
    if (phrase.length < 2 || phrase.length > 80)
      throw new Error('Phrase must be 2 to 80 characters.');
    return { type: 'phrase', phrase };
  }

  if (type === 'loop') {
    if (typeof condition.keyword !== 'string') throw new Error('Keyword must be text.');
    const keyword = condition.keyword.trim().replace(/\s+/g, ' ').toLowerCase();
    if (keyword.length < 2 || keyword.length > 40)
      throw new Error('Keyword must be 2 to 40 characters.');
    return { type: 'loop', keyword };
  }

  throw new Error('Unknown acorn condition.');
}

function formatWhen(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${h}:${m}`;
}

export function describe(condition) {
  if (!condition || typeof condition !== 'object') return '';
  if (condition.type === 'date') {
    const when = formatWhen(condition.at);
    return when ? `until ${when}` : '';
  }
  if (condition.type === 'days') {
    const when = formatWhen(Date.now() + Number(condition.days) * DAY);
    return when ? `until ${when}` : '';
  }
  if (condition.type === 'phrase') return `when you say “${condition.phrase}”`;
  if (condition.type === 'loop') return `when “${condition.keyword}” loop closes`;
  return '';
}

function containsPhrase(spoken, phrase) {
  if (!phrase) return false;
  return ` ${spoken} `.includes(` ${phrase} `);
}

export function createAcorns({ db, save, clock = () => new Date() } = {}) {
  if (!db || typeof db !== 'object') throw new Error('A database object is required.');
  const store = (db.acorns ??= { items: [] });
  store.items ??= [];
  const persist = typeof save === 'function' ? save : () => {};
  const nowMs = () => toMs(clock());

  function releaseView(item) {
    return {
      id: item.id,
      text: item.text,
      state: item.state,
      condition: { ...item.condition },
      createdAt: item.createdAt,
      releasedAt: item.releasedAt ?? null,
      openedAt: item.openedAt ?? null
    };
  }

  function prune() {
    let changed = false;
    while (store.items.length > MAX_ITEMS) {
      const terminal = store.items
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.state === 'opened' || item.state === 'released');
      const pool = terminal.length
        ? terminal
        : store.items.map((item, index) => ({ item, index }));
      pool.sort((a, b) => {
        const ta = a.item.openedAt ?? a.item.releasedAt ?? a.item.createdAt ?? 0;
        const tb = b.item.openedAt ?? b.item.releasedAt ?? b.item.createdAt ?? 0;
        return ta - tb || a.index - b.index;
      });
      store.items.splice(pool[0].index, 1);
      changed = true;
    }
    return changed;
  }

  function bury(text, condition) {
    if (typeof text !== 'string') throw new Error('An acorn needs a note.');
    const body = text.trim().slice(0, TEXT_MAX);
    if (!body) throw new Error('An acorn needs a note.');
    const now = nowMs();
    const normalized = cleanCondition(condition, now);
    const item = {
      id: randomUUID(),
      text: body,
      createdAt: now,
      condition: normalized,
      state: 'buried'
    };
    store.items.push(item);
    prune();
    persist();
    return { id: item.id, condition: { ...item.condition } };
  }

  function list() {
    return store.items.map((item) => {
      const entry = {
        id: item.id,
        buried: item.state === 'buried',
        state: item.state,
        condition: { ...item.condition },
        createdAt: item.createdAt,
        releasedAt: item.releasedAt ?? null,
        openedAt: item.openedAt ?? null
      };
      if (item.state === 'released') entry.preview = item.text.slice(0, PREVIEW_MAX);
      return entry;
    });
  }

  function due(date = clock()) {
    const now = toMs(date);
    if (!Number.isFinite(now)) throw new Error('Invalid date.');
    const released = [];
    for (const item of store.items) {
      if (
        item.state === 'buried' &&
        item.condition?.type === 'date' &&
        item.condition.at <= now
      ) {
        item.state = 'released';
        item.releasedAt = now;
        released.push(releaseView(item));
      }
    }
    if (released.length) persist();
    return released;
  }

  function phrase(text) {
    const spoken = cleanSpeech(text);
    if (!spoken) return null;
    const now = nowMs();
    for (const item of store.items) {
      if (item.state !== 'buried' || item.condition?.type !== 'phrase') continue;
      if (!containsPhrase(spoken, cleanSpeech(item.condition.phrase))) continue;
      item.state = 'released';
      item.releasedAt = now;
      persist();
      return releaseView(item);
    }
    return null;
  }

  function checkLoops() {
    const loops = Array.isArray(db.loops?.items) ? db.loops.items : [];
    const done = loops
      .filter((entry) => entry && entry.state === 'done' && typeof entry.text === 'string')
      .map((entry) => cleanSpeech(entry.text));
    if (!done.length) return [];
    const now = nowMs();
    const released = [];
    for (const item of store.items) {
      if (item.state !== 'buried' || item.condition?.type !== 'loop') continue;
      const keyword = cleanSpeech(item.condition.keyword);
      if (!keyword || !done.some((body) => body.includes(keyword))) continue;
      item.state = 'released';
      item.releasedAt = now;
      released.push(releaseView(item));
    }
    if (released.length) persist();
    return released;
  }

  function dig(id) {
    const item = store.items.find((entry) => entry.id === id);
    if (!item) throw new Error('That acorn is not here.');
    if (item.state === 'buried') throw new Error('That acorn is still buried.');
    if (item.state === 'opened') throw new Error('That acorn is already opened.');
    if (item.state !== 'released') throw new Error('That acorn is not ready.');
    item.state = 'opened';
    item.openedAt = nowMs();
    persist();
    return { text: item.text };
  }

  function remove(id) {
    const index = store.items.findIndex((entry) => entry.id === id);
    if (index === -1) return false;
    store.items.splice(index, 1);
    persist();
    return true;
  }

  return {
    bury,
    list,
    due,
    phrase,
    checkLoops,
    dig,
    remove,
    drop: remove,
    describe
  };
}
