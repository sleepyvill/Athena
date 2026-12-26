import test from 'node:test';
import assert from 'node:assert/strict';
import { composeFocusReceipt, focusFacts } from '../src/focus.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('focus receipt: facts window and deterministic composition', () => {
  const facts = focusFacts({
    startedAt: 1000,
    endedAt: 2000,
    agenda: [
      { kind: 'task', title: 'Write tests', done: 1500 },
      { kind: 'task', title: 'Old task', done: 500 },
      { kind: 'task', title: 'After', done: 2500 },
      { kind: 'task', title: 'Open task' }
    ],
    timeline: [
      { at: 1200, text: 'VS Code with failing test' },
      { at: 1300, text: 'VS Code with failing test' },
      { at: 1600, text: 'Browser on docs' },
      { at: 3000, text: 'Later' }
    ],
    hits: [{ at: 1400, keyword: 'deploy failed' }, { at: 3000, keyword: 'later' }]
  });
  assert.deepEqual(facts.tasksDone, ['Write tests']);
  assert.deepEqual(facts.screens, ['VS Code with failing test', 'VS Code with failing test', 'Browser on docs']);
  assert.deepEqual(facts.hits, ['deploy failed']);
  const text = composeFocusReceipt({ title: 'Deep work', minutes: 25, ...facts });
  assert.match(text, /^Focus · Deep work: 25 minutes\./);
  assert.match(text, /1 task done \(Write tests\)/);
  assert.match(text, /on screen: VS Code with failing test; Browser on docs\./);
  assert.match(text, /watchword: deploy failed\./);
  assert.equal(composeFocusReceipt({ title: 'Focus', minutes: 1 }), 'Focus · Focus: 1 minute. A clean, uninterrupted block.');
});

test('focus receipt through hub: completing focus stores receipt and voice reads it', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-focus-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let when = new Date(2026, 11, 27, 9, 0);
  const hub = createHub(dir, '', { clock: () => when });
  await hub.handle('owner', 'agenda', { action: 'add', kind: 'focus', title: 'Thesis', duration: 25 * 60000, solo: false });
  await hub.handle('owner', 'agenda', { action: 'add', kind: 'task', title: 'Outline chapter', solo: false });
  let state = await hub.handle('owner', 'state', {});
  const focus = state.agenda.find((x) => x.kind === 'focus');
  const task = state.agenda.find((x) => x.kind === 'task');
  when = new Date(2026, 11, 27, 9, 10);
  hub.capture().addTimeline({ text: 'VSCode showing outline notes', source: 'screen' });
  await hub.handle('owner', 'agenda', { action: 'done', id: task.id, version: task.version, solo: false });
  when = new Date(2026, 11, 27, 9, 25);
  await hub.handle('owner', 'agenda', { action: 'nextSession', id: focus.id, version: focus.version, solo: false });
  state = await hub.handle('owner', 'state', {});
  assert.ok(state.focusReceipt);
  assert.match(state.focusReceipt.text, /^Focus · Thesis: 25 minutes\./);
  assert.match(state.focusReceipt.text, /1 task done \(Outline chapter\)/);
  assert.match(state.focusReceipt.text, /outline notes/);
  const voice = await hub.handle('owner', 'ask', { text: 'how did my focus go?' });
  assert.equal(voice.reply, state.focusReceipt.text);
  const list = await hub.handle('owner', 'focus', { action: 'list' });
  assert.equal(list.receipts.length, 1);
});
