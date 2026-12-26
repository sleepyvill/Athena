import test from 'node:test';
import assert from 'node:assert/strict';
import { composeStandup } from '../src/standup.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('standup: composes done, open, timeline, notebook and calendar', () => {
  const line = composeStandup({
    doneTasks: [{ title: 'Pay rent' }, { title: 'Call dentist' }],
    openTasks: [{ title: 'Write tests', star: true }, { title: 'Stretch' }],
    loopsOpen: [{ text: 'email Sam about the invoice' }],
    timeline: [{ text: 'VS Code with a test failure' }, { text: 'VS Code with a test failure' }, { text: 'Browser on docs' }],
    dream: { text: 'A steady day; two things left the list.' },
    calendarNext: [{ title: 'Standup', start: Date.parse('2026-12-28T09:00:00Z') }]
  });
  assert.match(line, /Done today: Pay rent, Call dentist\./);
  assert.match(line, /Still open: 2; next is Write tests\./);
  assert.match(line, /Hanging: email Sam about the invoice\./);
  assert.match(line, /Recently on screen: VS Code with a test failure · Browser on docs\./);
  assert.match(line, /Notebook: A steady day/);
  assert.match(line, /Next up: Standup at/);
  assert.match(composeStandup({}), /clean slate/);
});

test('standup through hub: voice catch me up', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-standup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const when = new Date(2026, 11, 27, 15, 0);
  const hub = createHub(dir, '', { clock: () => when });
  await hub.handle('owner', 'agenda', { action: 'add', kind: 'task', title: 'Ship release', solo: false });
  const state = await hub.handle('owner', 'state', {});
  const openId = state.agenda.find((x) => x.title === 'Ship release');
  await hub.handle('owner', 'agenda', { action: 'done', id: openId.id, version: openId.version, solo: false });
  await hub.handle('owner', 'agenda', { action: 'add', kind: 'task', title: 'Write changelog', solo: false });
  await hub.handle('owner', 'loops', { action: 'add', text: 'email Sam about the invoice' });
  const reply = await hub.handle('owner', 'ask', { text: 'catch me up' });
  assert.match(reply.reply, /Done today: Ship release/);
  assert.match(reply.reply, /Still open: 1; next is Write changelog/);
  assert.match(reply.reply, /Hanging: email Sam about the invoice/);
});

test('composeAway summarizes what happened since the user left', async () => {
  const { composeAway } = await import('../src/standup.js');
  const line = composeAway({
    doneTasks: [{ title: 'A' }, { title: 'B' }],
    loopsClosed: [{ text: 'email Sam' }],
    hits: [{ keyword: 'deploy failed', at: 10 }],
    events: [{ title: 'Standup', start: Date.parse('2026-12-27T09:00:00Z') }],
    acorns: [{ text: 'x' }]
  });
  assert.match(line, /^While you were away: 2 tasks finished; 1 loop closed; watchword “deploy failed” fired; 1 acorn ready to dig; “Standup” was at/);
  assert.equal(composeAway({}), 'All quiet while you were away.');
});

test('away summary through hub uses activity since last interaction', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'athena-away-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let when = new Date(2026, 11, 27, 9, 0);
  const hub = createHub(dir, '', { clock: () => when });
  await hub.handle('owner', 'ask', { text: 'what time is it' });
  await hub.handle('owner', 'agenda', { action: 'add', kind: 'task', title: 'Pay invoice', solo: false });
  const s = await hub.handle('owner', 'state', {});
  const task = s.agenda.find((x) => x.title === 'Pay invoice');
  when = new Date(2026, 11, 27, 11, 0);
  await hub.handle('owner', 'agenda', { action: 'done', id: task.id, version: task.version, solo: false });
  const away = await hub.handle('owner', 'ask', { text: 'what happened while I was away' });
  assert.match(away.reply, /While you were away: 1 task finished/);
  assert.equal((await hub.handle('owner', 'state', {})).awaySince ?? 0, 0);
});
