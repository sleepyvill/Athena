import test from 'node:test';
import assert from 'node:assert/strict';
import { createDreams, dayKey } from '../src/dream.js';

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

function makeClock(initial) {
  let current = new Date(initial).getTime();
  const clock = () => new Date(current);
  clock.set = (value) => {
    current = new Date(value).getTime();
  };
  return clock;
}

function sentenceCount(text) {
  return String(text)
    .split(/[.!?]+(?=\s|$)/)
    .map((s) => s.trim())
    .filter(Boolean).length;
}

function emptyDb(extra = {}) {
  return { agenda: [], loops: { items: [] }, memories: [], history: [], learning: { notes: [] }, skillNotes: {}, ...extra };
}

test('dayKey uses local calendar days', () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(dayKey(new Date(2026, 11, 27, 0, 1)), '2026-12-27');
  assert.equal(dayKey(at(2026, 12, 27)), '2026-12-27');
});

test('packet gathers tasks, timers, loops, memories, chat turns and notes for one local day', () => {
  const today = at(2026, 12, 27);
  const yesterday = at(2026, 12, 26);
  const db = emptyDb({
    agenda: [
      { kind: 'task', title: 'Pack bag', done: at(2026, 12, 27, 9), created: yesterday },
      { kind: 'task', title: 'Send invoice', done: at(2026, 12, 27, 15), created: yesterday },
      { kind: 'task', title: 'Old task', done: yesterday, created: yesterday },
      { kind: 'task', title: 'Open one' },
      { kind: 'task', title: 'Open two' },
      { kind: 'timer', title: 'Tea', done: at(2026, 12, 27, 10) },
      { kind: 'focus', title: 'Focus', done: yesterday },
      { kind: 'reminder', title: 'Ring', due: today + 60000 }
    ],
    loops: {
      items: [
        { text: 'call bank', state: 'open', at: at(2026, 12, 27, 8) },
        { text: 'old loop', state: 'open', at: yesterday },
        { text: 'book flight', state: 'done', at: yesterday, closedAt: at(2026, 12, 27, 12) },
        { text: 'send form', state: 'done', at: at(2026, 12, 27, 11) },
        { text: 'done yesterday', state: 'done', at: yesterday, closedAt: yesterday }
      ]
    },
    memories: [
      { id: '1', text: 'likes tea' },
      { id: '2', text: 'prefers mornings' }
    ],
    history: [
      { user: 'hi', reply: 'hello', at: at(2026, 12, 27, 9) },
      { user: 'and', reply: 'yes', at: at(2026, 12, 27, 10) },
      { user: 'old', reply: 'no', at: yesterday }
    ],
    learning: {
      notes: [
        { text: 'I like tea', at: at(2026, 12, 27, 9) },
        { text: 'Old note', at: yesterday }
      ]
    },
    skillNotes: {
      weather: [
        { text: 'Brief was short', at: at(2026, 12, 27, 8) },
        { text: 'x'.repeat(200), at: at(2026, 12, 27, 9) }
      ],
      stale: [{ text: 'Old skill note', at: yesterday }]
    }
  });
  const dreams = createDreams({ db, save: () => {}, clock: () => new Date(today) });
  const facts = dreams.packet(today);
  assert.equal(facts.date, '2026-12-27');
  assert.deepEqual(facts.tasksDone, ['Pack bag', 'Send invoice']);
  assert.equal(facts.tasksOpen, 2);
  assert.equal(facts.timersDone, 1);
  assert.deepEqual(facts.loopsOpened, [{ text: 'call bank' }, { text: 'send form' }]);
  assert.deepEqual(facts.loopsClosed, [{ text: 'book flight' }, { text: 'send form' }]);
  assert.equal(facts.memoryCount, 2);
  assert.equal(facts.chatTurns, 2);
  assert.deepEqual(facts.notes.slice(0, 2), ['I like tea', 'Brief was short']);
  assert.equal(facts.notes.length, 3);
  assert.ok(facts.notes.every((n) => n.length <= 140));
  assert.ok(facts.notes.includes('x'.repeat(140)));
  assert.equal(facts.quiet, false);
});

test('packet caps tasksDone at 5 and notes at 5 and flags quiet days', () => {
  const today = at(2026, 12, 27);
  const db = emptyDb({
    agenda: Array.from({ length: 7 }, (_, i) => ({
      kind: 'task',
      title: 'Task ' + i,
      done: at(2026, 12, 27, 8 + i)
    })),
    learning: {
      notes: Array.from({ length: 6 }, (_, i) => ({ text: 'Note ' + i, at: at(2026, 12, 27, 8 + i) }))
    }
  });
  const dreams = createDreams({ db, save: () => {}, clock: () => new Date(today) });
  const facts = dreams.packet(today);
  assert.equal(facts.tasksDone.length, 5);
  assert.equal(facts.notes.length, 5);

  const quietFacts = dreams.packet(at(2026, 12, 25));
  assert.equal(quietFacts.quiet, true);
  assert.equal(quietFacts.tasksDone.length, 0);
  assert.equal(quietFacts.chatTurns, 0);
});

test('quiet days write nothing unless forced, and forced entries stay grounded', async () => {
  const today = at(2026, 12, 27, 22);
  const db = emptyDb();
  let saves = 0;
  const dreams = createDreams({ db, save: () => saves++, clock: () => new Date(today) });

  const skipped = await dreams.write({ date: new Date(today) });
  assert.equal(skipped, null);
  assert.equal(db.dreams.entries.length, 0);
  assert.equal(saves, 0);

  const entry = await dreams.write({ date: new Date(today), force: true });
  assert.ok(entry);
  assert.equal(entry.source, 'local');
  assert.equal(entry.date, '2026-12-27');
  assert.equal(typeof entry.writtenAt, 'number');
  assert.ok(entry.writtenAt > 0);
  assert.match(entry.text, /Quiet day\./);
  assert.match(entry.text, /No tasks open\./);
  assert.ok(sentenceCount(entry.text) >= 2 && sentenceCount(entry.text) <= 4);
  assert.deepEqual(entry.refs, []);
  assert.equal(saves, 1);
  assert.equal(db.dreams.entries.length, 1);
});

test('local fallback composes a dry 2-4 sentence entry from gathered facts without conversation text', async () => {
  const today = at(2026, 12, 27, 16);
  const db = emptyDb({
    agenda: [
      { kind: 'task', title: 'Alpha', done: at(2026, 12, 27, 9) },
      { kind: 'task', title: 'Beta', done: at(2026, 12, 27, 10) },
      { kind: 'task', title: 'Gamma', done: at(2026, 12, 27, 11) },
      { kind: 'task', title: 'Open one' },
      { kind: 'task', title: 'Open two' },
      { kind: 'timer', title: 'Tea', done: at(2026, 12, 27, 12) }
    ],
    loops: {
      items: [
        { text: 'call bank', state: 'open', at: at(2026, 12, 27, 8) },
        { text: 'book flight', state: 'done', at: at(2026, 12, 25), closedAt: at(2026, 12, 27, 13) }
      ]
    },
    history: [
      { user: 'my secret chat words', reply: 'private reply text', at: at(2026, 12, 27, 9) },
      { user: 'more secret', reply: 'more private', at: at(2026, 12, 27, 10) }
    ]
  });
  const dreams = createDreams({ db, save: () => {}, clock: () => new Date(today) });
  const facts = dreams.packet(today);
  const entry = await dreams.write({ date: new Date(today) });
  assert.ok(entry);
  assert.equal(entry.source, 'local');
  assert.equal(entry.text, dreams.composeLocal(facts));
  assert.match(entry.text, /Three things done: Alpha, Beta, Gamma\./);
  assert.match(entry.text, /call bank/);
  assert.match(entry.text, /2 tasks still open/);
  assert.match(entry.text, /1 timer finished/);
  assert.ok(sentenceCount(entry.text) >= 2 && sentenceCount(entry.text) <= 4);
  assert.deepEqual(entry.refs, ['task:Alpha', 'task:Beta', 'task:Gamma', 'loop:book flight', 'chat:2']);
  const serialized = JSON.stringify(entry);
  assert.ok(!serialized.includes('secret chat words'));
  assert.ok(!serialized.includes('private reply text'));
  assert.ok(!JSON.stringify(db.dreams).includes('secret chat words'));
  assert.equal(dreams.composeLocal(facts), dreams.composeLocal(facts));
});

test('summarize hook is used when valid and rejected values fall back local', async () => {
  const today = at(2026, 12, 27, 22);
  const seed = () =>
    emptyDb({
      agenda: [{ kind: 'task', title: 'Alpha', done: at(2026, 12, 27, 9) }],
      history: [
        { user: 'hi', reply: 'hey', at: at(2026, 12, 27, 9) },
        { user: 'ok', reply: 'sure', at: at(2026, 12, 27, 10) }
      ]
    });

  const goodDb = seed();
  let seenPrompt = '';
  let seenFacts = null;
  const good = createDreams({
    db: goodDb,
    save: () => {},
    clock: () => new Date(today),
    summarize: async (prompt, facts) => {
      seenPrompt = prompt;
      seenFacts = facts;
      return 'One task finished and two turns kept the evening moving.';
    }
  });
  const entry = await good.write({ date: new Date(today) });
  assert.equal(entry.source, 'model');
  assert.equal(entry.text, 'One task finished and two turns kept the evening moving.');
  assert.equal(seenFacts.date, '2026-12-27');
  assert.deepEqual(seenFacts, {
    date: '2026-12-27',
    tasksDone: ['Alpha'],
    tasksOpen: 0,
    timersDone: 0,
    loopsOpened: [],
    loopsClosed: [],
    memoryCount: 0,
    chatTurns: 2,
    notes: [],
    quiet: false
  });
  assert.ok(seenPrompt.includes(JSON.stringify(seenFacts, null, 2)));
  assert.match(seenPrompt, /two to four/i);
  assert.match(seenPrompt, /owl/i);

  const badOutputs = [
    '<b>html tag injected into the diary entry</b>',
    'Read more at http://example.com for details today',
    'Too short.',
    'x'.repeat(601),
    42,
    null
  ];
  for (const bad of badOutputs) {
    const db = seed();
    const dreams = createDreams({
      db,
      save: () => {},
      clock: () => new Date(today),
      summarize: async () => bad
    });
    const facts = dreams.packet(today);
    const result = await dreams.write({ date: new Date(today) });
    assert.equal(result.source, 'local');
    assert.equal(result.text, dreams.composeLocal(facts));
  }

  const throwDb = seed();
  const throwing = createDreams({
    db: throwDb,
    save: () => {},
    clock: () => new Date(today),
    summarize: async () => {
      throw new Error('model exploded');
    }
  });
  const thrown = await throwing.write({ date: new Date(today) });
  assert.equal(thrown.source, 'local');
  assert.ok(thrown.text.length >= 20);
});

test('write is idempotent per local day even with force', async () => {
  const today = at(2026, 12, 27, 22);
  const db = emptyDb({
    agenda: [
      { kind: 'task', title: 'One', done: at(2026, 12, 27, 9) },
      { kind: 'task', title: 'Two', done: at(2026, 12, 27, 10) }
    ]
  });
  let saves = 0;
  const dreams = createDreams({ db, save: () => saves++, clock: () => new Date(today) });
  const first = await dreams.write({ date: new Date(today) });
  assert.ok(first);
  assert.equal(saves, 1);
  assert.equal(await dreams.write({ date: new Date(today) }), null);
  assert.equal(await dreams.write({ date: new Date(today), force: true }), null);
  assert.equal(db.dreams.entries.length, 1);
  assert.equal(saves, 1);
});

test('offRecord cancels a day and deletes its existing entry', async () => {
  const today = at(2026, 12, 27, 22);
  const db = emptyDb({
    agenda: [
      { kind: 'task', title: 'One', done: at(2026, 12, 27, 9) },
      { kind: 'task', title: 'Two', done: at(2026, 12, 27, 10) }
    ]
  });
  let saves = 0;
  const dreams = createDreams({ db, save: () => saves++, clock: () => new Date(today) });
  const entry = await dreams.write({ date: new Date(today) });
  assert.ok(entry);
  assert.equal(dreams.offRecord(new Date(today)), '2026-12-27');
  assert.deepEqual(db.dreams.offRecordDates, ['2026-12-27']);
  assert.equal(db.dreams.entries.length, 0);
  assert.equal(saves, 2);
  assert.equal(dreams.offRecord(new Date(today)), '2026-12-27');
  assert.deepEqual(db.dreams.offRecordDates, ['2026-12-27']);
  assert.equal(saves, 2);
  assert.equal(await dreams.write({ date: new Date(today), force: true }), null);
  assert.equal(dreams.shouldWrite(new Date(today), 22), false);
});

test('shouldWrite gates on local hour, existing entry and off-record days', async () => {
  const db = emptyDb({
    agenda: [
      { kind: 'task', title: 'One', done: at(2026, 12, 27, 9) },
      { kind: 'task', title: 'Two', done: at(2026, 12, 27, 10) }
    ]
  });
  const clock = makeClock(new Date(2026, 11, 27, 21, 59));
  const dreams = createDreams({ db, save: () => {}, clock });

  assert.equal(dreams.shouldWrite(), false);
  clock.set(new Date(2026, 11, 27, 22, 0));
  assert.equal(dreams.shouldWrite(), true);
  assert.equal(dreams.shouldWrite(new Date(2026, 11, 27, 23, 30)), true);

  await dreams.write();
  assert.equal(db.dreams.entries.length, 1);
  assert.equal(dreams.shouldWrite(), false);

  const db2 = emptyDb();
  const dreams2 = createDreams({ db: db2, save: () => {}, clock: () => new Date(2026, 11, 27, 22, 0) });
  assert.equal(dreams2.shouldWrite(), true);
  dreams2.offRecord();
  assert.equal(dreams2.shouldWrite(), false);
  assert.equal(
    dreams2.shouldWrite(new Date(2026, 11, 27, 22, 0), 21),
    false
  );
});

test('list, latest, remove and clean manage entries', async () => {
  const now = at(2026, 12, 27, 22);
  const db = emptyDb();
  const dreams = createDreams({ db, save: () => {}, clock: () => new Date(now) });

  const d1 = await dreams.write({ date: new Date(2026, 8, 1, 12), force: true }); // > 90 days old
  const d2 = await dreams.write({ date: new Date(2026, 9, 15, 12), force: true });
  const d3 = await dreams.write({ date: new Date(2026, 11, 20, 12), force: true });
  const d4 = await dreams.write({ date: new Date(2026, 11, 27, 12), force: true });
  assert.ok(d1 && d2 && d3 && d4);

  const all = dreams.list();
  assert.deepEqual(
    all.map((e) => e.date),
    ['2026-12-27', '2026-12-20', '2026-10-15', '2026-09-01']
  );
  assert.equal(dreams.list({ limit: 2 }).length, 2);
  assert.equal(dreams.list({ limit: 2 })[0].id, d4.id);
  assert.equal(dreams.latest().id, d4.id);

  const removed = dreams.remove(d3.id);
  assert.equal(removed.id, d3.id);
  assert.equal(dreams.remove('missing-id'), null);
  assert.equal(dreams.list().length, 3);

  const dropped = dreams.clean();
  assert.equal(dropped, 1);
  assert.deepEqual(
    dreams.list().map((e) => e.date),
    ['2026-12-27', '2026-10-15']
  );
  assert.equal(dreams.clean(), 0);
});

test('storage is capped at 60 entries, dropping the oldest', async () => {
  const now = at(2026, 12, 27, 22);
  const db = emptyDb();
  const dreams = createDreams({ db, save: () => {}, clock: () => new Date(now) });
  for (let i = 0; i < 61; i++) {
    const date = new Date(2026, 0, 1 + i, 12);
    const entry = await dreams.write({ date, force: true });
    assert.ok(entry);
  }
  assert.equal(db.dreams.entries.length, 60);
  const dates = dreams.list({ limit: 100 }).map((e) => e.date);
  assert.equal(dates.length, 60);
  assert.ok(!dates.includes('2026-01-01'));
  assert.ok(dates.includes('2026-01-02'));
  assert.equal(dates[0], '2026-03-02');
  assert.equal(db.dreams.entries[0].date, '2026-01-02');
});
