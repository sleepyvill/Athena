// src/journal.js — journal, mood, energy and habit tracker on SQLite.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const NOTE_MAX = 4000;
const MAX_ACTIVE_HABITS = 30;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const SCHEMA = `
CREATE TABLE IF NOT EXISTS journal(
  day TEXT PRIMARY KEY,
  mood INTEGER,
  energy INTEGER,
  note TEXT DEFAULT '',
  updated INTEGER
);
CREATE TABLE IF NOT EXISTS habits(
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  question TEXT,
  kind TEXT DEFAULT 'yesno',
  target REAL DEFAULT 1,
  unit TEXT DEFAULT '',
  freq_num INTEGER DEFAULT 7,
  freq_den INTEGER DEFAULT 7,
  reminder TEXT,
  archived INTEGER DEFAULT 0,
  created INTEGER
);
CREATE TABLE IF NOT EXISTS habit_entries(
  habit_id TEXT NOT NULL,
  day TEXT NOT NULL,
  value REAL NOT NULL,
  created INTEGER,
  PRIMARY KEY(habit_id, day)
);
CREATE TABLE IF NOT EXISTS reviews(
  week TEXT PRIMARY KEY,
  body TEXT,
  created INTEGER
);
`;

/** Format a Date as a YYYY-MM-DD key using local calendar fields (never UTC). */
export function dayKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('Invalid date.');
  return (
    String(date.getFullYear()).padStart(4, '0') +
    '-' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(date.getDate()).padStart(2, '0')
  );
}

function parseDay(day) {
  if (typeof day !== 'string' || !DAY_RE.test(day)) throw new Error('Day must be YYYY-MM-DD.');
  const [year, month, date] = day.split('-').map(Number);
  const value = new Date(year, month - 1, date, 12, 0, 0, 0);
  value.setFullYear(year);
  if (value.getFullYear() !== year || value.getMonth() !== month - 1 || value.getDate() !== date)
    throw new Error('Day must be a real calendar day.');
  return value;
}

function dateOnly(input, label = 'Date') {
  if (typeof input === 'string') return parseDay(input);
  if (!(input instanceof Date) || Number.isNaN(input.getTime()))
    throw new Error(label + ' must be a valid Date or YYYY-MM-DD.');
  return new Date(input.getFullYear(), input.getMonth(), input.getDate(), 12, 0, 0, 0);
}

function addDays(date, delta) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta, 12, 0, 0, 0);
}

function round1(sum, count) {
  return count ? Math.round((sum / count) * 10) / 10 : null;
}

export function createJournal(file, { clock = () => new Date() } = {}) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL;');
  db.exec(SCHEMA);

  function currentDate() {
    const value = clock();
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error('Clock returned an invalid date.');
    return date;
  }

  function today() {
    const day = dayKey(currentDate());
    const row = db.prepare('SELECT mood, energy, note FROM journal WHERE day = ?').get(day);
    const habits = db
      .prepare(
        'SELECT id, name, question, kind, target, unit, freq_num, freq_den, reminder ' +
          'FROM habits WHERE archived = 0 ORDER BY created, rowid'
      )
      .all();
    const values = new Map(
      db
        .prepare('SELECT habit_id, value FROM habit_entries WHERE day = ?')
        .all(day)
        .map((entry) => [entry.habit_id, Number(entry.value)])
    );
    return {
      day,
      mood: row?.mood ?? null,
      energy: row?.energy ?? null,
      note: row?.note ?? '',
      habits: habits.map((habit) => {
        const target = Number(habit.target);
        const value = values.has(habit.id) ? values.get(habit.id) : 0;
        return {
          id: habit.id,
          name: habit.name,
          question: habit.question ?? '',
          kind: habit.kind,
          target,
          unit: habit.unit ?? '',
          freq_num: Number(habit.freq_num),
          freq_den: Number(habit.freq_den),
          reminder: habit.reminder ?? null,
          done: target > 0 && value >= target,
          value
        };
      })
    };
  }

  function setMood(n) {
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error('Mood must be an integer from 1 to 5.');
    const now = currentDate();
    db.prepare(
      "INSERT INTO journal(day, mood, energy, note, updated) VALUES (?, ?, NULL, '', ?) " +
        'ON CONFLICT(day) DO UPDATE SET mood = excluded.mood, updated = excluded.updated'
    ).run(dayKey(now), n, now.getTime());
    return today();
  }

  function setEnergy(n) {
    if (!Number.isInteger(n) || n < 1 || n > 5)
      throw new Error('Energy must be an integer from 1 to 5.');
    const now = currentDate();
    db.prepare(
      "INSERT INTO journal(day, mood, energy, note, updated) VALUES (?, NULL, ?, '', ?) " +
        'ON CONFLICT(day) DO UPDATE SET energy = excluded.energy, updated = excluded.updated'
    ).run(dayKey(now), n, now.getTime());
    return today();
  }

  function setNote(text) {
    if (typeof text !== 'string') throw new Error('Note must be text.');
    const note = text.trim().slice(0, NOTE_MAX);
    const now = currentDate();
    db.prepare(
      'INSERT INTO journal(day, mood, energy, note, updated) VALUES (?, NULL, NULL, ?, ?) ' +
        'ON CONFLICT(day) DO UPDATE SET note = excluded.note, updated = excluded.updated'
    ).run(dayKey(now), note, now.getTime());
    return today();
  }

  function addHabit(input = {}) {
    if (!input || typeof input !== 'object') throw new Error('Habit details are required.');
    const {
      name,
      question = '',
      kind = 'yesno',
      target = 1,
      unit = '',
      freq_num = 7,
      freq_den = 7,
      reminder = null
    } = input;

    if (typeof name !== 'string') throw new Error('Habit name must be 1 to 60 characters.');
    const cleanName = name.trim();
    if (cleanName.length < 1 || cleanName.length > 60)
      throw new Error('Habit name must be 1 to 60 characters.');
    if (typeof question !== 'string') throw new Error('Habit question must be text.');
    const cleanQuestion = question.trim().slice(0, 300);
    if (kind !== 'yesno' && kind !== 'count') throw new Error("Habit kind must be 'yesno' or 'count'.");
    if (typeof target !== 'number' || !Number.isFinite(target) || target <= 0)
      throw new Error('Habit target must be a positive number.');
    if (kind === 'yesno' && target !== 1) throw new Error('Yes/no habits use a target of 1.');
    if (typeof unit !== 'string') throw new Error('Habit unit must be text.');
    const cleanUnit = unit.trim().slice(0, 40);
    if (
      !Number.isInteger(freq_num) ||
      !Number.isInteger(freq_den) ||
      freq_num < 1 ||
      freq_den < 1 ||
      freq_den > 7 ||
      freq_num > freq_den
    )
      throw new Error('Frequency must satisfy 1 <= freq_num <= freq_den <= 7.');

    let cleanReminder = null;
    if (reminder !== null) {
      if (typeof reminder !== 'string') throw new Error('Reminder must be HH:MM (24-hour) or null.');
      const time = reminder.trim();
      if (!TIME_RE.test(time)) throw new Error('Reminder must be HH:MM (24-hour) or null.');
      cleanReminder = time;
    }

    const active = db.prepare('SELECT COUNT(*) AS count FROM habits WHERE archived = 0').get().count;
    if (Number(active) >= MAX_ACTIVE_HABITS)
      throw new Error(`At most ${MAX_ACTIVE_HABITS} active habits are allowed.`);

    const now = currentDate();
    const habit = {
      id: randomUUID(),
      name: cleanName,
      question: cleanQuestion,
      kind,
      target,
      unit: cleanUnit,
      freq_num,
      freq_den,
      reminder: cleanReminder,
      archived: 0,
      created: now.getTime()
    };
    db.prepare(
      'INSERT INTO habits(id, name, question, kind, target, unit, freq_num, freq_den, reminder, archived, created) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
    ).run(
      habit.id,
      habit.name,
      habit.question,
      habit.kind,
      habit.target,
      habit.unit,
      habit.freq_num,
      habit.freq_den,
      habit.reminder,
      habit.created
    );
    return habit;
  }

  function archiveHabit(id) {
    if (typeof id !== 'string' || !id) throw new Error('Habit id is required.');
    db.prepare('UPDATE habits SET archived = 1 WHERE id = ?').run(id);
    return today();
  }

  function setHabit(id, { value, day } = {}) {
    if (typeof id !== 'string' || !id) throw new Error('Habit id is required.');
    const habit = db.prepare('SELECT id, kind, archived, target FROM habits WHERE id = ?').get(id);
    if (!habit) throw new Error('Unknown habit.');
    if (Number(habit.archived)) throw new Error('Habit is archived.');

    let stored;
    if (habit.kind === 'yesno') {
      if (typeof value === 'boolean') stored = value ? 1 : 0;
      else if (value === 0 || value === 1) stored = value;
      else throw new Error('Yes/no habit value must be true, false, 1 or 0.');
    } else if (habit.kind === 'count') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
        throw new Error('Count habit value must be a finite number >= 0.');
      stored = value;
    } else {
      throw new Error('Unsupported habit kind.');
    }

    const now = currentDate();
    const targetDay = day === undefined ? dayKey(now) : dayKey(parseDay(day));
    if (stored === 0) {
      db.prepare('DELETE FROM habit_entries WHERE habit_id = ? AND day = ?').run(id, targetDay);
    } else {
      db.prepare(
        'INSERT INTO habit_entries(habit_id, day, value, created) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT(habit_id, day) DO UPDATE SET value = excluded.value, created = excluded.created'
      ).run(id, targetDay, stored, now.getTime());
    }
    return today();
  }

  function entriesFor(habitId) {
    return new Map(
      db
        .prepare('SELECT day, value FROM habit_entries WHERE habit_id = ?')
        .all(habitId)
        .map((entry) => [entry.day, Number(entry.value)])
    );
  }

  /**
   * Streak for a habit.
   * - Daily habits (freq_num === freq_den, e.g. 7/7): consecutive qualifying days
   *   ending today, or yesterday when today is not logged/qualified yet.
   * - N/M habits (freq_num < freq_den): backwards blocks of 7 local days ending
   *   asOf. A block counts when it holds at least freq_num qualifying days. The
   *   current block is skipped while below quota (treated as in progress); after
   *   that, prior complete blocks count while they meet quota.
   */
  function streak(habitId, asOf = clock()) {
    if (typeof habitId !== 'string' || !habitId) throw new Error('Habit id is required.');
    const habit = db
      .prepare('SELECT id, target, freq_num, freq_den FROM habits WHERE id = ?')
      .get(habitId);
    if (!habit) throw new Error('Unknown habit.');
    const anchor = dateOnly(asOf, 'asOf');
    const entries = entriesFor(habitId);
    const target = Number(habit.target);
    const hit = (day) => {
      const value = entries.get(day);
      return value !== undefined && value >= target;
    };

    if (Number(habit.freq_num) >= Number(habit.freq_den)) {
      let cursor = anchor;
      if (!hit(dayKey(cursor))) cursor = addDays(cursor, -1);
      let count = 0;
      while (hit(dayKey(cursor))) {
        count++;
        cursor = addDays(cursor, -1);
      }
      return count;
    }

    const quota = Number(habit.freq_num);
    let cursor = anchor;
    let count = 0;
    let first = true;
    while (true) {
      let hits = 0;
      for (let offset = 0; offset < 7; offset++) if (hit(dayKey(addDays(cursor, -offset)))) hits++;
      if (hits >= quota) {
        count++;
        cursor = addDays(cursor, -7);
        first = false;
      } else if (first) {
        first = false;
        cursor = addDays(cursor, -7);
      } else {
        break;
      }
    }
    return count;
  }

  function heatmap(habitId, { weeks = 12 } = {}) {
    if (typeof habitId !== 'string' || !habitId) throw new Error('Habit id is required.');
    const habit = db.prepare('SELECT id FROM habits WHERE id = ?').get(habitId);
    if (!habit) throw new Error('Unknown habit.');
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 520)
      throw new Error('weeks must be an integer from 1 to 520.');
    const end = dateOnly(currentDate());
    const start = addDays(end, -(weeks * 7 - 1));
    const entries = entriesFor(habitId);
    const out = [];
    for (let offset = 0; offset < weeks * 7; offset++) {
      const day = dayKey(addDays(start, offset));
      out.push({ day, value: entries.get(day) ?? 0 });
    }
    return out;
  }

  function weeklySummary(asOf = clock()) {
    const end = dateOnly(asOf, 'asOf');
    const start = addDays(end, -6);
    const weekStart = dayKey(start);
    const weekEnd = dayKey(end);

    const journalRows = db
      .prepare('SELECT mood, energy, note FROM journal WHERE day >= ? AND day <= ?')
      .all(weekStart, weekEnd);
    let moodSum = 0;
    let moodCount = 0;
    let energySum = 0;
    let energyCount = 0;
    let daysJournaled = 0;
    let entries = 0;
    for (const row of journalRows) {
      const hasMood = row.mood !== null && row.mood !== undefined;
      const hasEnergy = row.energy !== null && row.energy !== undefined;
      const note = typeof row.note === 'string' ? row.note.trim() : '';
      if (hasMood) {
        moodSum += Number(row.mood);
        moodCount++;
      }
      if (hasEnergy) {
        energySum += Number(row.energy);
        energyCount++;
      }
      if (hasMood || hasEnergy || note) daysJournaled++;
      if (note) entries++;
    }

    const habitCountStmt = db.prepare(
      'SELECT COUNT(*) AS count FROM habit_entries ' +
        'WHERE habit_id = ? AND day >= ? AND day <= ? AND value >= ?'
    );
    const habits = db
      .prepare(
        'SELECT id, name, target, freq_num FROM habits WHERE archived = 0 ORDER BY created, rowid'
      )
      .all()
      .map((habit) => ({
        id: habit.id,
        name: habit.name,
        count: Number(habitCountStmt.get(habit.id, weekStart, weekEnd, habit.target).count),
        target: Number(habit.freq_num)
      }));

    return {
      weekStart,
      weekEnd,
      moodAvg: round1(moodSum, moodCount),
      energyAvg: round1(energySum, energyCount),
      daysJournaled,
      habits,
      entries
    };
  }

  function getReview(week) {
    if (typeof week !== 'string' || !week.trim()) return null;
    const row = db.prepare('SELECT week, body, created FROM reviews WHERE week = ?').get(week.trim());
    return row ? { week: row.week, body: row.body ?? '', created: Number(row.created) } : null;
  }

  function saveReview(week, body) {
    if (typeof week !== 'string' || !week.trim() || week.trim().length > 64)
      throw new Error('Week is required (up to 64 characters).');
    if (typeof body !== 'string') throw new Error('Review body must be text.');
    const cleanWeek = week.trim();
    const now = currentDate();
    db.prepare(
      'INSERT INTO reviews(week, body, created) VALUES (?, ?, ?) ' +
        'ON CONFLICT(week) DO UPDATE SET body = excluded.body, created = excluded.created'
    ).run(cleanWeek, body, now.getTime());
    return getReview(cleanWeek);
  }

  function latestReview() {
    const row = db.prepare('SELECT week, body, created FROM reviews ORDER BY week DESC LIMIT 1').get();
    return row ? { week: row.week, body: row.body ?? '', created: Number(row.created) } : null;
  }

  function eraseAll() {
    db.exec('DELETE FROM habit_entries; DELETE FROM habits; DELETE FROM journal; DELETE FROM reviews;');
    return today();
  }

  function view() {
    const current = today();
    const heatmaps = {};
    for (const habit of current.habits) heatmaps[habit.id] = heatmap(habit.id);
    return { ...current, heatmaps, review: latestReview() };
  }

  function close() {
    db.close();
  }

  return {
    today,
    setMood,
    setEnergy,
    setNote,
    addHabit,
    archiveHabit,
    setHabit,
    streak,
    heatmap,
    weeklySummary,
    saveReview,
    getReview,
    eraseAll,
    view,
    exportAll() {
      return {
        journal: db.prepare('SELECT day, mood, energy, note, updated FROM journal ORDER BY day').all(),
        habits: db
          .prepare('SELECT id, name, question, kind, target, unit, freq_num, freq_den, reminder, archived, created FROM habits ORDER BY created')
          .all(),
        habitEntries: db.prepare('SELECT habit_id AS habitId, day, value, created FROM habit_entries ORDER BY day').all(),
        reviews: db.prepare('SELECT week, body, created FROM reviews ORDER BY week').all()
      };
    },
    close
  };
}
