import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlmanac } from '../src/almanac.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('almanac: notices long-on devices and flickering', () => {
  let now = new Date(2026, 11, 27, 18, 0).getTime();
  const db = {};
  const a = createAlmanac({ db, clock: () => new Date(now) });
  assert.equal(a.observe('d1', 'Desk lamp', 'on'), null);
  now += 20 * 60000;
  assert.equal(a.observe('d1', 'Desk lamp', 'on'), null);
  now += 26 * 60000;
  const note = a.observe('d1', 'Desk lamp', 'on');
  assert.match(note.text, /Desk lamp has been on for 46 minutes/);
  assert.equal(a.observe('d1', 'Desk lamp', 'on'), null, 'single note per stretch');
  now += 60000;
  const stale = a.observe('d1', 'Desk lamp', 'off');
  assert.match(stale.text, /stayed on for 47 minutes/);
  for (let i = 0; i < 4; i++) {
    now += 60000;
    a.observe('d2', 'Porch light', i % 2 === 0 ? 'on' : 'off');
  }
  assert.ok(a.list().some((n) => /flickering/.test(n.text)));
  assert.equal(a.list({ limit: 2 }).length, 2);
  a.clear();
  assert.equal(a.list().length, 0);
});

test('almanac through hub: poll stub, state, notes and voice', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-almanac-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let when = new Date(2026, 11, 27, 18, 0);
  const hub = createHub(dir, '', { clock: () => when });
  await hub.handle('owner', 'add', {
    name: 'Desk lamp',
    type: 'home',
    url: 'http://127.0.0.1:8123',
    token: 'test-secret',
    entity: 'light.desk'
  });
  await hub.handle('owner', 'profile', {
    name: '', voice: 3, speed: 1, minutes: 60, games: '', breaks: true, gamesOnly: false,
    pallasReactions: false, clipboardHistory: false, screenTimeline: false, ambientCapture: false, almanac: true
  });
  const poll = async () => 'Desk lamp is on.';
  await hub.checkAlmanac(poll);
  when = new Date(2026, 11, 27, 18, 50);
  const created = await hub.checkAlmanac(poll);
  assert.ok(created >= 1);
  const state = await hub.handle('owner', 'state', {});
  assert.ok(state.almanac.notes.length >= 1);
  assert.match(state.almanac.notes[0].text, /has been on for 50 minutes/);
  const voice = await hub.handle('owner', 'ask', { text: "what's the house saying" });
  assert.match(voice.reply, /Desk lamp has been on for 50 minutes/);
  await hub.handle('owner', 'almanac', { action: 'clear' });
  assert.equal((await hub.handle('owner', 'state', {})).almanac.notes.length, 0);
});
