import test from 'node:test';
import assert from 'node:assert/strict';
import { createAcorns, describe } from '../src/acorns.js';

const DAY = 86400000;
const START = Date.UTC(2026, 11, 20, 9, 0, 0);

function setup(t, start = START) {
  const db = {};
  let now = start;
  let saves = 0;
  const clock = () => new Date(now);
  const save = () => {
    saves++;
  };
  const acorns = createAcorns({ db, save, clock });
  return {
    db,
    acorns,
    advance(ms) {
      now += ms;
    },
    setNow(ms) {
      now = ms;
    },
    saves: () => saves,
    now: () => now
  };
}

test('bury validates note text and conditions, normalizes dates, phrases, loops and days', (t) => {
  const { acorns, now } = setup(t);
  const future = now() + DAY;
  const good = { type: 'date', at: future };

  for (const bad of ['', '   ', null, undefined, 42, {}]) {
    assert.throws(() => acorns.bury(bad, good), /note/);
  }
  assert.throws(() => acorns.bury('note', null), /condition/);
  assert.throws(() => acorns.bury('note', {}), /condition/);
  assert.throws(() => acorns.bury('note', { type: 'weather' }), /condition/i);

  assert.throws(() => acorns.bury('note', { type: 'date' }), /time/i);
  assert.throws(() => acorns.bury('note', { type: 'date', at: 'not a date' }), /time/i);
  assert.throws(() => acorns.bury('note', { type: 'date', at: now() - 1 }), /passed/i);
  assert.throws(() => acorns.bury('note', { type: 'date', at: now() }), /passed/i);
  assert.throws(() => acorns.bury('note', { type: 'date', at: NaN }), /time/i);

  assert.throws(() => acorns.bury('note', { type: 'days', days: 0 }), /Days/);
  assert.throws(() => acorns.bury('note', { type: 'days', days: 366 }), /Days/);
  assert.throws(() => acorns.bury('note', { type: 'days', days: '3' }), /Days/);
  assert.throws(() => acorns.bury('note', { type: 'days', days: Infinity }), /Days/);

  assert.throws(() => acorns.bury('note', { type: 'phrase', phrase: 'a' }), /Phrase/);
  assert.throws(() => acorns.bury('note', { type: 'phrase', phrase: '   x   ' }), /Phrase/);
  assert.throws(() => acorns.bury('note', { type: 'phrase', phrase: 'x'.repeat(81) }), /Phrase/);
  assert.throws(() => acorns.bury('note', { type: 'phrase', phrase: 12 }), /Phrase/);

  assert.throws(() => acorns.bury('note', { type: 'loop', keyword: 'x' }), /Keyword/);
  assert.throws(() => acorns.bury('note', { type: 'loop', keyword: 'k'.repeat(41) }), /Keyword/);
  assert.throws(() => acorns.bury('note', { type: 'loop', keyword: null }), /Keyword/);

  const iso = new Date(now() + 2 * DAY).toISOString();
  const dated = acorns.bury('Hidden date note', { type: 'date', at: iso });
  assert.deepEqual(Object.keys(dated).sort(), ['condition', 'id']);
  assert.deepEqual(dated.condition, { type: 'date', at: Date.parse(iso) });
  assert.equal('text' in dated, false);

  const numeric = acorns.bury('Numeric time', { type: 'date', at: now() + 5000 });
  assert.deepEqual(numeric.condition, { type: 'date', at: now() + 5000 });

  const days = acorns.bury('Three days', { type: 'days', days: 3 });
  assert.deepEqual(days.condition, { type: 'date', at: now() + 3 * DAY });

  const phrased = acorns.bury('Phrase note', { type: 'phrase', phrase: '  Open   Sesame! ' });
  assert.deepEqual(phrased.condition, { type: 'phrase', phrase: 'open sesame!' });

  const loop = acorns.bury('Loop note', { type: 'loop', keyword: '  Pay  Taxes ' });
  assert.deepEqual(loop.condition, { type: 'loop', keyword: 'pay taxes' });

  const huge = acorns.bury('L'.repeat(1500), { type: 'phrase', phrase: 'big note' });
  acorns.phrase('big note');
  assert.equal(acorns.dig(huge.id).text.length, 1000);
});

test('list hides text for buried and opened acorns and shows a 120-char preview only when released', (t) => {
  const { acorns } = setup(t);
  const text = 'A'.repeat(200);
  const { id } = acorns.bury(text, { type: 'phrase', phrase: 'open sesame' });

  let [item] = acorns.list();
  assert.equal(item.id, id);
  assert.equal(item.buried, true);
  assert.equal(item.state, 'buried');
  assert.equal(item.preview, undefined);
  assert.equal('preview' in item, false);
  assert.equal('text' in item, false);
  assert.deepEqual(item.condition, { type: 'phrase', phrase: 'open sesame' });
  assert.equal(item.releasedAt, null);
  assert.equal(item.openedAt, null);

  const released = acorns.phrase('Open sesame!');
  assert.equal(released.text, text);

  [item] = acorns.list();
  assert.equal(item.buried, false);
  assert.equal(item.state, 'released');
  assert.equal(item.preview, 'A'.repeat(120));
  assert.equal('text' in item, false);
  assert.equal(typeof item.releasedAt, 'number');

  assert.deepEqual(acorns.dig(id), { text });
  [item] = acorns.list();
  assert.equal(item.state, 'opened');
  assert.equal(item.buried, false);
  assert.equal('preview' in item, false);
  assert.equal('text' in item, false);
  assert.equal(typeof item.openedAt, 'number');
  assert.equal(typeof item.releasedAt, 'number');
});

test('due releases date acorns once with full text and exposes preview in list', (t) => {
  const { acorns, now, setNow } = setup(t);
  const firstAt = now() + 5 * 60000;
  const secondAt = now() + 10 * 60000;
  const first = acorns.bury('First buried truth', { type: 'date', at: firstAt });
  const second = acorns.bury('Second buried truth', { type: 'days', days: 1 });
  const phrase = acorns.bury('Not on a timer', { type: 'phrase', phrase: 'later' });

  assert.deepEqual(acorns.due(new Date(now() + 4 * 60000)), []);

  const atFirst = acorns.due(new Date(firstAt));
  assert.equal(atFirst.length, 1);
  assert.equal(atFirst[0].id, first.id);
  assert.equal(atFirst[0].text, 'First buried truth');
  assert.equal(atFirst[0].state, 'released');
  assert.equal(atFirst[0].releasedAt, firstAt);

  assert.deepEqual(acorns.due(new Date(firstAt)), []);
  assert.deepEqual(acorns.due(new Date(firstAt + 1000)), []);

  const list = acorns.list();
  assert.equal(list.find((x) => x.id === first.id).preview, 'First buried truth');
  assert.equal(list.find((x) => x.id === second.id).buried, true);
  assert.equal(list.find((x) => x.id === phrase.id).buried, true);

  // due() with no argument uses the clock.
  setNow(second.condition.at);
  const atSecond = acorns.due();
  assert.equal(atSecond.length, 1);
  assert.equal(atSecond[0].id, second.id);
  assert.equal(atSecond[0].text, 'Second buried truth');
  assert.equal(atSecond[0].releasedAt, second.condition.at);
  assert.deepEqual(acorns.due(), []);
});

test('phrase releases a buried note on a case- and punctuation-insensitive whole phrase match', (t) => {
  const { acorns } = setup(t);
  const first = acorns.bury('First note', { type: 'phrase', phrase: 'open, sesame!' });
  const second = acorns.bury('Second note', { type: 'phrase', phrase: 'open sesame' });
  const third = acorns.bury('Sun note', { type: 'phrase', phrase: 'sunrise' });

  assert.equal(acorns.phrase(''), null);
  assert.equal(acorns.phrase('nothing related here'), null);
  assert.equal(acorns.phrase('the sunrises are nice'), null);
  assert.equal(acorns.phrase('I said opensesame'), null);

  // Stored phrase "open, sesame!" cleans to the same tokens as "OPEN—SESAME".
  const hit = acorns.phrase('Well, OPEN—sesame!!');
  assert.equal(hit.id, first.id);
  assert.equal(hit.text, 'First note');
  assert.equal(hit.state, 'released');
  assert.equal(typeof hit.releasedAt, 'number');

  // The next call releases the next matching buried acorn; already released ones are skipped.
  assert.equal(acorns.phrase('please open sesame now').id, second.id);
  assert.equal(acorns.phrase('open sesame'), null);

  assert.equal(acorns.phrase('at sunrise.').id, third.id);
  assert.equal(acorns.phrase('sunrises'), null);
});

test('phrase matching is careful about whole words and can release the next acorn on repeated calls', (t) => {
  const { acorns } = setup(t);
  const one = acorns.bury('One', { type: 'phrase', phrase: 'acorn' }).id;
  const two = acorns.bury('Two', { type: 'phrase', phrase: 'acorn' }).id;
  assert.equal(acorns.phrase('acorns everywhere'), null);
  assert.equal(acorns.phrase('an acorn falls').id, one);
  assert.equal(acorns.phrase('an acorn falls').id, two);
  assert.equal(acorns.phrase('an acorn falls'), null);
});

test('checkLoops releases loop acorns only when a matching loop is done', (t) => {
  const { acorns, db, now } = setup(t);
  db.loops = {
    items: [
      { text: 'Pay taxes', state: 'open' },
      { text: 'Call mom', state: 'done' },
      { text: 'Fix bike', state: 'dropped' }
    ]
  };
  const taxes = acorns.bury('Taxes paid note', { type: 'loop', keyword: 'Taxes' });
  const mom = acorns.bury('Mom called note', { type: 'loop', keyword: 'call MOM' });
  const bike = acorns.bury('Bike note', { type: 'loop', keyword: 'bike' });

  const first = acorns.checkLoops();
  assert.deepEqual(first.map((x) => x.id), [mom.id]);
  assert.equal(first[0].text, 'Mom called note');
  assert.equal(first[0].state, 'released');
  assert.equal(first[0].releasedAt, now());

  assert.deepEqual(acorns.checkLoops(), []);
  assert.equal(acorns.list().find((x) => x.id === taxes.id).buried, true);
  assert.equal(acorns.list().find((x) => x.id === bike.id).buried, true);

  db.loops.items[0].state = 'done';
  const next = acorns.checkLoops();
  assert.deepEqual(next.map((x) => x.id), [taxes.id]);
  assert.equal(next[0].text, 'Taxes paid note');
  assert.deepEqual(acorns.checkLoops(), []);
});

test('checkLoops tolerates missing loops data and mixed case', (t) => {
  const { acorns, db } = setup(t);
  const { id } = acorns.bury('No loops yet', { type: 'loop', keyword: 'invoice' });
  assert.deepEqual(acorns.checkLoops(), []);
  db.loops = { items: [{ text: 'Sent the INVOICE finally', state: 'done' }] };
  const released = acorns.checkLoops();
  assert.equal(released.length, 1);
  assert.equal(released[0].id, id);
  assert.equal(released[0].text, 'No loops yet');
});

test('dig returns text only from a released acorn and moves it to opened', (t) => {
  const { acorns } = setup(t);
  const { id } = acorns.bury('Dig me', { type: 'phrase', phrase: 'dig' });

  assert.throws(() => acorns.dig(id), /That acorn is still buried\./);
  assert.throws(() => acorns.dig('missing-id'), /not here/i);

  acorns.phrase('dig');
  assert.deepEqual(acorns.dig(id), { text: 'Dig me' });
  assert.equal(acorns.list()[0].state, 'opened');
  assert.throws(() => acorns.dig(id), /already opened/i);
});

test('remove deletes an acorn and drop is an alias', (t) => {
  const { acorns } = setup(t);
  const a = acorns.bury('A', { type: 'phrase', phrase: 'alpha' });
  const b = acorns.bury('B', { type: 'phrase', phrase: 'beta' });

  assert.equal(acorns.drop, acorns.remove);
  assert.equal(acorns.remove(a.id), true);
  assert.equal(acorns.remove(a.id), false);
  assert.deepEqual(acorns.list().map((x) => x.id), [b.id]);
  assert.equal(acorns.drop(b.id), true);
  assert.deepEqual(acorns.list(), []);
  assert.equal(acorns.drop('nope'), false);
});

test('cap is 100 items and prunes oldest released or opened acorns first', (t) => {
  const { acorns, advance } = setup(t);
  const ids = [];
  for (let i = 0; i < 100; i++) {
    ids.push(acorns.bury(`Note ${i}`, { type: 'phrase', phrase: `trigger ${i}` }).id);
  }
  assert.equal(acorns.list().length, 100);

  advance(1000);
  acorns.phrase('trigger 10');
  advance(1000);
  acorns.phrase('trigger 20');
  advance(1000);
  acorns.dig(ids[20]);
  advance(1000);
  acorns.phrase('trigger 30');
  advance(1000);

  const extra = acorns.bury('Extra one', { type: 'phrase', phrase: 'extra one' });
  assert.equal(acorns.list().length, 100);
  const remaining = new Set(acorns.list().map((x) => x.id));
  assert.equal(remaining.has(ids[10]), false, 'oldest released acorn was pruned');
  assert.equal(remaining.has(ids[20]), true, 'opened acorn still present while newer terminal items exist');
  assert.equal(remaining.has(ids[30]), true);
  assert.equal(remaining.has(ids[0]), true, 'oldest buried acorn is kept over terminal acorns');
  assert.equal(remaining.has(extra.id), true);

  const extra2 = acorns.bury('Extra two', { type: 'phrase', phrase: 'extra two' });
  assert.equal(acorns.list().length, 100);
  const remaining2 = new Set(acorns.list().map((x) => x.id));
  assert.equal(remaining2.has(ids[10]), false);
  assert.equal(remaining2.has(ids[20]), false, 'opened acorn was the next oldest terminal item');
  assert.equal(remaining2.has(ids[30]), true);
  assert.equal(remaining2.has(extra.id), true);
  assert.equal(remaining2.has(extra2.id), true);
  assert.equal(remaining2.has(ids[0]), true);
});

test('cap never exceeds 100 even when every item is still buried', (t) => {
  const { acorns, advance } = setup(t);
  for (let i = 0; i < 100; i++) {
    advance(1);
    acorns.bury(`Buried ${i}`, { type: 'phrase', phrase: `word ${i}` });
  }
  advance(1);
  const newest = acorns.bury('Newest', { type: 'phrase', phrase: 'newest word' });
  const items = acorns.list();
  assert.equal(items.length, 100);
  assert.equal(items.some((x) => x.id === newest.id), true);
  assert.equal(items.some((x) => x.preview === 'Buried 0'), false);
  assert.equal(items.some((x) => x.condition.phrase === 'word 0'), false, 'oldest buried acorn dropped when no terminal items exist');
});

test('state and notes persist through the shared db object and save is called on mutations', (t) => {
  const db = {};
  let now = START;
  let saves = 0;
  const save = () => {
    saves++;
  };
  const clock = () => new Date(now);
  const first = createAcorns({ db, save, clock });

  const dated = first.bury('Persisted date note', { type: 'date', at: now + 60000 });
  const phrased = first.bury('Persisted phrase note', { type: 'phrase', phrase: 'remember oak' });
  assert.equal(saves, 2);
  assert.equal(db.acorns.items.length, 2);
  assert.equal(db.acorns.items[0].text, 'Persisted date note');
  assert.equal(db.acorns.items[0].state, 'buried');

  now += 60000;
  const due = first.due();
  assert.equal(due.length, 1);
  assert.equal(saves, 3);
  first.dig(dated.id);
  assert.equal(saves, 4);
  assert.equal(db.acorns.items[0].state, 'opened');
  assert.equal(db.acorns.items[0].openedAt, now);

  // A fresh instance over the same db sees everything; neither due nor checkLoops re-releases.
  const second = createAcorns({ db, save, clock });
  const list = second.list();
  assert.equal(list.length, 2);
  assert.equal(list.find((x) => x.id === dated.id).state, 'opened');
  assert.equal(list.find((x) => x.id === phrased.id).state, 'buried');
  assert.deepEqual(second.due(), []);
  assert.equal(second.phrase('remember oak').text, 'Persisted phrase note');
  assert.equal(saves, 5);
  assert.deepEqual(second.dig(phrased.id), { text: 'Persisted phrase note' });
  assert.equal(saves, 6);
  assert.equal(second.remove(dated.id), true);
  assert.equal(saves, 7);

  // Round-trip through JSON, as the app's db file would.
  const restored = JSON.parse(JSON.stringify(db));
  const third = createAcorns({ db: restored, save: () => {}, clock });
  assert.equal(third.list().length, 1);
  assert.equal(third.list()[0].state, 'opened');
  assert.throws(() => third.dig(phrased.id), /already opened/i);
});

test('describe gives human summaries for every condition', (t) => {
  const { acorns } = setup(t);
  const local = new Date(2026, 11, 27, 9, 0, 0);
  assert.equal(
    describe({ type: 'date', at: local.getTime() }),
    'until 27 Dec, 9:00'
  );
  assert.equal(
    describe({ type: 'date', at: new Date(2026, 0, 3, 14, 5, 0).getTime() }),
    'until 3 Jan, 14:05'
  );
  assert.equal(describe({ type: 'phrase', phrase: 'open sesame' }), 'when you say “open sesame”');
  assert.equal(describe({ type: 'loop', keyword: 'taxes' }), 'when “taxes” loop closes');
  assert.equal(acorns.describe({ type: 'date', at: local.getTime() }), 'until 27 Dec, 9:00');

  const buried = acorns.bury('Days note', { type: 'days', days: 3 });
  assert.match(acorns.describe(buried.condition), /^until \d{1,2} [A-Z][a-z]{2}, \d{1,2}:\d{2}$/);
});

test('default clock and missing save work without options', (t) => {
  const db = {};
  const acorns = createAcorns({ db });
  const at = Date.now() + 60000;
  const { id } = acorns.bury('No save callback', { type: 'date', at });
  const [item] = acorns.list();
  assert.equal(item.id, id);
  assert.equal(typeof item.createdAt, 'number');
  assert.deepEqual(acorns.due(new Date(at - 1000)), []);
  const released = acorns.due(new Date(at));
  assert.equal(released.length, 1);
  assert.equal(released[0].text, 'No save callback');

  assert.throws(() => createAcorns({}), /database/i);
  assert.throws(() => acorns.due('bad date'), /Invalid date/);
});

test('acorn voice burying supports for-when-I-say phrases and loop keywords through hub', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-acorn-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);

  const phraseBury = await hub.handle('owner', 'ask', {
    text: 'bury the launch code for when I say open sesame'
  });
  assert.match(phraseBury.reply, /Buried\. Say “open sesame”/);
  const opened = await hub.handle('owner', 'ask', { text: 'open sesame' });
  assert.match(opened.reply, /An acorn opened: “the launch code”/);

  await hub.handle('owner', 'loops', { action: 'add', text: 'deploy the release' });
  let state = await hub.handle('owner', 'state', {});
  const loop = state.loops.items.find((l) => l.text.includes('deploy'));
  assert.ok(loop);
  const loopBury = await hub.handle('owner', 'ask', {
    text: 'bury the secret note for when the loop deploy closes'
  });
  assert.match(loopBury.reply, /Buried\. It opens when the “deploy” loop closes/);
  let acornsState = (await hub.handle('owner', 'state', {})).acorns;
  assert.equal(acornsState.some((a) => a.state === 'released'), false);
  await hub.handle('owner', 'loops', { action: 'close', id: loop.id, version: loop.version });
  acornsState = (await hub.handle('owner', 'state', {})).acorns;
  const released = acornsState.find((a) => a.state === 'released' && String(a.preview || '').includes('secret note'));
  assert.ok(released, 'loop close releases matching acorn');
  const bad = await hub.handle('owner', 'ask', { text: 'bury x for when I say a' });
  assert.match(bad.reply, /Phrase must be/i);
});

test('voice dig ready acorns opens all released acorns and stays owner-only', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHub } = await import('../src/hub.js');
  const dir = mkdtempSync(join(tmpdir(), 'athena-acorn-dig-all-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  await hub.handle('owner', 'loops', { action: 'add', text: 'deploy release' });
  let state = await hub.handle('owner', 'state', {});
  const loop = state.loops.items[0];
  await hub.handle('owner', 'ask', { text: 'bury the deploy password hint for when loop deploy closes' });
  await hub.handle('owner', 'ask', { text: 'bury the retro notes for when loop deploy closes' });
  await hub.handle('owner', 'loops', { action: 'close', id: loop.id, version: loop.version });
  const res = await hub.handle('owner', 'ask', { text: 'dig ready acorns' });
  assert.match(res.reply, /^Opened 2 acorns: /);
  assert.match(res.reply, /deploy password hint/);
  assert.match(res.reply, /retro notes/);
  const again = await hub.handle('owner', 'ask', { text: 'open ready acorns' });
  assert.match(again.reply, /No acorns are ready to dig yet/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'dig ready acorns' });
  assert.match(pr.reply, /only available on the host PC/);
});
