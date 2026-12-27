import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCapture } from '../src/capture.js';
import { createHub } from '../src/hub.js';
import { createAmbient } from '../src/ambient.js';

test('capture timelinePruneBefore removes only rows older than cutoff and validates', () => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-ret-'));
  try {
    let now = 1_800_000_000_000;
    const cap = createCapture(join(dir, 'athena.db'), { clock: () => new Date(now) });
    cap.addTimeline({ text: 'old one', source: 'screen' });
    now += 1000;
    cap.addTimeline({ text: 'old two', source: 'screen' });
    now += 10 * 86400000;
    cap.addTimeline({ text: 'fresh', source: 'screen' });
    assert.equal(cap.timelinePruneBefore(0), 0);
    assert.equal(cap.timelinePruneBefore(NaN), 0);
    assert.equal(cap.timelinePruneBefore(now - 5 * 86400000), 2);
    const rows = cap.timelineRecent({ since: 0, limit: 10 });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].text, 'fresh');
    cap.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hub profile timelineDays: opt-in pruning, validation, default off', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-ret-hub-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = new Date('2026-12-01T12:00:00.000Z');
  const hub = createHub(dir, '', { clock: () => now });
  const base = {
    name: '',
    voice: 3,
    speed: 1,
    minutes: 60,
    games: '',
    breaks: true,
    gamesOnly: false,
    pallasReactions: false,
    clipboardHistory: false,
    screenTimeline: true,
    ambientCapture: false,
    almanac: false,
    briefAt: ''
  };
  await hub.handle('owner', 'profile', { ...base });
  hub.capture().addTimeline({ text: 'day zero note', source: 'screen' });
  now = new Date('2026-12-11T12:00:00.000Z');
  hub.capture().addTimeline({ text: 'day ten note', source: 'screen' });
  // default timelineDays 0: nothing pruned on a normal save
  const saved = await hub.handle('owner', 'profile', { ...base });
  assert.equal(hub.capture().timelineRecent({ since: 0, limit: 10 }).length, 2);
  assert.equal(saved.profile.timelineDays, 0);
  // invalid values rejected
  for (const bad of [-1, 91, 1.5, '7']) {
    await assert.rejects(() => hub.handle('owner', 'profile', { ...base, timelineDays: bad }), /Timeline retention/);
  }
  // opt in 5 days → immediate prune removes day-zero row only
  const opted = await hub.handle('owner', 'profile', { ...base, timelineDays: 5 });
  const left = hub.capture().timelineRecent({ since: 0, limit: 10 });
  assert.equal(left.length, 1);
  assert.equal(left[0].text, 'day ten note');
  assert.equal(opted.profile.timelineDays, 5);
  // new timeline writes still enforce the setting
  now = new Date('2026-12-20T12:00:00.000Z');
  hub.timeline('day twenty note', 'screen');
  const after = hub.capture().timelineRecent({ since: 0, limit: 10 });
  assert.equal(after.length, 1);
  assert.equal(after[0].text, 'day twenty note');
  // turning it off keeps the rows and stops pruning
  await hub.handle('owner', 'profile', { ...base, timelineDays: 0 });
  now = new Date('2026-12-30T12:00:00.000Z');
  await hub.handle('owner', 'profile', { ...base, timelineDays: 0 });
  assert.equal(hub.capture().timelineRecent({ since: 0, limit: 10 }).length, 1);
});

test('ambient retention narrows to timelineDays when set, keeps 7-day default', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-ret-amb-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = Date.parse('2026-12-27T10:00:00.000Z');
  let ms = base;
  let frameValue = 10;
  let profile = { ambientCapture: true, timelineDays: 1 };
  const ambient = createAmbient({
    dir,
    clock: () => new Date(ms),
    profile: () => profile,
    snapshot: async () => Buffer.alloc(500, frameValue),
    describe: async () => 'caption',
    ocr: async () => ''
  });
  const first = await ambient.tick();
  assert.ok(first);
  ms += 3 * 86400000;
  frameValue = 200;
  const second = await ambient.tick();
  assert.ok(second);
  assert.equal(ambient.list().length, 1);
  assert.equal(existsSync(join(dir, 'ambient', first.file)), false);
  // With 3-day ambient own cap but timelineDays off, a second frame 6 days later is retained under 7-day default
  const dir2 = mkdtempSync(join(tmpdir(), 'athena-ret-amb2-'));
  t.after(() => rmSync(dir2, { recursive: true, force: true }));
  let ms2 = base;
  let val2 = 20;
  profile = { ambientCapture: true, timelineDays: 0 };
  const ambient2 = createAmbient({
    dir: dir2,
    clock: () => new Date(ms2),
    profile: () => profile,
    snapshot: async () => Buffer.alloc(500, val2),
    describe: async () => 'caption',
    ocr: async () => ''
  });
  const a = await ambient2.tick();
  assert.ok(a);
  ms2 += 3 * 86400000;
  val2 = 210;
  const b = await ambient2.tick();
  assert.ok(b);
  assert.equal(ambient2.list().length, 2);
});
