import test from 'node:test';
import assert from 'node:assert/strict';
import { createPallas, moodOf } from '../src/pallas.js';

test('pallas energy: drains on proactive, recovers quietly, lifts on interaction', () => {
  let now = new Date(2026, 11, 27, 9, 0).getTime();
  const db = {};
  let saves = 0;
  const p = createPallas({ db, save: () => saves++, clock: () => new Date(now) });
  assert.equal(p.state().energy, 100);
  assert.equal(p.state().mood, 'bright');
  for (let i = 0; i < 9; i++) p.proactive();
  assert.equal(p.state().energy, 28);
  assert.equal(p.state().canSpeak, true);
  p.proactive();
  assert.equal(p.state().energy, 20);
  assert.equal(p.state().mood, 'drowsy');
  assert.equal(p.gate().allow, false, 'drowsy blocks proactive speech');
  now += 10 * 60000; // ten quiet minutes -> +5
  assert.equal(p.state().energy, 25);
  assert.equal(p.gate().allow, true);
  const after = p.interaction();
  assert.equal(after.energy, 29);
  assert.ok(saves > 0);
  assert.equal(moodOf(70), 'bright');
  assert.equal(moodOf(44), 'restless');
  assert.equal(moodOf(0), 'drowsy');
});

test('pallas energy persists in db and clamps at 100', () => {
  let now = 1000000;
  const db = {};
  const p = createPallas({ db, clock: () => new Date(now) });
  p.interaction();
  assert.equal(db.pallas.energy, 100);
  for (let i = 0; i < 20; i++) p.proactive();
  assert.equal(db.pallas.energy, 0);
  now += 24 * 3600000;
  assert.equal(p.state().energy, 100);
  const again = createPallas({ db, clock: () => new Date(now) });
  assert.equal(again.state().mood, 'bright');
});
