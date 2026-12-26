import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { setTimeout as sleep } from 'node:timers/promises';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-day-'));
  let time = +new Date(2026, 0, 9, 10, 0);
  const load = () => createHub(dir, 'https://phone.example', { clock: () => new Date(time) });
  let hub = load();
  t.after(() => {
    hub.agenda.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const send = (op, body = {}, id = 'owner') => hub.handle(id, op, body);
  const ask = (text, id) => send('ask', { text }, id);
  const action = (action, data = {}, id, solo = false) => send('agenda', { ...data, action, solo }, id);
  const agenda = async (id) => structuredClone((await send('state', {}, id)).agenda);
  return {
    hub,
    send,
    ask,
    action,
    agenda,
    reload: () => {
      hub = load();
    },
    now: () => time,
    advance: (ms) => (time += ms)
  };
}
test('voice and text tasks run locally, preserve title casing and stay outside chat', async (t) => {
  const { ask, action, agenda, send } = fixture(t);
  await send('model', { provider: 'openai', model: 'sample', key: 'fixture' });
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('No network expected');
  });
  await ask('Hey Athena, could you add Finish CSS to my task list?');
  await ask('add a task to Read chapter 2');
  let [first, last] = await agenda();
  assert.equal(first.title, 'Finish CSS');
  assert.equal(last.title, 'Read chapter 2');
  await action('star', last);
  assert.match((await ask("What's on my schedule today?")).reply, /priority is Read chapter 2/);
  await ask('mark finish css as done');
  assert.ok((await agenda()).find((x) => x.id === first.id).done);
  assert.match((await action('brief')).reply, /finished 1 task/);
  assert.equal((await send('state')).history.length, 0);
});
test('relative reminders, compound timers, pause, resume and restart use PC time', async (t) => {
  const { ask, action, agenda, advance, reload, now } = fixture(t);
  await ask('Remind me in twenty-five minutes to call Sam.');
  await ask('remind me to stretch in an hour and ten minutes');
  await ask('set a timer for 1 minute and 30 seconds called Tea');
  const [a, b, tea] = await agenda();
  assert.deepEqual([a.due - now(), b.due - now(), tea.due - now()], [1500000, 4200000, 90000]);
  advance(30000);
  await ask('Pause the tea timer');
  advance(300000);
  reload();
  assert.equal((await agenda())[2].remaining, 60000);
  await ask('Resume the timer');
  assert.equal((await agenda())[2].due - now(), 60000);
  await assert.rejects(action('done', tea), /changed/);
  await ask('cancel the tea timer');
  assert.equal((await agenda()).length, 2);
});
test('snoozing a repeated reminder keeps the original hour and skips weekends', async (t) => {
  const { ask, agenda, advance, action, now } = fixture(t);
  await ask('Remind me every weekday at 11 AM to practice piano');
  let [event] = await agenda();
  assert.equal(event.due - now(), 3600000);
  advance(3600000);
  await action('snooze', { ...event, minutes: 10 });
  [event] = await agenda();
  advance(600000);
  await action('done', event);
  [event] = await agenda();
  assert.equal(event.due, +new Date(2026, 0, 12, 11));
  await ask('remind me to water the plants tomorrow at 6:15 p.m.');
  assert.equal((await agenda())[1].due, +new Date(2026, 0, 10, 18, 15));
});
test('multiple clients share changes and independent lists cannot be addressed by another client', async (t) => {
  const { hub, send, ask, action, agenda } = fixture(t);
  const phone = hub.authenticate(hub.pair((await send('code')).code, 'Test phone').key, true);
  await ask('Add homework to my list');
  const [first] = await agenda(phone);
  await action('done', first, phone);
  assert((await agenda())[0].done);
  await send('space', { solo: true }, phone);
  await ask('start focus on Biology for 15 minutes', phone);
  const [privateItem] = await agenda(phone);
  assert.equal(privateItem.title, 'Biology');
  assert.equal(privateItem.duration, 900000);
  assert(!(await agenda()).some((x) => x.id === privateItem.id));
  await assert.rejects(action('remove', privateItem), /changed/);
  await assert.rejects(action('remove', privateItem, phone), /chat changed/);
  await assert.rejects(ask('start focus', phone), /current focus/);
  await send('revoke', { id: phone });
  await assert.rejects(agenda(phone), /Pair/);
});
test('invalid requests do not schedule anything and duplicate names need a choice', async (t) => {
  const { ask, action, agenda } = fixture(t);
  await assert.rejects(ask('Set a timer for zero seconds'));
  await assert.rejects(ask('set a 25 hour timer'));
  await assert.rejects(action('add', { kind: 'reminder', title: 'x', date: 'invalid' }));
  await assert.rejects(action('add', { kind: 'task', title: ' '.repeat(100) }));
  await assert.rejects(action('add', { kind: 'shell', title: 'test' }));
  assert.match((await ask('remind me to submit the draft at 8')).reply, /time/);
  assert.equal((await agenda()).length, 0);
  await ask('start a five-minute timer');
  await ask('set a timer for 30 seconds');
  assert.match((await ask('stop the timer')).reply, /Which/);
  assert.equal((await agenda()).length, 2);
});
test('desktop alerts batch deadlines and survive a restart without a second alert', async (t) => {
  const { hub, ask, advance, reload, agenda } = fixture(t);
  await ask('set a timer for 5 seconds');
  await ask('remind me in five seconds to stretch');
  advance(6000);
  let calls = 0;
  hub.agenda.start(() => calls++);
  await sleep(40);
  hub.agenda.stop();
  assert.equal(calls, 1);
  reload();
  for (const item of await agenda()) assert.equal(item.notified, item.due);
});
test('reminders accept a follow-up time or named weekday and never guess the day', async (t) => {
  const { ask, agenda, send, now } = fixture(t);
  const { reminderDraft } = await ask('Remind me to bring my charger');
  assert.equal(reminderDraft, 'bring my charger');
  assert.equal((await agenda()).length, 0);
  await send('ask', { text: 'In ten minutes.', reminderDraft, solo: false });
  await ask('Remind me to practice every Monday at eight AM');
  await ask('Remind me on Friday at 8 AM to review');
  const [soon, weekly, friday] = await agenda();
  assert.equal(soon.due, now() + 600000);
  assert.equal(weekly.due, +new Date(2026, 0, 12, 8));
  assert.equal(weekly.repeat, 'weekly');
  assert.equal(weekly.title, 'practice');
  assert.equal(friday.due, +new Date(2026, 0, 16, 8));
  assert.doesNotMatch((await ask('list reminders for today')).reply, /practice|review/);
  await send('space', { solo: true });
  await assert.rejects(
    send('ask', { text: 'In ten minutes.', reminderDraft, solo: false }),
    /chat changed/
  );
});
test('alerts can be snoozed or dismissed by voice and only tasks are archived', async (t) => {
  const { ask, agenda, advance, action } = fixture(t);
  await ask('Set a timer for 10 seconds');
  await ask('Remind me to stretch in 10 seconds');
  advance(11000);
  assert.match((await ask('Snooze')).reply, /Several/);
  await ask('Snooze the timer for five minutes');
  await ask('Dismiss the reminder');
  assert.equal((await agenda()).length, 1);
  advance(300000);
  await ask('Dismiss it');
  assert.equal((await agenda()).length, 0);
  await assert.rejects(action('add', { kind: 'reminder', title: 'bad date', date: '2026-02-31T08:00' }));
  assert.match((await ask('set a timer for -3 minutes')).reply, /Try/);
  assert.equal((await agenda()).length, 0);
});
test('a completed focus can hand off to a break and restart with the same topic across devices', async (t) => {
  const { ask, action, agenda, advance, reload } = fixture(t);
  await ask('Start focus on math for 15 minutes');
  await ask('Add five minutes to my focus');
  assert.match((await ask('How long is left?')).reply, /20 minutes/);
  const [session] = await agenda();
  await assert.rejects(action('nextSession', session), /Finish/);
  advance(1200000);
  await ask('Take a break');
  await assert.rejects(action('nextSession', session), /changed/);
  assert.equal((await agenda())[0].kind, 'break');
  advance(300000);
  reload();
  await ask('Back to focus');
  const items = await agenda();
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'math');
  assert.equal(items[0].duration, 1200000);
  assert.equal(items[0].kind, 'focus');
});

test('flexible snooze: any minutes, hours and until tomorrow time', async (t) => {
  const { ask, agenda, advance, action, now } = fixture(t);
  await ask('Set a timer for 10 seconds called Tea');
  advance(11000);
  const before = now();
  let res = await ask('Snooze for 20 minutes');
  assert.match(res.reply, /Tea snoozed for 20 minutes/);
  let items = await agenda();
  assert.equal(items[0].due, before + 20 * 60000);
  advance(21 * 60000);
  res = await ask('snooze until tomorrow 9 am');
  assert.match(res.reply, /snoozed for/);
  items = await agenda();
  const due = new Date(items[0].due);
  assert.equal(due.getHours(), 9);
  advance(1000);
  const bad = await ask('snooze for 0 minutes');
  assert.match(bad.reply, /Nothing matching|Try|between/);
  await assert.rejects(action('snooze', { ...items[0], minutes: 0 }), /Invalid request/);
  await assert.rejects(action('snooze', { ...items[0], minutes: 3000 }), /Invalid request/);
});
