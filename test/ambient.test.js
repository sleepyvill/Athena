import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
  mkdirSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAmbient } from '../src/ambient.js';

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-ambient-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function frame(value, length = 800) {
  return Buffer.alloc(length, value);
}

function fakeClock(start = '2026-12-27T10:00:00.000Z') {
  let now = Date.parse(start);
  return {
    clock: () => new Date(now),
    advance(ms) {
      now += ms;
    }
  };
}

test('tick does nothing when ambientCapture is not enabled', async (t) => {
  const dir = tempDir(t);
  let snapshots = 0;
  let onTextCalls = 0;
  const ambient = createAmbient({
    dir,
    profile: () => ({ ambientCapture: false }),
    snapshot: async () => {
      snapshots++;
      return frame(120);
    },
    onText: () => onTextCalls++
  });
  assert.equal(await ambient.tick(), null);
  assert.equal(snapshots, 0);
  assert.equal(onTextCalls, 0);
  assert.deepEqual(ambient.list(), []);
  assert.equal(existsSync(join(dir, 'ambient', 'index.json')), false);
});

test('tick stores keyframe, caption, ocr and calls onText', async (t) => {
  const dir = tempDir(t);
  const { clock } = fakeClock();
  const seen = {};
  let onTextArgs = null;
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => frame(200),
    describe: async (buf, kind) => {
      seen.describeBuf = buf;
      seen.describeKind = kind;
      return '  Editor with code  ';
    },
    ocr: async (path) => {
      seen.ocrPath = path;
      return '  hello   world\nsecond   line  ';
    },
    onText: (text, source) => {
      onTextArgs = [text, source];
    }
  });

  const entry = await ambient.tick();
  assert.ok(entry);
  const ambientDir = join(dir, 'ambient');
  const filePath = join(ambientDir, entry.file);
  assert.match(entry.file, /^frame-.+\.jpg$/);
  assert.equal(entry.at, '2026-12-27T10:00:00.000Z');
  assert.equal(entry.caption, 'Editor with code');
  assert.equal(entry.ocr, 'hello world second line');
  assert.equal(entry.bytes, 800);
  assert.match(entry.hash, /^[0-9a-f]{64}$/);
  assert.equal(typeof entry.id, 'string');
  assert.deepEqual(existsSync(filePath), true);
  assert.equal(statSync(filePath).mode & 0o777, 0o600);

  assert.equal(seen.describeKind, 'screen');
  assert.ok(Buffer.isBuffer(seen.describeBuf));
  assert.equal(seen.ocrPath, filePath);
  assert.deepEqual(onTextArgs, ['Editor with code · hello world second line', 'ambient']);

  const index = JSON.parse(readFileSync(join(ambientDir, 'index.json'), 'utf8'));
  assert.deepEqual(index.entries, [entry]);
  assert.deepEqual(ambient.list(), [entry]);
});

test('identical JPEG is skipped and different JPEG only after 10 seconds', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  let current = frame(200);
  let onTextCalls = 0;
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => current,
    describe: async () => 'screen text',
    ocr: async () => '',
    onText: () => onTextCalls++
  });

  const first = await ambient.tick();
  assert.ok(first);
  assert.equal(onTextCalls, 1);

  advance(20_000);
  assert.equal(await ambient.tick(), null, 'same hash skipped even after 10s');

  advance(20_000);
  current = frame(30);
  const second = await ambient.tick();
  assert.ok(second);
  assert.notEqual(second.hash, first.hash);
  assert.equal(onTextCalls, 2);
  assert.equal(ambient.list().length, 2);

  advance(5_000);
  current = frame(220);
  assert.equal(await ambient.tick(), null, 'new frame inside 10s window skipped');

  advance(6_000);
  const third = await ambient.tick();
  assert.ok(third);
  assert.equal(ambient.list().length, 3);
});

test('scene-change heuristic skips near-identical frames and accepts clear changes', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  let current = frame(100, 1000);
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => current,
    describe: async () => 'desk',
    ocr: async () => ''
  });

  assert.ok(await ambient.tick());

  advance(20_000);
  current = frame(101, 1000);
  assert.equal(await ambient.tick(), null, 'avg delta 1 < 1.5 with same length skipped');

  advance(20_000);
  current = frame(103, 1000);
  const changed = await ambient.tick();
  assert.ok(changed, 'avg delta 3 accepted');

  advance(20_000);
  current = frame(104, 600);
  assert.equal(await ambient.tick(), null, 'avg delta 1 with >50% overlap still skipped');

  advance(20_000);
  current = frame(104, 300);
  const resized = await ambient.tick();
  assert.ok(resized, 'different length with <=50% overlap treated as scene change');
  assert.equal(ambient.list().length, 3);
});

test('caps entries at 200 and deletes pruned frame files', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  const frames = [frame(20, 32), frame(220, 32)];
  let index = 0;
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => frames[index % 2],
    describe: async () => `capture ${index}`,
    ocr: async () => ''
  });
  const ambientDir = join(dir, 'ambient');
  const firstPath = () => {
    const entries = ambient.list({ limit: 500 });
    return join(ambientDir, entries[0].file);
  };

  const first = await ambient.tick();
  const firstFile = join(ambientDir, first.file);
  assert.ok(existsSync(firstFile));

  for (index = 1; index <= 200; index++) {
    advance(20_000);
    const entry = await ambient.tick();
    assert.ok(entry, `tick ${index} captured`);
  }

  const entries = ambient.list({ limit: 500 });
  assert.equal(entries.length, 200);
  assert.equal(ambient.status().count, 200);
  assert.equal(entries[0].caption, 'capture 200');
  assert.equal(entries[199].caption, 'capture 1');
  assert.equal(existsSync(firstFile), false, 'pruned keyframe removed');
  assert.equal(firstPath().includes(first.file), false);
  const jpgs = readdirSync(ambientDir).filter((name) => name.endsWith('.jpg'));
  assert.equal(jpgs.length, 200);
  const indexJson = JSON.parse(readFileSync(join(ambientDir, 'index.json'), 'utf8'));
  assert.equal(indexJson.entries.length, 200);
});

test('prunes entries older than 7 days and deletes their files', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  let current = frame(10);
  let caption = 'first';
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => current,
    describe: async () => caption,
    ocr: async () => ''
  });
  const ambientDir = join(dir, 'ambient');
  const day = 24 * 60 * 60 * 1000;

  const first = await ambient.tick();
  const firstFile = join(ambientDir, first.file);

  advance(6 * day);
  current = frame(200);
  caption = 'second';
  const second = await ambient.tick();
  const secondFile = join(ambientDir, second.file);
  assert.ok(firstFile && secondFile && existsSync(firstFile) && existsSync(secondFile));

  advance(day);
  assert.equal(ambient.prune(), 0, 'both still within 7 days');

  advance(day);
  assert.equal(ambient.prune(), 1, 'first entry is 8 days old');
  assert.equal(existsSync(firstFile), false);
  assert.equal(existsSync(secondFile), true);
  assert.deepEqual(
    ambient.list().map((e) => e.caption),
    ['second']
  );
  const onDisk = JSON.parse(readFileSync(join(ambientDir, 'index.json'), 'utf8'));
  assert.deepEqual(
    onDisk.entries.map((e) => e.caption),
    ['second']
  );

  advance(5 * day);
  current = frame(90);
  caption = 'third';
  const third = await ambient.tick();
  assert.ok(third);
  assert.deepEqual(
    ambient.list().map((e) => e.caption),
    ['third', 'second']
  );
  assert.equal(existsSync(secondFile), true);

  advance(2 * day);
  current = frame(250);
  caption = 'fourth';
  const fourth = await ambient.tick();
  assert.ok(fourth);
  assert.deepEqual(
    ambient.list().map((e) => e.caption),
    ['fourth', 'third']
  );
  assert.equal(existsSync(secondFile), false, 'expired on tick');
});

test('search finds captions and ocr, list is newest first with limit', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  const plans = [
    { buf: frame(10), caption: 'Mail inbox open', ocr: 'invoice due friday' },
    { buf: frame(100), caption: 'Terminal window', ocr: 'npm run build' },
    { buf: frame(200), caption: 'Calendar week', ocr: 'standup at nine' },
    { buf: frame(50), caption: 'Browser tab', ocr: 'INVOICE history' }
  ];
  let i = 0;
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => plans[i].buf,
    describe: async () => plans[i].caption,
    ocr: async () => plans[i].ocr
  });
  const created = [];
  for (i = 0; i < plans.length; i++) {
    if (i) advance(20_000);
    created.push(await ambient.tick());
  }

  assert.equal(ambient.search('invoice').length, 2);
  assert.deepEqual(
    ambient.search('invoice').map((e) => e.caption),
    ['Browser tab', 'Mail inbox open']
  );
  assert.deepEqual(
    ambient.search('BUILD').map((e) => e.caption),
    ['Terminal window']
  );
  assert.equal(ambient.search('invoice', { limit: 1 }).length, 1);
  assert.equal(ambient.search('nothing-here').length, 0);
  assert.equal(ambient.search('').length, 0);

  const newestFirst = ambient.list();
  assert.deepEqual(
    newestFirst.map((e) => e.caption),
    ['Browser tab', 'Calendar week', 'Terminal window', 'Mail inbox open']
  );
  assert.deepEqual(
    ambient.list({ limit: 2 }).map((e) => e.caption),
    ['Browser tab', 'Calendar week']
  );
  assert.deepEqual(ambient.list({ limit: 0 }), []);
  assert.deepEqual(ambient.status(), {
    running: false,
    count: 4,
    lastCapture: created[3].at,
    dir: join(dir, 'ambient')
  });
});

test('clear removes keyframe files and empties index', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  let value = 20;
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => frame(value),
    describe: async () => 'frame caption',
    ocr: async () => 'ocr text'
  });
  const ambientDir = join(dir, 'ambient');
  const a = await ambient.tick();
  advance(20_000);
  value = 180;
  const b = await ambient.tick();
  assert.ok(existsSync(join(ambientDir, a.file)));
  assert.ok(existsSync(join(ambientDir, b.file)));

  ambient.clear();
  assert.equal(existsSync(join(ambientDir, a.file)), false);
  assert.equal(existsSync(join(ambientDir, b.file)), false);
  assert.deepEqual(readdirSync(ambientDir), ['index.json']);
  assert.deepEqual(JSON.parse(readFileSync(join(ambientDir, 'index.json'), 'utf8')), {
    entries: []
  });
  assert.deepEqual(ambient.list(), []);
  assert.equal(ambient.status().count, 0);
  assert.equal(ambient.status().lastCapture, null);
});

test('snapshot failure or absence returns null quietly', async (t) => {
  const dir = tempDir(t);
  const { clock } = fakeClock();
  const failing = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => {
      throw new Error('desktop sharing not active');
    },
    describe: async () => 'never',
    ocr: async () => 'never',
    onText: () => assert.fail('onText must not be called')
  });
  assert.equal(await failing.tick(), null);
  assert.deepEqual(failing.list(), []);

  const missing = createAmbient({
    dir: tempDir(t),
    clock,
    profile: () => ({ ambientCapture: true })
  });
  assert.equal(await missing.tick(), null);
  assert.deepEqual(missing.list(), []);
});

test('start and stop toggle running state and tick on interval', async (t) => {
  const dir = tempDir(t);
  const { clock } = fakeClock();
  let snaps = 0;
  const ambient = createAmbient({
    dir,
    clock,
    intervalMs: 25,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => {
      snaps++;
      return frame(150);
    },
    describe: async () => 'interval capture',
    ocr: async () => ''
  });
  assert.equal(ambient.status().running, false);
  ambient.start();
  assert.equal(ambient.status().running, true);
  ambient.start();
  await new Promise((resolve) => setTimeout(resolve, 80));
  ambient.stop();
  ambient.stop();
  assert.equal(ambient.status().running, false);
  assert.ok(snaps >= 1);
  assert.ok(ambient.list().length >= 1);
});

test('malformed index resets, empty caption still stores keyframe without onText', async (t) => {
  const dir = tempDir(t);
  const ambientDir = join(dir, 'ambient');
  mkdirSync(ambientDir, { recursive: true });
  writeFileSync(join(ambientDir, 'index.json'), '{not json');
  const { clock } = fakeClock();
  let onTextCalls = 0;
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => frame(140),
    describe: async () => '   ',
    ocr: async () => '',
    onText: () => onTextCalls++
  });
  assert.deepEqual(ambient.list(), []);
  const entry = await ambient.tick();
  assert.ok(entry);
  assert.equal(entry.caption, '');
  assert.equal(entry.ocr, '');
  assert.ok(existsSync(join(ambientDir, entry.file)));
  assert.equal(onTextCalls, 0);
  const index = JSON.parse(readFileSync(join(ambientDir, 'index.json'), 'utf8'));
  assert.equal(index.entries.length, 1);
  assert.equal(existsSync(join(ambientDir, 'index.json.new')), false);
});

test('ocr duplication, caps, failing describe and empty ocr are handled', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  const longCaption = 'A'.repeat(500);
  const longOcr = 'B'.repeat(700);
  let mode = 0;
  const calls = [];
  const ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => frame(mode === 0 ? 20 : mode === 1 ? 100 : 200),
    describe: async () => {
      if (mode === 0) return 'already contains secret words here';
      if (mode === 1) throw new Error('describe failed');
      return longCaption;
    },
    ocr: async () => {
      if (mode === 0) return 'secret   words';
      if (mode === 1) return 'fallback   ocr\nline';
      return longOcr;
    },
    onText: (text, source) => calls.push([text, source])
  });

  const first = await ambient.tick();
  assert.equal(first.caption, 'already contains secret words here');
  assert.equal(first.ocr, 'secret words');
  assert.deepEqual(calls[0], ['already contains secret words here', 'ambient']);

  advance(20_000);
  mode = 1;
  const second = await ambient.tick();
  assert.equal(second.caption, '');
  assert.equal(second.ocr, 'fallback ocr line');
  assert.deepEqual(calls[1], ['fallback ocr line', 'ambient']);

  advance(20_000);
  mode = 2;
  const third = await ambient.tick();
  assert.equal(third.ocr.length, 600);
  assert.equal(third.ocr, 'B'.repeat(600));
  assert.equal(calls[2][0].length, 900);
  assert.equal(calls[2][0], 'A'.repeat(500) + ' · ' + 'B'.repeat(397));
  assert.equal(calls[2][1], 'ambient');
});

test('reloads persisted index and tolerates missing files', async (t) => {
  const dir = tempDir(t);
  const { clock, advance } = fakeClock();
  let value = 30;
  let ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => frame(value),
    describe: async () => 'persisted',
    ocr: async () => 'text'
  });
  const first = await ambient.tick();
  rmSync(join(dir, 'ambient', first.file));
  advance(20_000);
  value = 200;
  ambient = createAmbient({
    dir,
    clock,
    profile: () => ({ ambientCapture: true }),
    snapshot: async () => frame(value),
    describe: async () => 'second',
    ocr: async () => ''
  });
  assert.equal(ambient.list().length, 1);
  const second = await ambient.tick();
  assert.ok(second, 'missing previous file does not block capture');
  assert.deepEqual(
    ambient.list().map((e) => e.caption),
    ['second', 'persisted']
  );
});
