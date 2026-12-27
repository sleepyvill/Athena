import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJournal, dayKey } from '../src/journal.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-'));
  const file = join(dir, 'athena.db');
  let now = new Date(2026, 0, 30, 9, 0, 0).getTime();
  const clock = () => new Date(now);
  let journal = createJournal(file, { clock });
  t.after(() => {
    try {
      journal.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    file,
    clock,
    get journal() {
      return journal;
    },
    at(year, month, day, hour = 9) {
      now = new Date(year, month - 1, day, hour, 0, 0, 0).getTime();
    },
    reopen() {
      journal.close();
      journal = createJournal(file, { clock });
      return journal;
    }
  };
}

test('dayKey uses local calendar date and handles month boundaries', () => {
  assert.equal(dayKey(new Date(2026, 0, 31, 23, 59, 59)), '2026-01-31');
  assert.equal(dayKey(new Date(2026, 1, 1, 0, 0, 1)), '2026-02-01');
  assert.throws(() => dayKey(new Date('not a date')), /Invalid date/);
});

test('mood, energy and note persist across reopen and notes are trimmed and capped', (t) => {
  const f = fixture(t);
  let j = f.journal;

  let state = j.setMood(4);
  assert.deepEqual(state, {
    day: '2026-01-30',
    mood: 4,
    energy: null,
    note: '',
    habits: []
  });

  state = j.setEnergy(3);
  assert.equal(state.mood, 4);
  assert.equal(state.energy, 3);
  assert.equal(state.note, '');

  state = j.setNote('  hello world  ');
  assert.equal(state.note, 'hello world');
  assert.equal(state.mood, 4);
  assert.equal(state.energy, 3);

  j.setNote('x'.repeat(5000));
  assert.equal(j.today().note.length, 4000);
  j.setNote('  kept  ');

  j = f.reopen();
  assert.deepEqual(j.today(), {
    day: '2026-01-30',
    mood: 4,
    energy: 3,
    note: 'kept',
    habits: []
  });

  f.at(2026, 2, 1);
  const next = j.today();
  assert.equal(next.day, '2026-02-01');
  assert.equal(next.mood, null);
  assert.equal(next.energy, null);
  assert.equal(next.note, '');
});

test('habits support add, yes/no toggle and count values, with state returning today', (t) => {
  const f = fixture(t);
  const j = f.journal;

  const meditate = j.addHabit({
    name: '  Meditate  ',
    question: 'Did you sit today?',
    reminder: '07:30'
  });
  assert.equal(meditate.name, 'Meditate');
  assert.equal(meditate.question, 'Did you sit today?');
  assert.equal(meditate.kind, 'yesno');
  assert.equal(meditate.target, 1);
  assert.equal(meditate.unit, '');
  assert.equal(meditate.freq_num, 7);
  assert.equal(meditate.freq_den, 7);
  assert.equal(meditate.reminder, '07:30');
  assert.match(meditate.id, /^[0-9a-f-]{36}$/);

  const water = j.addHabit({
    name: 'Water',
    question: 'How many glasses?',
    kind: 'count',
    target: 8,
    unit: 'glasses',
    freq_num: 5,
    freq_den: 7,
    reminder: null
  });
  assert.equal(water.kind, 'count');
  assert.equal(water.target, 8);
  assert.equal(water.unit, 'glasses');
  assert.equal(water.freq_num, 5);
  assert.equal(water.freq_den, 7);
  assert.equal(water.reminder, null);

  let state = j.today();
  assert.equal(state.habits.length, 2);
  assert.deepEqual(state.habits[0], {
    id: meditate.id,
    name: 'Meditate',
    question: 'Did you sit today?',
    kind: 'yesno',
    target: 1,
    unit: '',
    freq_num: 7,
    freq_den: 7,
    reminder: '07:30',
    done: false,
    value: 0
  });

  state = j.setHabit(meditate.id, { value: true });
  assert.equal(state.habits[0].done, true);
  assert.equal(state.habits[0].value, 1);

  state = j.setHabit(meditate.id, { value: 0 });
  assert.equal(state.habits[0].done, false);
  assert.equal(state.habits[0].value, 0);

  state = j.setHabit(meditate.id, { value: 1 });
  assert.equal(state.habits[0].done, true);

  state = j.setHabit(water.id, { value: 3 });
  assert.equal(state.habits[1].value, 3);
  assert.equal(state.habits[1].done, false);

  state = j.setHabit(water.id, { value: 8 });
  assert.equal(state.habits[1].value, 8);
  assert.equal(state.habits[1].done, true);

  state = j.setHabit(water.id, { value: 0 });
  assert.equal(state.habits[1].value, 0);
  assert.equal(state.habits[1].done, false);

  // Explicit day writes update history while returning the current local day.
  state = j.setHabit(water.id, { value: 6, day: '2026-01-29' });
  assert.equal(state.day, '2026-01-30');
  assert.equal(state.habits[1].value, 0);
  f.at(2026, 1, 29);
  assert.equal(j.today().habits[1].value, 6);
  assert.equal(j.today().habits[1].done, false);
});

test('daily streak counts consecutive qualifying days across months and resets after gaps', (t) => {
  const f = fixture(t);
  const j = f.journal;
  const habit = j.addHabit({ name: 'Walk' });

  f.at(2026, 1, 29);
  j.setHabit(habit.id, { value: true });
  f.at(2026, 1, 30);
  j.setHabit(habit.id, { value: true });
  f.at(2026, 1, 31);
  j.setHabit(habit.id, { value: true });
  f.at(2026, 2, 1);
  j.setHabit(habit.id, { value: true });

  // Today (Feb 2) is not logged yet: the streak still ends yesterday.
  f.at(2026, 2, 2);
  assert.equal(j.streak(habit.id), 4);
  assert.equal(j.streak(habit.id, new Date(2026, 1, 1)), 4);

  // A full missing day resets it.
  f.at(2026, 2, 3);
  assert.equal(j.streak(habit.id), 0);
  j.setHabit(habit.id, { value: true });
  assert.equal(j.streak(habit.id), 1);

  f.at(2026, 2, 6);
  j.setHabit(habit.id, { value: true });
  assert.equal(j.streak(habit.id), 1);

  // Count habits only count days that meet their numeric target.
  const water = j.addHabit({ name: 'Water', kind: 'count', target: 5 });
  f.at(2026, 2, 6);
  j.setHabit(water.id, { value: 6 });
  f.at(2026, 2, 7);
  j.setHabit(water.id, { value: 4 });
  f.at(2026, 2, 8);
  j.setHabit(water.id, { value: 5 });
  assert.equal(j.streak(water.id), 1);
  // On Feb 7 today's value is below target, so the streak still shows yesterday's 1.
  f.at(2026, 2, 7);
  assert.equal(j.streak(water.id), 1);
});

test('N/M habit streaks count qualifying 7-day blocks ending asOf', (t) => {
  const f = fixture(t);
  const j = f.journal;
  const habit = j.addHabit({ name: 'Gym', freq_num: 3, freq_den: 7 });

  f.at(2026, 3, 15);
  // Current block Mar 9-15: 3 hits.
  j.setHabit(habit.id, { value: true, day: '2026-03-09' });
  j.setHabit(habit.id, { value: true, day: '2026-03-10' });
  j.setHabit(habit.id, { value: true, day: '2026-03-11' });
  // Prior block Mar 2-8: 3 hits.
  j.setHabit(habit.id, { value: true, day: '2026-03-02' });
  j.setHabit(habit.id, { value: true, day: '2026-03-04' });
  j.setHabit(habit.id, { value: true, day: '2026-03-06' });
  // Older block Feb 23-Mar 1: only 2 hits, breaking the streak.
  j.setHabit(habit.id, { value: true, day: '2026-02-24' });
  j.setHabit(habit.id, { value: true, day: '2026-02-26' });

  assert.equal(j.streak(habit.id), 2);

  // If the current block is below quota it is treated as in progress and skipped,
  // leaving the prior qualifying block's streak of 1.
  j.setHabit(habit.id, { value: false, day: '2026-03-11' });
  assert.equal(j.streak(habit.id), 1);

  // Below quota in the current block and prior complete block -> no streak.
  j.setHabit(habit.id, { value: false, day: '2026-03-09' });
  j.setHabit(habit.id, { value: false, day: '2026-03-06' });
  assert.equal(j.streak(habit.id), 0);
});

test('heatmap spans the requested weeks through today and crosses month boundaries', (t) => {
  const f = fixture(t);
  const j = f.journal;
  const habit = j.addHabit({ name: 'Read' });

  f.at(2026, 3, 1);
  j.setHabit(habit.id, { value: true, day: '2026-02-16' });
  j.setHabit(habit.id, { value: true, day: '2026-02-28' });
  j.setHabit(habit.id, { value: true });
  j.setHabit(habit.id, { value: true, day: '2026-02-15' });

  const twoWeeks = j.heatmap(habit.id, { weeks: 2 });
  assert.equal(twoWeeks.length, 14);
  assert.equal(twoWeeks[0].day, '2026-02-16');
  assert.equal(twoWeeks[0].value, 1);
  assert.equal(twoWeeks[12].day, '2026-02-28');
  assert.equal(twoWeeks[12].value, 1);
  assert.equal(twoWeeks[13].day, '2026-03-01');
  assert.equal(twoWeeks[13].value, 1);
  assert.equal(twoWeeks[1].value, 0);
  assert.equal(
    twoWeeks.some((entry) => entry.day === '2026-02-15'),
    false
  );

  const defaultMap = j.heatmap(habit.id);
  assert.equal(defaultMap.length, 84);
  assert.equal(defaultMap.at(-1).day, '2026-03-01');
});

test('weeklySummary computes seven-day mood, energy, journal and habit numbers', (t) => {
  const f = fixture(t);
  const j = f.journal;

  f.at(2026, 3, 8);
  j.setMood(1);
  j.setEnergy(1);
  j.setNote('outside');

  f.at(2026, 3, 9);
  j.setMood(3);
  j.setEnergy(2);
  j.setNote('first');

  f.at(2026, 3, 10);
  j.setEnergy(4);

  f.at(2026, 3, 12);
  j.setMood(4);
  j.setEnergy(3);
  j.setNote('second');

  f.at(2026, 3, 15);
  j.setMood(5);
  j.setEnergy(5);

  const daily = j.addHabit({ name: 'Daily walk' });
  const counted = j.addHabit({
    name: 'Water',
    kind: 'count',
    target: 5,
    unit: 'glasses',
    freq_num: 3,
    freq_den: 7
  });

  j.setHabit(daily.id, { value: true, day: '2026-03-09' });
  j.setHabit(daily.id, { value: true, day: '2026-03-11' });
  j.setHabit(daily.id, { value: true, day: '2026-03-15' });
  j.setHabit(daily.id, { value: true, day: '2026-03-08' });

  j.setHabit(counted.id, { value: 6, day: '2026-03-08' });
  j.setHabit(counted.id, { value: 6, day: '2026-03-09' });
  j.setHabit(counted.id, { value: 4, day: '2026-03-10' });
  j.setHabit(counted.id, { value: 5, day: '2026-03-12' });

  assert.deepEqual(j.weeklySummary(), {
    weekStart: '2026-03-09',
    weekEnd: '2026-03-15',
    moodAvg: 4,
    energyAvg: 3.5,
    daysJournaled: 4,
    habits: [
      { id: daily.id, name: 'Daily walk', count: 3, target: 7 },
      { id: counted.id, name: 'Water', count: 2, target: 3 }
    ],
    entries: 2
  });
});

test('empty weeklySummary reports nulls and zero counts', (t) => {
  const f = fixture(t);
  assert.deepEqual(f.journal.weeklySummary(new Date(2026, 0, 30, 15)), {
    weekStart: '2026-01-24',
    weekEnd: '2026-01-30',
    moodAvg: null,
    energyAvg: null,
    daysJournaled: 0,
    habits: [],
    entries: 0
  });
});

test('archive hides a habit, reviews save and update, and view combines today, heatmaps and review', (t) => {
  const f = fixture(t);
  const j = f.journal;

  const a = j.addHabit({ name: 'Stretch' });
  const b = j.addHabit({ name: 'Journal' });
  j.setHabit(a.id, { value: true });

  j.saveReview('2026-03-02', 'Earlier review');
  const saved = j.saveReview('2026-03-09', 'Weekly reflection');
  assert.equal(saved.week, '2026-03-09');
  assert.equal(saved.body, 'Weekly reflection');
  assert.equal(typeof saved.created, 'number');
  assert.equal(j.getReview('2026-03-09').body, 'Weekly reflection');

  const updated = j.saveReview('2026-03-09', 'Updated reflection');
  assert.equal(updated.body, 'Updated reflection');
  assert.equal(updated.created, saved.created);
  assert.equal(j.getReview('2026-03-02').body, 'Earlier review');
  assert.equal(j.getReview('missing'), null);

  const combined = j.view();
  assert.equal(combined.day, '2026-01-30');
  assert.equal(combined.habits.length, 2);
  assert.equal(combined.heatmaps[a.id].length, 84);
  assert.equal(combined.heatmaps[b.id].length, 84);
  assert.equal(combined.heatmaps[a.id].at(-1).value, 1);
  assert.equal(combined.heatmaps[b.id].at(-1).value, 0);
  assert.equal(combined.review.week, '2026-03-09');
  assert.equal(combined.review.body, 'Updated reflection');

  const afterArchive = j.archiveHabit(a.id);
  assert.deepEqual(
    afterArchive.habits.map((habit) => habit.id),
    [b.id]
  );
  assert.equal(j.view().habits.length, 1);
  assert.equal(j.view().heatmaps[a.id], undefined);
  assert.ok(j.view().heatmaps[b.id]);
});

test('eraseAll clears all four tables and leaves today empty', (t) => {
  const f = fixture(t);
  const j = f.journal;
  const habit = j.addHabit({ name: 'Meditate' });
  j.setMood(4);
  j.setEnergy(3);
  j.setNote('note');
  j.setHabit(habit.id, { value: true });
  j.saveReview('2026-01-30', 'Review');

  const cleared = j.eraseAll();
  assert.deepEqual(cleared, {
    day: '2026-01-30',
    mood: null,
    energy: null,
    note: '',
    habits: []
  });
  assert.equal(j.getReview('2026-01-30'), null);
  assert.deepEqual(j.view(), {
    day: '2026-01-30',
    mood: null,
    energy: null,
    note: '',
    habits: [],
    heatmaps: {},
    review: null
  });
  assert.deepEqual(j.weeklySummary(), {
    weekStart: '2026-01-24',
    weekEnd: '2026-01-30',
    moodAvg: null,
    energyAvg: null,
    daysJournaled: 0,
    habits: [],
    entries: 0
  });
});

test('validation rejects bad values and caps active habits at 30', (t) => {
  const f = fixture(t);
  const j = f.journal;

  for (const bad of [0, 6, 2.5, '3', null, undefined, NaN]) assert.throws(() => j.setMood(bad), /Mood/);
  for (const bad of [0, 6, -1, 1.5, '4', null, NaN]) assert.throws(() => j.setEnergy(bad), /Energy/);
  for (const bad of [null, 42, {}, []]) assert.throws(() => j.setNote(bad), /Note/);

  assert.throws(() => j.addHabit(), /name/);
  assert.throws(() => j.addHabit({ name: '' }), /name/);
  assert.throws(() => j.addHabit({ name: '   ' }), /name/);
  assert.throws(() => j.addHabit({ name: 'x'.repeat(61) }), /name/);
  assert.throws(() => j.addHabit({ name: 'Read', question: 3 }), /question/);
  assert.throws(() => j.addHabit({ name: 'Read', kind: 'other' }), /kind/);
  assert.throws(() => j.addHabit({ name: 'Read', target: 0 }), /target/);
  assert.throws(() => j.addHabit({ name: 'Read', target: NaN }), /target/);
  assert.throws(() => j.addHabit({ name: 'Read', target: Infinity }), /target/);
  assert.throws(() => j.addHabit({ name: 'Read', kind: 'yesno', target: 2 }), /target/);
  assert.throws(() => j.addHabit({ name: 'Read', unit: 4 }), /unit/);
  assert.throws(() => j.addHabit({ name: 'Read', freq_num: 0 }), /Frequency/);
  assert.throws(() => j.addHabit({ name: 'Read', freq_den: 8 }), /Frequency/);
  assert.throws(() => j.addHabit({ name: 'Read', freq_num: 4, freq_den: 3 }), /Frequency/);
  assert.throws(() => j.addHabit({ name: 'Read', freq_num: 1.5 }), /Frequency/);
  assert.throws(() => j.addHabit({ name: 'Read', freq_den: 0 }), /Frequency/);
  assert.throws(() => j.addHabit({ name: 'Read', reminder: '25:00' }), /Reminder/);
  assert.throws(() => j.addHabit({ name: 'Read', reminder: '9:00' }), /Reminder/);
  assert.throws(() => j.addHabit({ name: 'Read', reminder: '09:60' }), /Reminder/);
  assert.throws(() => j.addHabit({ name: 'Read', reminder: '' }), /Reminder/);
  assert.throws(() => j.addHabit({ name: 'Read', reminder: 900 }), /Reminder/);

  assert.throws(() => j.setHabit('missing', { value: true }), /Unknown habit/);
  assert.throws(() => j.setHabit('', { value: true }), /Habit id/);
  assert.throws(() => j.streak('missing'), /Unknown habit/);
  assert.throws(() => j.heatmap('missing'), /Unknown habit/);

  const yes = j.addHabit({ name: 'Yes' });
  assert.throws(() => j.setHabit(yes.id, { value: 2 }), /Yes\/no/);
  assert.throws(() => j.setHabit(yes.id, { value: 'yes' }), /Yes\/no/);
  assert.throws(() => j.setHabit(yes.id, { value: null }), /Yes\/no/);
  assert.throws(() => j.setHabit(yes.id, { value: true, day: '2026-02-30' }), /Day/);
  assert.throws(() => j.setHabit(yes.id, { value: true, day: '2026-2-3' }), /Day/);

  const counted = j.addHabit({ name: 'Steps', kind: 'count', target: 10 });
  for (const bad of [-1, NaN, Infinity, '3', true, null])
    assert.throws(() => j.setHabit(counted.id, { value: bad }), /Count/);

  assert.throws(() => j.heatmap(counted.id, { weeks: 0 }), /weeks/);
  assert.throws(() => j.heatmap(counted.id, { weeks: 1.5 }), /weeks/);

  assert.throws(() => j.saveReview('', 'body'), /Week/);
  assert.throws(() => j.saveReview(123, 'body'), /Week/);
  assert.throws(() => j.saveReview('2026-01-30', 42), /Review body/);
  assert.equal(j.getReview(''), null);

  j.archiveHabit(yes.id);
  assert.throws(() => j.setHabit(yes.id, { value: true }), /archived/);

  // Active cap: 30 allowed, 31st rejected; archiving frees a slot.
  for (let i = 0; i < 29; i++) j.addHabit({ name: `Habit ${i}` });
  assert.equal(j.today().habits.length, 30);
  assert.throws(() => j.addHabit({ name: 'Habit 31' }), /30/);
  j.archiveHabit(counted.id);
  const replacement = j.addHabit({ name: 'Replacement' });
  assert.ok(replacement.id);
  assert.equal(j.today().habits.length, 30);
  assert.throws(() => j.addHabit({ name: 'Habit 32' }), /30/);
});

test('voice energy commands set 1-5, reject out of range, and stay owner-only', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  let res = await hub.handle('owner', 'ask', { text: 'my energy is 4' });
  assert.match(res.reply, /Energy set to 4 out of 5/);
  assert.equal(hub.journal.view().energy, 4);
  res = await hub.handle('owner', 'ask', { text: 'energy 2 out of 5' });
  assert.match(res.reply, /Energy set to 2 out of 5/);
  assert.equal(hub.journal.view().energy, 2);
  res = await hub.handle('owner', 'ask', { text: 'set my energy to 9' });
  assert.match(res.reply, /Energy must be between 1 and 5/);
  assert.equal(hub.journal.view().energy, 2);
  res = await hub.handle('owner', 'ask', { text: 'how are my habits' });
  assert.match(res.reply, /energy 2\/5/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'energy 4' });
  assert.match(pr.reply, /only available on the host PC/);
  assert.equal(hub.journal.view().energy, 2);
});

test('voice mood commands set 1-5, reject out of range, and stay owner-only', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-mood-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  let res = await hub.handle('owner', 'ask', { text: 'my mood is 4' });
  assert.match(res.reply, /Mood set to 4 out of 5/);
  assert.equal(hub.journal.view().mood, 4);
  res = await hub.handle('owner', 'ask', { text: 'mood 5 out of 5' });
  assert.match(res.reply, /Mood set to 5 out of 5/);
  assert.equal(hub.journal.view().mood, 5);
  res = await hub.handle('owner', 'ask', { text: 'set my mood to 0' });
  assert.match(res.reply, /Mood must be between 1 and 5/);
  assert.equal(hub.journal.view().mood, 5);
  res = await hub.handle('owner', 'ask', { text: 'how are my habits' });
  assert.match(res.reply, /mood 5\/5/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'mood 3' });
  assert.match(pr.reply, /only available on the host PC/);
  assert.equal(hub.journal.view().mood, 5);
});

test('voice journal note saves today note and stays owner-only', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-note-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  let res = await hub.handle('owner', 'ask', { text: 'journal note: walked the dog' });
  assert.match(res.reply, /Journal note saved/);
  assert.equal(hub.journal.view().note, 'walked the dog');
  res = await hub.handle('owner', 'ask', { text: 'note in my journal slept early' });
  assert.match(res.reply, /Journal note saved/);
  assert.equal(hub.journal.view().note, 'slept early');
  const inbox = await hub.handle('owner', 'capture', { action: 'list', limit: 10 });
  assert.equal(inbox.items.length, 0, 'journal note does not create an Inbox capture');
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'journal note: phone note' });
  assert.match(pr.reply, /only available on the host PC/);
  assert.equal(hub.journal.view().note, 'slept early');
});

test('voice journal read summarizes mood, energy, note and habits owner-only', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-read-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  let empty = await hub.handle('owner', 'ask', { text: 'what did I journal today' });
  assert.match(empty.reply, /Nothing logged in today’s journal yet/);
  await hub.handle('owner', 'ask', { text: 'mood 4' });
  await hub.handle('owner', 'ask', { text: 'energy 3' });
  await hub.handle('owner', 'ask', { text: 'journal note: focus was good' });
  await hub.journal.addHabit({ name: 'Stretch' });
  const res = await hub.handle('owner', 'ask', { text: 'read my journal note' });
  assert.match(res.reply, /^Today: mood 4\/5; energy 3\/5; note: “focus was good”; habits: Stretch not yet\.$/);
  const alt = await hub.handle('owner', 'ask', { text: 'journal today' });
  assert.match(alt.reply, /mood 4\/5/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'what did I journal today' });
  assert.match(pr.reply, /only available on the host PC/);
});

test('voice habit check-off marks yes/no and count habits done once, owner-only', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-habit-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  await hub.journal.addHabit({ name: 'Stretch' });
  await hub.journal.addHabit({ name: 'Water', kind: 'count', target: 3, unit: 'glasses' });
  await hub.journal.addHabit({ name: 'Meditate' });
  let res = await hub.handle('owner', 'ask', { text: 'I did Stretch' });
  assert.match(res.reply, /Checked off habit “Stretch”/);
  let view = hub.journal.view();
  assert.equal(view.habits.find((h) => h.name === 'Stretch').done, true);
  res = await hub.handle('owner', 'ask', { text: 'mark Stretch done today' });
  assert.match(res.reply, /already done today/);
  res = await hub.handle('owner', 'ask', { text: 'check off Water' });
  assert.match(res.reply, /Checked off habit “Water”/);
  view = hub.journal.view();
  const water = view.habits.find((h) => h.name === 'Water');
  assert.equal(water.done, true);
  assert.equal(water.value, 3);
  res = await hub.handle('owner', 'ask', { text: 'undo Stretch' });
  assert.match(res.reply, /Cleared habit “Stretch”/);
  assert.equal(hub.journal.view().habits.find((h) => h.name === 'Stretch').done, false);
  res = await hub.handle('owner', 'ask', { text: 'mark Stretch not done' });
  assert.match(res.reply, /not checked off today/);
  res = await hub.handle('owner', 'ask', { text: 'mark Water not done today' });
  assert.match(res.reply, /Cleared habit “Water”/);
  assert.equal(hub.journal.view().habits.find((h) => h.name === 'Water').done, false);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'mark Meditate done' });
  assert.equal(/Checked off habit/.test(pr.reply || ''), false);
  assert.equal(hub.journal.view().habits.find((h) => h.name === 'Meditate').done, false);
});

test('voice count habit logging increments by number or word and clamps to target', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-habit-inc-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);
  await hub.journal.addHabit({ name: 'Water', kind: 'count', target: 3, unit: 'glasses' });
  await hub.journal.addHabit({ name: 'Stretch' });
  let res = await hub.handle('owner', 'ask', { text: 'log 2 Water' });
  assert.match(res.reply, /Logged 2 for “Water” — 2\/3/);
  let water = hub.journal.view().habits.find((h) => h.name === 'Water');
  assert.equal(water.value, 2);
  assert.equal(water.done, false);
  res = await hub.handle('owner', 'ask', { text: 'add one Water' });
  assert.match(res.reply, /Logged 1 for “Water” — 3\/3/);
  water = hub.journal.view().habits.find((h) => h.name === 'Water');
  assert.equal(water.value, 3);
  assert.equal(water.done, true);
  res = await hub.handle('owner', 'ask', { text: 'log 1 Water today' });
  assert.match(res.reply, /already at its target \(3\)/);
  res = await hub.handle('owner', 'ask', { text: 'log 1 Stretch' });
  assert.match(res.reply, /yes\/no habit/);
});

test('voice energy/mood readout returns short summary owner-only', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-readout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  let res = await hub.handle('owner', 'ask', { text: 'how is my energy' });
  assert.match(res.reply, /Nothing logged today yet/);
  await hub.handle('owner', 'ask', { text: 'mood 3' });
  await hub.handle('owner', 'ask', { text: 'energy 5' });
  await hub.handle('owner', 'ask', { text: 'journal note: long walk' });
  res = await hub.handle('owner', 'ask', { text: 'how is my energy' });
  assert.equal(res.reply, 'mood 3/5; energy 5/5; note: “long walk”.');
  res = await hub.handle('owner', 'ask', { text: "what's my mood" });
  assert.match(res.reply, /mood 3\/5/);
  res = await hub.handle('owner', 'ask', { text: 'how am I feeling' });
  assert.match(res.reply, /energy 5\/5/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'how is my energy' });
  assert.match(pr.reply, /only available on the host PC/);
});

test('voice habit streak reports exact-name streak and phones fall through', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-streak-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  const water = hub.journal.addHabit({ name: 'Water', kind: 'count', target: 3, unit: 'glasses' });
  await hub.handle('owner', 'ask', { text: 'mark Water done today' });
  let res = await hub.handle('owner', 'ask', { text: "what's my streak for Water" });
  assert.match(res.reply, /Your “Water” streak is 1 day\./);
  const yesterday = dayKey(new Date(Date.now() - 86400000));
  hub.journal.setHabit(water.id, { value: 3, day: yesterday });
  res = await hub.handle('owner', 'ask', { text: 'habit streak Water' });
  assert.match(res.reply, /Your “Water” streak is 2 days\./);
  res = await hub.handle('owner', 'ask', { text: 'how long is my streak for Water' });
  assert.match(res.reply, /2 days/);
});

test('voice habit progress lists count habits with value/target owner-only', async (t) => {
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-journal-progress-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  let res = await hub.handle('owner', 'ask', { text: 'habit progress' });
  assert.match(res.reply, /No count habits yet/);
  await hub.handle('owner', 'journal', { action: 'habitAdd', name: 'Water', kind: 'count', target: 3, unit: 'glasses' });
  await hub.handle('owner', 'journal', { action: 'habitAdd', name: 'Stretch' });
  await hub.handle('owner', 'ask', { text: 'log 2 Water' });
  res = await hub.handle('owner', 'ask', { text: 'habit progress' });
  assert.equal(res.reply, 'Count habits: Water 2/3 glasses.');
  res = await hub.handle('owner', 'ask', { text: 'how are my count habits today' });
  assert.match(res.reply, /Water 2\/3 glasses/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'habit progress' });
  assert.match(pr.reply, /only available on the host PC/);
});
