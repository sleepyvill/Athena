import test from 'node:test';
import assert from 'node:assert/strict';
import { createLetters, weekKey } from '../src/letter.js';

test('weekly letter: facts, compose, idempotent week, Sunday gate', () => {
  const sunday = new Date(2026, 11, 27, 18, 30); // Sunday
  const db = {
    agenda: [
      { kind: 'task', title: 'Ship release', done: +new Date(2026, 11, 26, 12) },
      { kind: 'task', title: 'Old task', done: +new Date(2026, 11, 10, 12) }
    ],
    loops: { items: [{ text: 'email Sam', state: 'open' }, { text: 'pay invoice', state: 'done', closedAt: +new Date(2026, 11, 25, 9) }] },
    dreams: { entries: [{ text: 'A steady week with one stubborn bug.', writtenAt: +new Date(2026, 11, 26, 22) }] },
    history: [{ user: 'hi', reply: 'hello', at: +new Date(2026, 11, 27, 9) }],
    memories: [{ text: 'a' }, { text: 'b' }]
  };
  let saves = 0;
  const letters = createLetters({ db, save: () => saves++, clock: () => sunday });
  const facts = letters.packet(sunday);
  assert.equal(facts.tasksDone, 1);
  assert.equal(facts.loopClosed, 1);
  assert.equal(facts.loopOpen, 1);
  assert.equal(facts.chats, 1);
  assert.equal(facts.memories, 2);
  assert.equal(weekKey(sunday), '2026-12-21');
  assert.equal(letters.shouldWrite(sunday), true);
  assert.equal(letters.shouldWrite(new Date(2026, 11, 27, 17, 0)), false, 'before 18:00');
  assert.equal(letters.shouldWrite(new Date(2026, 11, 26, 19, 0)), false, 'not Sunday');
  const entry = letters.write({ date: sunday });
  assert.match(entry.text, /Week of 2026-12-21: 1 task finished, 1 loop closed, 1 conversation\./);
  assert.match(entry.text, /A steady week with one stubborn bug/);
  assert.match(entry.text, /Still hanging: email Sam/);
  assert.equal(letters.write({ date: sunday }), null, 'once per week');
  assert.equal(letters.shouldWrite(sunday), false);
  assert.equal(letters.latest().id, entry.id);
  assert.equal(letters.list().length, 1);
  assert.equal(letters.remove(entry.id), true);
  assert.ok(saves > 0);
  const quiet = { agenda: [], loops: { items: [] }, history: [], memories: [] };
  const quietLetters = createLetters({ db: quiet, clock: () => sunday });
  assert.equal(quietLetters.write({ date: sunday }), null, 'quiet week skipped');
  const forced = quietLetters.write({ date: sunday, force: true });
  assert.match(forced.text, /A quiet week/);
});
