import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createCapture } from '../src/capture.js';
import { createJournal } from '../src/journal.js';
import { createVault, exportVault, resolveVaultPath, slug } from '../src/vault.js';
import { createHub } from '../src/hub.js';

test('vault export: writes memories, inbox, journal, notebook, letters and skill notes under Athena/', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-vault-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const vault = join(dir, 'Obsidian');
  mkdirSync(vault);
  const capture = createCapture(join(dir, 'athena.db'));
  capture.add({ space: 'shared', kind: 'note', title: '../Telescope setup', body: 'Collimate the mirror.', tags: 'astro,gear' });
  const journal = createJournal(join(dir, 'athena.db'), { clock: () => new Date(2026, 11, 27, 10, 0) });
  journal.setMood(4);
  journal.setNote('Good focus');
  const habit = journal.addHabit({ name: 'Stretch' });
  journal.setHabit(habit.id, { value: true });
  journal.saveReview('2026-12-21', 'A steady week.');
  const db = {
    memories: [{ text: 'I like astronomy' }],
    dreams: { entries: [{ date: '2026-12-27', writtenAt: Date.now(), text: 'A steady day.' }] },
    letters: { entries: [{ week: '2026-12-21', writtenAt: Date.now(), text: 'Week letter text.' }] },
    skillNotes: { 'wind-down': [{ text: 'Routine started', at: Date.now() }] }
  };
  const result = exportVault({ vaultPath: vault, db, capture, journal, clock: () => new Date(2026, 11, 27, 11, 0) });
  const base = join(vault, 'Athena');
  assert.equal(result.dir, base);
  assert.ok(result.count >= 7);
  assert.ok(result.files.some((f) => f.startsWith('Inbox/2026-12-27-telescope-setup-')));
  const inboxFile = result.files.find((f) => f.startsWith('Inbox/'));
  const inbox = readFileSync(join(base, inboxFile), 'utf8');
  assert.match(inbox, /tags: \["athena", "inbox", "astro", "gear"\]/);
  assert.match(inbox, /Collimate the mirror\./);
  const memories = readFileSync(join(base, 'Memories', 'memories.md'), 'utf8');
  assert.match(memories, /- I like astronomy/);
  const journalFile = readFileSync(join(base, 'Journal', '2026-12-27.md'), 'utf8');
  assert.match(journalFile, /mood: "4"/);
  assert.match(journalFile, /Good focus/);
  assert.match(journalFile, /- \[x\] Stretch/);
  assert.match(readFileSync(join(base, 'Journal', 'reviews', '2026-12-21.md'), 'utf8'), /A steady week\./);
  assert.match(readFileSync(join(base, 'Notebook', '2026-12-27.md'), 'utf8'), /A steady day\./);
  assert.match(readFileSync(join(base, 'Letters', '2026-12-21.md'), 'utf8'), /Week letter text\./);
  assert.match(readFileSync(join(base, 'Skills', 'wind-down.md'), 'utf8'), /Routine started/);
  // idempotent rewrite, no temp leftovers
  const again = exportVault({ vaultPath: vault, db, capture, journal, clock: () => new Date(2026, 11, 27, 11, 5) });
  assert.equal(again.count, result.count);
  const stray = readdirSync(join(base, 'Inbox')).filter((f) => f.endsWith('.tmp'));
  assert.equal(stray.length, 0);
  capture.close();
  journal.close();
});

test('vault path safety and config persistence', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-vault2-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const vault = join(dir, 'vault');
  mkdirSync(vault);
  assert.throws(() => resolveVaultPath(''), /Enter a vault folder path/);
  assert.throws(() => resolveVaultPath(join(dir, 'missing')), /does not exist/);
  writeFileSync(join(dir, 'file.txt'), 'x');
  assert.throws(() => resolveVaultPath(join(dir, 'file.txt')), /not a folder/);
  const store = createVault({ dir, db: {}, capture: () => undefined, journal: undefined });
  assert.equal(store.getPath(), '');
  assert.throws(() => store.exportNow(), /Set a vault folder path/);
  assert.equal(store.setPath(vault), vault);
  assert.equal(createVault({ dir, db: {}, capture: () => undefined }).getPath(), vault);
  assert.equal(slug('../../etc/passwd'), 'etc-passwd');
  const result = store.exportNow();
  assert.equal(result.count, 0);
});

test('vault auto-mirror: opt-in, once per local day, missing folder safe', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-vault3-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const vaultDir = join(dir, 'vault');
  mkdirSync(vaultDir);
  const store = createVault({ dir, db: { memories: [{ text: 'auto mirror memory' }] }, capture: () => undefined });
  assert.throws(() => store.setAuto(true), /Set a vault folder path/);
  assert.equal(store.autoMirror(new Date(2026, 11, 27, 8, 0)).ran, false, 'off by default');
  store.setPath(vaultDir);
  assert.equal(store.setAuto(true), true);
  assert.equal(store.isAuto(), true);
  const day1 = store.autoMirror(new Date(2026, 11, 27, 8, 0));
  assert.equal(day1.ran, true);
  assert.ok(day1.count >= 1);
  assert.equal(store.autoMirror(new Date(2026, 11, 27, 20, 0)).ran, false, 'once per day');
  const day2 = store.autoMirror(new Date(2026, 11, 28, 0, 5));
  assert.equal(day2.ran, true);
  assert.equal(store.autoMirror(new Date(2026, 11, 28, 9, 0)).ran, false);
  assert.equal(createVault({ dir, db: {} }).isAuto(), true, 'persisted');
  store.setAuto(false);
  assert.equal(store.autoMirror(new Date(2026, 11, 29, 9, 0)).ran, false);
});

test('vault status records last export time/count and persists; voice reports it owner-only', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-vault-status-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const vaultDir = join(dir, 'vault');
  mkdirSync(vaultDir);
  const fixed = new Date('2026-12-27T08:00:00.000Z');
  const store = createVault({
    dir,
    db: { memories: [{ text: 'status memory' }] },
    capture: () => undefined,
    clock: () => fixed
  });
  assert.deepEqual(store.status(), { configured: false, auto: false, lastExport: '', lastCount: 0 });
  store.setPath(vaultDir);
  assert.deepEqual(store.status(), { configured: true, auto: false, lastExport: '', lastCount: 0 });
  const res = store.exportNow();
  assert.ok(res.count >= 1);
  assert.equal(store.status().lastExport, fixed.toISOString());
  assert.equal(store.status().lastCount, res.count);
  const reloaded = createVault({ dir, db: {} }).status();
  assert.equal(reloaded.lastExport, fixed.toISOString());
  assert.equal(reloaded.lastCount, res.count);
  store.setAuto(true);
  const nextDay = new Date('2026-12-28T09:00:00.000Z');
  const auto = store.autoMirror(nextDay);
  assert.equal(auto.ran, true);
  assert.equal(store.status().lastExport, nextDay.toISOString());
  assert.equal(store.status().lastCount, auto.count);

  const hdir = mkdtempSync(join(tmpdir(), 'athena-vault-hub-'));
  t.after(() => rmSync(hdir, { recursive: true, force: true }));
  const hvault = join(hdir, 'vault');
  mkdirSync(hvault);
  const hub = createHub(hdir, 'https://phone.example');
  let r = await hub.handle('owner', 'ask', { text: 'vault status' });
  assert.match(r.reply, /No vault folder is saved/);
  await hub.handle('owner', 'vault', { action: 'setPath', path: hvault });
  r = await hub.handle('owner', 'ask', { text: 'vault status' });
  assert.match(r.reply, /no export has run yet/);
  await hub.handle('owner', 'capture', { action: 'add', kind: 'note', text: 'vault status note' });
  const exported = await hub.handle('owner', 'vault', { action: 'export' });
  assert.ok(exported.count >= 1);
  r = await hub.handle('owner', 'ask', { text: 'vault status' });
  assert.match(r.reply, new RegExp('Vault last exported ' + exported.count + ' Markdown files? at .*daily auto-export is off'));
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.vault.lastCount, exported.count);
  assert.equal(typeof state.vault.lastExport, 'string');
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const phoneReply = await hub.handle(phone, 'ask', { text: 'vault status' });
  assert.match(phoneReply.reply, /only available on the host PC/);
});
