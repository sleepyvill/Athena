import { randomUUID } from 'node:crypto';

const DAY = 86400000;
const MAX_ENTRIES = 60;
const MAX_REFS = 16;
const NOTE_LIMIT = 5;
const NOTE_CHARS = 140;
const COUNT_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve'
];
const TIMER_KINDS = new Set(['timer', 'focus', 'break']);

const toDate = (value) => (value instanceof Date ? value : new Date(value));

export function dayKey(date) {
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const d = toDate(date);
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

function cleanText(value, max) {
  let out = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (max && out.length > max) out = out.slice(0, max).trimEnd();
  return out;
}

function onDay(value, key) {
  if (value == null) return false;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value === key;
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return false;
  return dayKey(d) === key;
}

function countWord(n) {
  return n >= 0 && n < COUNT_WORDS.length ? COUNT_WORDS[n] : String(n);
}

const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

function listed(items, limit = 3) {
  const clean = items.map((item) => cleanText(item)).filter(Boolean);
  if (!clean.length) return '';
  const shown = clean.slice(0, limit).join(', ');
  return clean.length > limit ? shown + ', and ' + (clean.length - limit) + ' more' : shown;
}

function ensureDreams(db) {
  if (!db.dreams || typeof db.dreams !== 'object') db.dreams = { entries: [], offRecordDates: [] };
  if (!Array.isArray(db.dreams.entries)) db.dreams.entries = [];
  if (!Array.isArray(db.dreams.offRecordDates)) db.dreams.offRecordDates = [];
  return db.dreams;
}

export function createDreams({ db, save, clock = () => new Date(), summarize } = {}) {
  if (!db || typeof db !== 'object') throw new Error('db required');
  const notify = typeof save === 'function' ? save : () => {};
  const now = () => toDate(clock());
  ensureDreams(db);

  function packet(date = now()) {
    const key = dayKey(date);
    const agenda = Array.isArray(db.agenda) ? db.agenda : [];
    const tasksDone = agenda
      .filter((t) => t && t.kind === 'task' && t.done && onDay(t.done, key))
      .map((t) => cleanText(t.title))
      .filter(Boolean)
      .slice(0, 5);
    const tasksOpen = agenda.filter((t) => t && t.kind === 'task' && !t.done).length;
    const timersDone = agenda.filter(
      (t) => t && TIMER_KINDS.has(t.kind) && t.done && onDay(t.done, key)
    ).length;

    const loops = Array.isArray(db.loops?.items) ? db.loops.items : [];
    const loopsOpened = loops
      .filter((x) => x && onDay(x.at, key))
      .map((x) => ({ text: cleanText(x.text) }))
      .filter((x) => x.text);
    const loopsClosed = loops
      .filter((x) => {
        if (!x) return false;
        if (x.closedAt && onDay(x.closedAt, key)) return true;
        if (x.state !== 'done' || x.closedAt) return false;
        return x.at == null ? true : onDay(x.at, key);
      })
      .map((x) => ({ text: cleanText(x.text) }))
      .filter((x) => x.text);

    const memoryCount = Array.isArray(db.memories) ? db.memories.length : 0;
    const history = Array.isArray(db.history) ? db.history : [];
    const chatTurns = history.filter((turn) => turn && onDay(turn.at, key)).length;

    const notes = [];
    const learningNotes = Array.isArray(db.learning?.notes) ? db.learning.notes : [];
    for (const note of learningNotes) {
      if (note && onDay(note.at, key)) {
        const text = cleanText(note.text, NOTE_CHARS);
        if (text) notes.push(text);
      }
    }
    const skillNotes = db.skillNotes && typeof db.skillNotes === 'object' ? db.skillNotes : {};
    for (const lane of Object.values(skillNotes)) {
      if (!Array.isArray(lane)) continue;
      for (const note of lane) {
        if (note && onDay(note.at, key)) {
          const text = cleanText(note.text, NOTE_CHARS);
          if (text) notes.push(text);
        }
      }
    }

    const quiet = tasksDone.length + loopsClosed.length + chatTurns < 2;
    return {
      date: key,
      tasksDone,
      tasksOpen,
      timersDone,
      loopsOpened,
      loopsClosed,
      memoryCount,
      chatTurns,
      notes: notes.slice(0, NOTE_LIMIT),
      quiet
    };
  }

  function buildPrompt(facts) {
    return [
      'Write a short private diary entry for the day described below.',
      'Voice: dry, owlish, plain and spare. Exactly two to four short sentences.',
      'Use only facts in the JSON packet. Do not invent events, feelings, plans, or diagnoses.',
      'No shame, no advice, no exclamation marks. At most one owl reference or pun.',
      'Do not mention being an AI, a model, or an assistant.',
      'Return only the diary entry text. Facts:',
      JSON.stringify(facts, null, 2)
    ].join('\n');
  }

  function composeLocal(facts) {
    const tasksDone = Array.isArray(facts?.tasksDone) ? facts.tasksDone : [];
    const closed = (Array.isArray(facts?.loopsClosed) ? facts.loopsClosed : [])
      .map((x) => (typeof x === 'string' ? x : x?.text))
      .filter(Boolean);
    const opened = (Array.isArray(facts?.loopsOpened) ? facts.loopsOpened : [])
      .map((x) => (typeof x === 'string' ? x : x?.text))
      .filter(Boolean);
    const tasksOpen = Number.isFinite(facts?.tasksOpen) ? facts.tasksOpen : 0;
    const timersDone = Number.isFinite(facts?.timersDone) ? facts.timersDone : 0;
    const chatTurns = Number.isFinite(facts?.chatTurns) ? facts.chatTurns : 0;

    const sentences = [];
    let chatInHeadline = false;
    if (tasksDone.length) {
      sentences.push(
        capitalize(countWord(tasksDone.length)) +
          ' ' +
          (tasksDone.length === 1 ? 'thing' : 'things') +
          ' done: ' +
          listed(tasksDone) +
          '.'
      );
    } else if (closed.length) {
      sentences.push(
        capitalize(countWord(closed.length)) +
          ' ' +
          (closed.length === 1 ? 'loop' : 'loops') +
          ' closed: ' +
          listed(closed) +
          '.'
      );
    } else if (chatTurns >= 2) {
      chatInHeadline = true;
      sentences.push(
        chatTurns + ' ' + (chatTurns === 1 ? 'turn' : 'turns') + ' of talk and nothing checked off.'
      );
    } else {
      sentences.push('Quiet day.');
    }

    const middle = [];
    if (tasksDone.length && closed.length) middle.push('also closed: ' + listed(closed));
    if (opened.length) {
      middle.push(
        countWord(opened.length) +
          ' ' +
          (opened.length === 1 ? 'loop' : 'loops') +
          ' opened: ' +
          listed(opened)
      );
    }
    if (chatTurns > 0 && !chatInHeadline) {
      middle.push(chatTurns + ' ' + (chatTurns === 1 ? 'turn' : 'turns') + ' of talk');
    }
    if (middle.length) sentences.push(capitalize(middle.join('; ')) + '.');

    let tail =
      tasksOpen === 0
        ? 'No tasks open'
        : tasksOpen + ' ' + (tasksOpen === 1 ? 'task' : 'tasks') + ' still open';
    if (timersDone > 0) {
      tail += '; ' + timersDone + ' ' + (timersDone === 1 ? 'timer' : 'timers') + ' finished';
    }
    sentences.push(capitalize(tail) + '.');

    return sentences.slice(0, 4).join(' ');
  }

  function refsFor(facts) {
    const refs = [];
    for (const title of facts.tasksDone) refs.push('task:' + cleanText(title));
    for (const loop of facts.loopsClosed) refs.push('loop:' + cleanText(loop.text));
    if (facts.chatTurns > 0) refs.push('chat:' + facts.chatTurns);
    return refs.slice(0, MAX_REFS);
  }

  function validSummary(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (text.length < 20 || text.length > 600) return null;
    if (/http/i.test(text) || text.includes('<')) return null;
    return text;
  }

  async function write({ date = now(), force = false } = {}) {
    const store = ensureDreams(db);
    const key = dayKey(date);
    if (store.entries.some((e) => e && e.date === key)) return null;
    if (store.offRecordDates.includes(key)) return null;
    const facts = packet(date);
    if (facts.quiet && !force) return null;

    let text = '';
    let source = 'local';
    if (typeof summarize === 'function') {
      try {
        const result = await summarize(buildPrompt(facts), facts);
        const accepted = validSummary(result);
        if (accepted) {
          text = accepted;
          source = 'model';
        }
      } catch {}
    }
    if (!text) text = composeLocal(facts);

    const entry = {
      id: randomUUID(),
      date: key,
      writtenAt: now().getTime(),
      text,
      refs: refsFor(facts),
      source
    };
    store.entries.push(entry);
    if (store.entries.length > MAX_ENTRIES) {
      store.entries.splice(0, store.entries.length - MAX_ENTRIES);
    }
    notify();
    return entry;
  }

  function list({ limit = 14 } = {}) {
    const store = ensureDreams(db);
    if (!Number.isFinite(limit) || limit <= 0) return [];
    return store.entries
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.writtenAt || 0) - (a.writtenAt || 0))
      .slice(0, Math.floor(limit));
  }

  function latest() {
    return list({ limit: 1 })[0] ?? null;
  }

  function remove(id) {
    const store = ensureDreams(db);
    const index = store.entries.findIndex((e) => e && e.id === id);
    if (index < 0) return null;
    const [entry] = store.entries.splice(index, 1);
    notify();
    return entry;
  }

  function offRecord(date = now()) {
    const store = ensureDreams(db);
    const key = dayKey(date);
    let changed = false;
    if (!store.offRecordDates.includes(key)) {
      store.offRecordDates.push(key);
      changed = true;
    }
    const before = store.entries.length;
    store.entries = store.entries.filter((e) => e && e.date !== key);
    if (store.entries.length !== before) changed = true;
    if (changed) notify();
    return key;
  }

  function clean() {
    const store = ensureDreams(db);
    const cutoffDate = now();
    cutoffDate.setDate(cutoffDate.getDate() - 90);
    const cutoff = dayKey(cutoffDate);
    const before = store.entries.length;
    store.entries = store.entries.filter((e) => e && typeof e.date === 'string' && e.date >= cutoff);
    const removed = before - store.entries.length;
    if (removed) notify();
    return removed;
  }

  function shouldWrite(at = now(), hour = 22) {
    const d = toDate(at);
    if (d.getHours() < hour) return false;
    const store = ensureDreams(db);
    const key = dayKey(d);
    return !store.entries.some((e) => e && e.date === key) && !store.offRecordDates.includes(key);
  }

  return { packet, buildPrompt, composeLocal, write, list, latest, remove, offRecord, clean, shouldWrite };
}

export { DAY as DAY_MS, MAX_ENTRIES };
