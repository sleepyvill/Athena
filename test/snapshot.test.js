import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSettingsSnapshot, validateSnapshot, SnapshotError, SNAPSHOT_SCHEMA } from '../src/snapshot.js';
import { createHub } from '../src/hub.js';

test('snapshot allowlist excludes secrets and keeps settings', () => {
  const secret = 'sk-SECRET-123456';
  const db = {
    profile: {
      name: 'dj',
      voice: 2,
      speed: 1.1,
      minutes: 45,
      games: 'cs2',
      breaks: false,
      gamesOnly: true,
      pallasReactions: true,
      clipboardHistory: false,
      screenTimeline: true,
      ambientCapture: false,
      almanac: true,
      timelineDays: 14,
      briefAt: '07:30',
      extraSecret: 'nope'
    },
    config: { provider: 'opencode-go', model: 'qwen', key: secret, url: 'https://secret.example', session: 'sess-secret', localFallback: true },
    devices: [
      { id: 'd1', name: 'Desk lamp', type: 'home', url: 'http://ha.local', token: 'tok-secret', entity: 'light.desk' },
      { name: 'Bad' }
    ],
    skillPermissions: { weather: 'ask', lights: 'off', junk: 'weird' }
  };
  const snap = buildSettingsSnapshot({
    db,
    aliases: { list: () => [{ id: 'a', from: 'tee vee', to: 'TV', created: 1 }] },
    groups: { list: () => [{ id: 'g', name: 'Office', deviceIds: ['d1', 'd2'], created: 1 }] },
    watchwords: { list: () => [{ id: 'w', keyword: 'deploy failed', created: 1 }] },
    skills: [
      { slug: 'weather', name: 'Weather', valid: true },
      { slug: 'lights', name: 'Lights', valid: false }
    ],
    routines: [{ name: 'Morning', program: '/usr/bin/secretpath', args: ['--token', 'x'] }],
    clock: () => new Date('2026-12-27T07:00:00.000Z')
  });
  assert.equal(snap.schema, SNAPSHOT_SCHEMA);
  assert.equal(snap.version, 1);
  assert.equal(snap.exportedAt, '2026-12-27T07:00:00.000Z');
  const raw = JSON.stringify(snap);
  for (const leak of [secret, 'secret.example', 'sess-secret', 'tok-secret', 'http://ha.local', 'light.desk', 'extraSecret', 'secretpath', '--token']) {
    assert.equal(raw.includes(leak), false, 'leaked ' + leak);
  }
  assert.equal(snap.profile.name, 'dj');
  assert.equal(snap.profile.timelineDays, 14);
  assert.equal(snap.profile.briefAt, '07:30');
  assert.deepEqual(snap.devices, [
    { name: 'Desk lamp', type: 'home' },
    { name: 'Bad', type: '' }
  ]);
  assert.deepEqual(snap.aliases, [{ from: 'tee vee', to: 'TV' }]);
  assert.deepEqual(snap.groups, [{ name: 'Office', devices: 2 }]);
  assert.deepEqual(snap.watchwords, ['deploy failed']);
  assert.deepEqual(snap.skills, [
    { slug: 'weather', name: 'Weather', valid: true },
    { slug: 'lights', name: 'Lights', valid: false }
  ]);
  assert.deepEqual(snap.skillPermissions, { weather: 'ask', lights: 'off' });
  assert.deepEqual(snap.routines, ['Morning']);
  assert.equal(snap.model.provider, 'opencode-go');
  assert.equal(snap.model.localFallback, true);
});

test('snapshot defaults and malformed inputs stay safe', () => {
  const snap = buildSettingsSnapshot();
  assert.equal(snap.profile.voice, 3);
  assert.equal(snap.profile.breaks, true);
  assert.equal(snap.profile.timelineDays, 0);
  assert.deepEqual(snap.devices, []);
  assert.deepEqual(snap.aliases, []);
  assert.deepEqual(snap.skillPermissions, {});
  const weird = buildSettingsSnapshot({
    db: { profile: { timelineDays: 999, briefAt: '99:99', voice: 7, speed: 'fast' }, devices: 'nope' }
  });
  assert.equal(weird.profile.timelineDays, 0);
  assert.equal(weird.profile.briefAt, '');
  assert.equal(weird.profile.voice, 3);
  assert.equal(weird.profile.speed, 1);
  assert.deepEqual(weird.devices, []);
});

test('snapshot through hub: owner op returns allowlisted JSON, phone rejected, bad action', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-snap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  const base = {
    name: 'dj',
    voice: 3,
    speed: 1,
    minutes: 60,
    games: 'cs2',
    breaks: true,
    gamesOnly: false,
    pallasReactions: false,
    clipboardHistory: false,
    screenTimeline: false,
    ambientCapture: false,
    almanac: false,
    timelineDays: 7,
    briefAt: '07:15'
  };
  await hub.handle('owner', 'profile', base);
  await hub.handle('owner', 'aliases', { action: 'add', from: 'tee vee', to: 'TV' });
  await hub.handle('owner', 'watchwords', { action: 'add', keyword: 'deploy failed' });
  await hub.handle('owner', 'add', {
    name: 'Desk lamp',
    type: 'home',
    url: 'http://ha.local:8123',
    token: 'tok-secret',
    entity: 'light.desk'
  });
  const op = await hub.handle('owner', 'snapshot', { action: 'export' });
  const raw = JSON.stringify(op.snapshot);
  assert.equal(op.snapshot.profile.name, 'dj');
  assert.equal(op.snapshot.profile.timelineDays, 7);
  assert.deepEqual(op.snapshot.aliases, [{ from: 'tee vee', to: 'TV' }]);
  assert.deepEqual(op.snapshot.watchwords, ['deploy failed']);
  assert.equal(raw.includes('tok-secret'), false);
  assert.equal(raw.includes('ha.local'), false);
  assert.equal(raw.includes('light.desk'), false);
  assert.equal(raw.includes(hub.ownerKey), false);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  await assert.rejects(() => hub.handle(phone, 'snapshot', { action: 'export' }), /host PC/);
  await assert.rejects(() => hub.handle('owner', 'snapshot', { action: 'nope' }), /Unknown snapshot action/);
});

const validSnapshot = {
  schema: SNAPSHOT_SCHEMA,
  version: 1,
  profile: {
    name: 'Imported dj',
    voice: 1,
    speed: 1.05,
    minutes: 45,
    games: 'cs2',
    breaks: false,
    gamesOnly: true,
    pallasReactions: true,
    clipboardHistory: false,
    screenTimeline: true,
    ambientCapture: false,
    almanac: false,
    timelineDays: 14,
    briefAt: '07:30'
  },
  aliases: [
    { from: 'tee vee', to: 'TV' },
    { from: 'en passant', to: 'castle' }
  ],
  watchwords: ['deploy failed', 'out of memory'],
  skillPermissions: { weather: 'ask', lights: 'off' }
};

test('validateSnapshot accepts exported shape and rejects malformed sections', () => {
  const ok = validateSnapshot(validSnapshot);
  assert.equal(ok.profile.name, 'Imported dj');
  assert.equal(ok.profile.timelineDays, 14);
  assert.deepEqual(ok.counts, { aliases: 2, watchwords: 2, skillPermissions: 2, profileFields: 14 });
  const bad = [
    [null, /not a settings snapshot/],
    [[], /not a settings snapshot/],
    [{ ...validSnapshot, schema: 'other' }, /Unsupported settings snapshot/],
    [{ ...validSnapshot, version: 2 }, /Unsupported settings snapshot/],
    [{ schema: SNAPSHOT_SCHEMA, version: 1 }, /missing profile/],
    [{ ...validSnapshot, profile: { ...validSnapshot.profile, voice: 9 } }, /voice is invalid/],
    [{ ...validSnapshot, profile: { ...validSnapshot.profile, speed: 2 } }, /speed is invalid/],
    [{ ...validSnapshot, profile: { ...validSnapshot.profile, minutes: 0 } }, /break interval/],
    [{ ...validSnapshot, profile: { ...validSnapshot.profile, timelineDays: 99 } }, /timeline retention/],
    [{ ...validSnapshot, profile: { ...validSnapshot.profile, briefAt: '25:00' } }, /brief time/],
    [{ ...validSnapshot, profile: { ...validSnapshot.profile, breaks: 'yes' } }, /option “breaks”/],
    [{ ...validSnapshot, aliases: [{ from: 'a', to: 'b' }] }, /alias entry/],
    [{ ...validSnapshot, aliases: [{ from: 'tv', to: 'tv' }] }, /alias entry/],
    [
      { ...validSnapshot, aliases: [{ from: 'tv', to: 'Television' }, { from: 'TV', to: 'Telly' }] },
      /duplicate aliases/
    ],
    [{ ...validSnapshot, aliases: 'nope' }, /aliases must be a list/],
    [{ ...validSnapshot, watchwords: ['x'] }, /watchword entry/],
    [{ ...validSnapshot, watchwords: ['deploy', 'DEPLOY'] }, /duplicate watchwords/],
    [{ ...validSnapshot, watchwords: Array.from({ length: 21 }, (_, i) => 'word' + i) }, /at most 20/],
    [{ ...validSnapshot, skillPermissions: { weather: 'allow' } }, /skill permissions/],
    [{ ...validSnapshot, skillPermissions: [] }, /skill permissions/]
  ];
  for (const [snap, pattern] of bad) {
    assert.throws(() => validateSnapshot(snap), pattern);
    try {
      validateSnapshot(snap);
    } catch (e) {
      assert.equal(e instanceof SnapshotError, true);
    }
  }
});

test('snapshot import: dry-run previews, invalid files do not mutate, import replaces allowlisted sections', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-snap-imp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  const base = {
    name: 'Original',
    voice: 3,
    speed: 1,
    minutes: 60,
    games: 'minecraft',
    breaks: true,
    gamesOnly: false,
    pallasReactions: false,
    clipboardHistory: false,
    screenTimeline: false,
    ambientCapture: false,
    almanac: false,
    timelineDays: 0,
    briefAt: ''
  };
  await hub.handle('owner', 'profile', base);
  await hub.handle('owner', 'aliases', { action: 'add', from: 'old alias', to: 'Old' });
  await hub.handle('owner', 'watchwords', { action: 'add', keyword: 'keep me' });
  await hub.handle('owner', 'skillMode', { slug: 'weather', mode: 'off' });

  const preview = await hub.handle('owner', 'snapshot', { action: 'import', snapshot: validSnapshot, dryRun: true });
  assert.equal(preview.imported, false);
  assert.deepEqual(preview.preview.counts, { aliases: 2, watchwords: 2, skillPermissions: 2, profileFields: 14 });
  assert.ok(preview.preview.skipped.includes('devices'));
  let current = await hub.handle('owner', 'snapshot', { action: 'export' });
  assert.equal(current.snapshot.profile.name, 'Original');
  assert.deepEqual(current.snapshot.aliases, [{ from: 'old alias', to: 'Old' }]);
  assert.deepEqual(current.snapshot.watchwords, ['keep me']);
  assert.equal(current.snapshot.skillPermissions.weather, 'off');

  await assert.rejects(
    () => hub.handle('owner', 'snapshot', { action: 'import', snapshot: { ...validSnapshot, profile: { ...validSnapshot.profile, voice: 9 } } }),
    /Snapshot profile voice is invalid/
  );
  await assert.rejects(
    () => hub.handle('owner', 'snapshot', { action: 'import', snapshot: { ...validSnapshot, watchwords: ['ok', 5] } }),
    /watchword entry is invalid/
  );
  current = await hub.handle('owner', 'snapshot', { action: 'export' });
  assert.equal(current.snapshot.profile.name, 'Original');
  assert.deepEqual(current.snapshot.watchwords, ['keep me']);

  const imported = await hub.handle('owner', 'snapshot', { action: 'import', snapshot: validSnapshot });
  assert.equal(imported.imported, true);
  assert.equal(imported.counts.aliases, 2);
  current = await hub.handle('owner', 'snapshot', { action: 'export' });
  for (const key of ['name', 'voice', 'speed', 'minutes', 'games', 'breaks', 'gamesOnly', 'pallasReactions', 'timelineDays', 'briefAt']) {
    assert.equal(current.snapshot.profile[key], validSnapshot.profile[key]);
  }
  assert.equal(current.snapshot.profile.screenTimeline, true);
  assert.deepEqual(current.snapshot.aliases, [
    { from: 'en passant', to: 'castle' },
    { from: 'tee vee', to: 'TV' }
  ]);
  assert.deepEqual(current.snapshot.watchwords, ['deploy failed', 'out of memory']);
  assert.deepEqual(current.snapshot.skillPermissions, { weather: 'ask', lights: 'off' });

  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  await assert.rejects(() => hub.handle(phone, 'snapshot', { action: 'import', snapshot: validSnapshot }), /host PC/);
});
