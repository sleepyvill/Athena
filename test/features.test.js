import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { createCapture, fetchLink, extractPage, isPrivateIp } from '../src/capture.js';
import { createLoops, extractCommitment } from '../src/loops.js';
import { createWeather, describeCode } from '../src/weather.js';
import { createCalendar } from '../src/calendar.js';
import { createReactions, poseFor } from '../src/reactions.js';
import { loadSkills, matchSkill, normalizePhrase } from '../src/skills.js';
import { composeReply, claimFilter, phraseMatches } from '../src/policy.js';
import { cleanDictation, insertText } from '../src/dictate.js';
import { probeDesktop } from '../src/desktop-capability.js';
import { parsePlan } from '../src/planner.js';
import { route } from '../src/commands.js';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-feat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Test//EN',
  'BEGIN:VEVENT',
  'UID:standup@test',
  'DTSTAMP:20261201T000000Z',
  'DTSTART:20261227T090000Z',
  'DTEND:20261227T093000Z',
  'RRULE:FREQ=DAILY;COUNT=3',
  'SUMMARY:Standup',
  'END:VEVENT',
  'END:VCALENDAR'
].join('\r\n');

const weatherPayload = {
  current: { temperature_2m: 11.4, apparent_temperature: 9.2, weather_code: 61, is_day: 1 },
  hourly: {
    time: ['2026-12-27T10:00', '2026-12-27T11:00', '2026-12-27T12:00', '2026-12-27T13:00'],
    precipitation_probability: [20, 70, 55, 10]
  },
  daily: { sunrise: ['2026-12-27T07:45'], sunset: ['2026-12-27T17:12'], uv_index_max: [3] }
};

test('capture inbox: FTS add/search/delete and space isolation', (t) => {
  const dir = temp(t);
  const store = createCapture(join(dir, 'athena.db'), { clock: () => new Date(1766800000000) });
  const a = store.add({ space: 'shared', kind: 'note', title: 'Invoice for Sam', body: 'Send the invoice about the telescope mount', tags: 'money,work' });
  const b = store.add({ space: 'other', kind: 'note', title: 'Private note', body: 'telescope secret' });
  assert.equal(store.count({ space: 'shared' }), 1);
  assert.equal(store.search('telescope', { space: 'shared' }).length, 1);
  assert.equal(store.search('telescope', { space: 'other' })[0].id, b.id);
  assert.equal(store.search('telescope', { space: 'shared', tag: 'money' }).length, 1);
  assert.equal(store.search('', { space: 'shared' }).length, 1);
  assert.match(store.search('invoice', { space: 'shared' })[0].snippet, /\[invoice\]/i);
  store.remove(a.id, { space: 'shared' });
  assert.equal(store.search('invoice', { space: 'shared' }).length, 0);
  assert.equal(store.list({ space: 'shared' }).length, 0);
  assert.equal(store.exportAll({ space: 'other' }).length, 1);
  store.close();
});

test('capture link fetch blocks local/private addresses and extracts pages', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.1.2.3'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('93.184.216.34'), false);
  await assert.rejects(() => fetchLink('http://127.0.0.1/admin'), /private/i);
  await assert.rejects(() => fetchLink('ftp://example.com/x'), /http/i);
  await assert.rejects(
    () => fetchLink('http://localhost.example/', { lookup: async () => [{ address: '192.168.1.5', family: 4 }] }),
    /private/i
  );
  const page = await fetchLink('https://example.com/article', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () =>
      new Response(
        '<html><head><title>  A &amp; B  </title></head><body><script>bad()</script><p>Hello notes world</p></body></html>',
        { status: 200, headers: { 'content-type': 'text/html' } }
      )
  });
  assert.equal(page.title, 'A & B');
  assert.match(page.text, /Hello notes world/);
  assert.ok(!page.text.includes('bad()'));
  const extracted = extractPage('<title>T</title><meta property="og:description" content="Desc"><p>Body</p>');
  assert.equal(extracted.description, 'Desc');
});

test('policy helpers: receipts compose, claim filter, phrase matching', () => {
  assert.equal(
    composeReply([
      { ok: true, label: 'turn on desk lamp' },
      { ok: true, label: 'set volume to 20%' }
    ]),
    'Done: turn on desk lamp, set volume to 20%.'
  );
  assert.equal(composeReply([{ ok: false, label: 'turn on desk lamp' }]), 'Not done: turn on desk lamp.');
  assert.match(claimFilter('Done. I opened Calculator.', []), /didn't carry that out/);
  assert.match(claimFilter('I turned on the desk lamp.', []), /nothing was changed/);
  assert.equal(claimFilter("I couldn't open the app.", []), "I couldn't open the app.");
  assert.equal(claimFilter('I opened Calculator.', [{ ok: true }]), 'I opened Calculator.');
  assert.equal(claimFilter('The sky is clear tonight.', []), 'The sky is clear tonight.');
  assert.equal(phraseMatches('yes, turn on the desk lamp', 'turn on desk lamp'), true);
  assert.equal(phraseMatches('yes', 'turn on desk lamp'), false);
  assert.equal(phraseMatches('turn on the lamp', 'turn on desk lamp'), false);
});

test('loops: commitment extraction precision and close detection', (t) => {
  const captures = [
    'I need to email Sam about the invoice',
    'I should call the dentist tomorrow',
    "I keep forgetting to renew the passport",
    "I told Maya I'd send the photos",
    "note to self: book the telescope service",
    'I still haven’t paid the water bill'
  ];
  for (const line of captures) assert.ok(extractCommitment(line), 'should capture: ' + line);
  const traps = [
    'I need to know what time it is',
    'I should be asleep',
    'I need to think about this',
    'What do I need to do?',
    'You need to email Sam',
    'He said I should call'
  ];
  for (const line of traps) assert.equal(extractCommitment(line), null, 'should skip: ' + line);
  const dir = temp(t);
  let time = new Date('2026-12-20T10:00:00Z').getTime();
  const db = {};
  const saved = [];
  const loops = createLoops(db, () => saved.push(1), () => new Date(time));
  const added = loops.observe('I need to email Sam about the invoice');
  assert.equal(added.text, 'email Sam about the invoice');
  loops.change(added.id, { action: 'keep' });
  assert.equal(loops.observe('I need to email Sam about the invoice'), null, 'dedupe');
  assert.deepEqual(loops.detectClose('I sent the invoice to Sam'), { id: added.id, text: 'email Sam about the invoice' });
  assert.equal(loops.detectClose('I finished my lunch'), null);
  assert.match(loops.briefLine(), /Still hanging: email Sam about the invoice \(1d\)/);
  assert.equal(loops.briefLine(), '', 'one nudge per day');
  time += 86400000;
  assert.match(loops.briefLine(), /Still hanging/);
  time += 86400000;
  assert.match(loops.briefLine(), /Drop it or do it\?/);
  assert.match(loops.answer('what is hanging').reply, /email Sam/);
  assert.match(loops.answer('close loop email sam invoice').reply, /Closed/);
  assert.equal(loops.view().items.length, 0);
  assert.ok(saved.length > 0);
});

test('weather: geocode, forecast, answer and brief line', async (t) => {
  const dir = temp(t);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('geocoding-api')) {
      return Response.json({ results: [{ name: 'Lagos', country_code: 'NG', latitude: 6.4541, longitude: 3.3947 }] });
    }
    return Response.json(weatherPayload);
  };
  const weather = createWeather({ dir, fetchImpl, clock: () => new Date(2026, 11, 27, 10, 30) });
  assert.match(await weather.answer('what is the weather'), /Set it in Settings/);
  const cfg = await weather.setPlace('Lagos');
  assert.equal(cfg.place, 'Lagos, NG');
  assert.equal(cfg.lat, 6.45);
  assert.equal((await weather.answer('what is the weather')).includes('11°C'), true);
  assert.match(await weather.answer('will it rain'), /likely/);
  assert.match(await weather.answer('sunset'), /5:12 PM/);
  assert.match(weather.briefLine(), /Rain likely next hour/);
  assert.equal(describeCode(61), 'light rain');
  assert.ok(calls.some((u) => u.startsWith('https://api.open-meteo.com')));
});

test('calendar: ICS feed parses recurring events into Today and brief', async (t) => {
  const dir = temp(t);
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => ICS
  });
  const calendar = createCalendar({ dir, fetchImpl, clock: () => new Date('2026-12-27T08:00:00Z') });
  const feed = await calendar.addFeed({ name: 'Work', url: 'webcal://example.com/cal.ics' });
  assert.equal(feed.name, 'Work');
  const events = calendar.upcoming(Date.parse('2026-12-27T00:00:00Z'), Date.parse('2026-12-30T00:00:00Z'));
  assert.ok(events.length >= 1);
  assert.equal(events[0].title, 'Standup');
  assert.match(calendar.briefLine(), /Coming up: Standup/);
  assert.match(await calendar.answer('what is on my schedule today'), /Standup/);
  await assert.rejects(() => calendar.addFeed({ name: 'Bad', url: 'file:///etc/passwd' }), /http/i);
  calendar.removeFeed(feed.id);
  assert.equal(calendar.todayAndTomorrow().length, 0);
});

test('reactions: deterministic poses with rate limits and opt-in', () => {
  assert.equal(poseFor('An error dialog on screen'), 'alert');
  assert.equal(poseFor('A bar chart of monthly sales'), 'tilt');
  assert.equal(poseFor('VS Code editor with code'), 'squint');
  assert.equal(poseFor('A bowl of soup'), null);
  let now = 100000;
  const profile = { pallasReactions: false };
  const r = createReactions({ profile: () => profile, clock: () => now });
  assert.equal(r.maybe('An error dialog'), null, 'opt-in required');
  profile.pallasReactions = true;
  assert.equal(r.maybe('An error dialog'), 'alert');
  now += 5000;
  assert.equal(r.maybe('A bar chart'), null, 'min gap');
  now += 16000;
  assert.equal(r.maybe('A bar chart'), 'tilt');
  now += 16000;
  assert.equal(r.maybe('A bar chart'), null, 'max 2 per minute');
  now += 60000;
  assert.equal(r.maybe('A bar chart'), 'tilt');
});

test('skills: validation rejects unsafe or conflicting manifests', async (t) => {
  const dir = temp(t);
  const devices = [];
  const ctx = { devices, routines: [], route, normalize: (s) => s.toLowerCase().trim() };
  const bad = await loadSkills(dir, ctx);
  assert.deepEqual(bad, []);
  mkdirSync(join(dir, 'bad'), { recursive: true });
  writeFileSync(join(dir, 'bad', 'skill.json'), JSON.stringify({ name: 'Bad', phrases: ['turn on desk lamp'], scopes: [], steps: [{ do: 'shell', cmd: 'rm -rf /' }] }));
  const skills = await loadSkills(dir, ctx);
  assert.equal(skills.length, 1);
  assert.equal(skills[0].valid, false);
  assert.ok(skills[0].errors.some((e) => /unsupported action/i.test(e)));
  mkdirSync(join(dir, 'shadow'), { recursive: true });
  writeFileSync(join(dir, 'shadow', 'skill.json'), JSON.stringify({ name: 'Shadow', phrases: ['set volume to 20'], scopes: ['audio'], steps: [{ do: 'command', text: 'set volume to 20' }] }));
  const more = await loadSkills(dir, ctx);
  const shadow = more.find((s) => s.slug === 'shadow');
  assert.equal(shadow.valid, false);
  assert.ok(shadow.errors.some((e) => /conflicts with a built-in/i.test(e)));
  assert.equal(matchSkill(more, 'set volume to 20'), null);
  assert.equal(normalizePhrase('  Hey Athena, Set   Volume! '), 'set volume');
});

test('skills through hub: approve ticket, run steps, record receipts', async (t) => {
  const dir = temp(t);
  const skillsDir = join(dir, 'skills', 'wind-down');
  mkdirSync(skillsDir, { recursive: true });
  writeFileSync(
    join(skillsDir, 'skill.json'),
    JSON.stringify({
      name: 'Wind down',
      phrases: ['wind down'],
      scopes: [],
      steps: [
        { do: 'note', text: 'Started winding down' },
        { do: 'agenda', kind: 'timer', title: 'Wind down', minutes: 5 }
      ]
    })
  );
  writeFileSync(join(skillsDir, 'SKILL.md'), 'This text must never be stored in athena.json.');
  const hub = createHub(dir);
  await hub.handle('owner', 'skillReload');
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.skills[0].slug, 'wind-down');
  assert.equal(state.skills[0].valid, true);
  await hub.handle('owner', 'skillMode', { slug: 'wind-down', mode: 'ask' });
  const asked = await hub.handle('owner', 'ask', { text: 'wind down' });
  assert.equal(asked.approval, true);
  assert.ok(asked.ticket);
  assert.equal((await hub.handle('owner', 'state', {})).agenda.length ?? 0, 0);
  await assert.rejects(
    () => hub.handle('owner', 'confirm', { ticket: asked.ticket, said: 'yes please' }),
    /didn't match/
  );
  assert.match(
    (await hub.handle('owner', 'confirm', { ticket: asked.ticket, said: 'yes wind down' })).reply,
    /Done:/
  );
  state = await hub.handle('owner', 'state', {});
  assert.equal(state.agenda.length, 1);
  assert.equal(state.agenda[0].title, 'Wind down');
  assert.ok(state.receipts.some((r) => r.source === 'skill:wind-down' && r.ok));
  assert.ok(!JSON.stringify(state).includes('must never be stored'));
});

test('planner + policy desk: atomic ticket, phrase gate, blocked scope, receipts', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir, '', {
    planner: async (text) => ({
      calls: /volume/.test(text)
        ? [
            { do: 'agenda.timer', minutes: 5, title: 'Tea' },
            { do: 'audio.set', level: 30 }
          ]
        : [{ do: 'agenda.timer', minutes: 5, title: 'Tea' }],
      say: 'Done, I set everything.'
    })
  });
  await hub.handle('owner', 'permission', { id: 'audio', mode: 'ask' });
  const asked = await hub.handle('owner', 'ask', { text: 'make a five minute tea timer and set volume to 30' });
  assert.equal(asked.approval, true);
  assert.equal(asked.phrase, 'start a 5 minute timer set volume to 30%');
  const stateBefore = await hub.handle('owner', 'state', {});
  assert.equal(stateBefore.agenda?.length ?? 0, 0, 'ticket must not execute anything');
  await assert.rejects(() => hub.handle('owner', 'confirm', { ticket: asked.ticket, said: 'yes' }), /didn't match/);
  // Mismatch must not consume the ticket: an explicit decline now cancels it.
  assert.match((await hub.handle('owner', 'confirm', { ticket: asked.ticket, allow: false })).reply, /Cancelled/);
  const stateAfterCancel = await hub.handle('owner', 'state', {});
  assert.equal(stateAfterCancel.agenda?.length ?? 0, 0);

  const direct = await hub.handle('owner', 'ask', { text: 'make a five minute tea timer' });
  assert.match(direct.reply, /^Done: start a 5 minute timer\./);
  assert.ok(!direct.reply.includes('everything'), 'model prose is never the reply');
  const after = await hub.handle('owner', 'state', {});
  assert.equal(after.agenda.length, 1);
  assert.ok(after.receipts.some((r) => r.source === 'plan' && r.ok));

  await hub.handle('owner', 'permission', { id: 'audio', mode: 'off' });
  const blocked = await hub.handle('owner', 'ask', { text: 'make a timer and set volume to 30' });
  assert.match(blocked.reply, /^Nothing was changed: Access is blocked/);
  assert.equal(blocked.ticket, undefined);
  assert.equal((await hub.handle('owner', 'state', {})).agenda.length, 1, 'blocked plan changes nothing');
});

test('planner parse rejects junk', () => {
  assert.deepEqual(parsePlan('no json here'), null);
  assert.deepEqual(parsePlan('{"calls":[{"do":"audio.set","level":10}]}'), { calls: [{ do: 'audio.set', level: 10 }] });
  assert.deepEqual(parsePlan('```json\n{"calls":[]}\n```'), { calls: [] });
  assert.deepEqual(parsePlan('{"calls":[{"do":"a"},{"do":"b"},{"do":"c"},{"do":"d"}]}'), null);
});

test('desktop capability probe reports injection and recording backends', () => {
  const fakeEnv = { PATH: '/tmp/nothing', XDG_CURRENT_DESKTOP: 'GNOME', XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' };
  const caps = probeDesktop(fakeEnv, 'linux');
  assert.equal(caps.injection, 'none');
  assert.equal(caps.canDictate, false);
  assert.equal(caps.recording, null);
  const hypr = probeDesktop({ ...fakeEnv, PATH: '/usr/bin', HYPRLAND_INSTANCE_SIGNATURE: 'x' }, 'linux');
  assert.equal(typeof hypr.tools['wl-copy'], 'boolean');
  assert.ok(['wtype', 'xdotool', 'hyprctl', 'clipboard', 'none'].includes(hypr.injection));
});

test('dictation: clean, sanitize, insert methods', async () => {
  assert.equal(cleanDictation('uh, so i think, um, we ship it'), 'So i think, we ship it');
  const calls = [];
  const run = async (program, args) => {
    calls.push([program, args]);
    return '';
  };
  const caps = { platform: 'linux', injection: 'wtype', clipboardWrite: 'wl-copy' };
  const res = await insertText('hello world', { caps, run });
  assert.deepEqual(res, { method: 'type', chars: 11 });
  assert.equal(calls[0][0], 'wtype');
  assert.equal(calls[0][1].at(-1), 'hello world');
  const copied = [];
  const c2 = { platform: 'linux', injection: 'clipboard', clipboardWrite: 'wl-copy', clipboardRead: 'wl-paste' };
  const res2 = await insertText('only copy', { caps: c2, run, writeClipboard: async (t) => copied.push(t) });
  assert.equal(res2.method, 'copied');
  assert.deepEqual(copied, ['only copy']);
  const hyprCalls = [];
  const wrote = [];
  const c3 = { platform: 'linux', injection: 'hyprctl', clipboardWrite: 'wl-copy', clipboardRead: 'wl-paste' };
  const res3 = await insertText('paste me', {
    caps: c3,
    run: async (p, a) => { hyprCalls.push([p, a]); return ''; },
    writeClipboard: async (t) => wrote.push(t),
    readClipboard: async () => 'old clipboard',
    sleep: async () => {}
  });
  assert.equal(res3.method, 'paste');
  assert.equal(hyprCalls[0][0], 'hyprctl');
  assert.deepEqual(wrote[0], 'paste me');
  await assert.rejects(() => insertText('x', { caps: { platform: 'linux', injection: 'none', injectionNote: 'No backend' }, run }), /No backend/);
});

test('hub: loops, inbox notes, weather and calendar lines in brief and state', async (t) => {
  const dir = temp(t);
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = String(url);
    if (u.includes('geocoding-api')) return Response.json({ results: [{ name: 'Lagos', country_code: 'NG', latitude: 6.45, longitude: 3.39 }] });
    if (u.includes('api.open-meteo.com')) return Response.json(weatherPayload);
    if (u.includes('example.com/cal.ics')) return new Response(ICS, { status: 200, headers: { 'content-type': 'text/calendar' } });
    if (u.includes('example.com/article')) return new Response('<html><title>Saved page</title><body><p>telescope finding notes</p></body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response('nope', { status: 404 });
  });
  const hub = createHub(dir, '', { clock: () => new Date('2026-12-27T08:00:00Z') });
  await hub.handle('owner', 'weather', { action: 'setPlace', place: 'Lagos' });
  await hub.handle('owner', 'calendar', { action: 'addFeed', name: 'Work', url: 'https://example.com/cal.ics' });
  await hub.handle('owner', 'loops', { action: 'add', text: 'email Sam about the invoice' });
  const saved = await hub.handle('owner', 'ask', { text: 'note that the telescope mount arrives Friday' });
  assert.match(saved.reply, /Saved to your inbox/);
  const found = await hub.handle('owner', 'ask', { text: 'search notes for telescope' });
  assert.match(found.reply, /telescope/i);
  const link = await hub.handle('owner', 'ask', { text: 'save https://example.com/article' });
  assert.match(link.reply, /Saved: Saved page/);
  const brief = await hub.handle('owner', 'agenda', { action: 'brief', solo: false });
  assert.match(brief.reply, /Coming up: Standup/);
  assert.match(brief.reply, /Weather: 11°C/);
  assert.match(brief.reply, /Still hanging: email Sam about the invoice/);
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.loops.items.length, 1);
  assert.ok(state.inbox >= 2);
  assert.ok(state.calendar.length >= 1);
  assert.equal(state.weather.temp, 11);
  assert.equal(state.dictation.canDictate, Boolean(state.dictation.recording && state.dictation.clipboard));
  const hanging = await hub.handle('owner', 'ask', { text: 'what is hanging' });
  assert.match(hanging.reply, /email Sam about the invoice/);
  assert.equal(typeof state.calendarFeeds[0].count, 'number');
});

test('clipboard ring: dedupe, secret skip, cap, search, clear', async () => {
  const db = {};
  const { createClipboard } = await import('../src/clipboard.js');
  const clips = ['first clip about telescope', 'first clip about telescope', 'password=hunter2', 'sk-' + 'a'.repeat(28), 'second note', 'x'.repeat(5000)];
  let i = 0;
  const c = createClipboard({
    db,
    save: () => {},
    clock: () => new Date(1766800000000),
    caps: { clipboardRead: 'wl-paste' },
    reader: async () => clips[Math.min(i++, clips.length - 1)]
  });
  for (let n = 0; n < clips.length + 1; n++) await c.tick();
  assert.equal(c.list().length, 2);
  assert.equal(c.list('telescope')[0].text, 'first clip about telescope');
  assert.equal(c.status().count, 2);
  c.clear();
  assert.equal(c.list().length, 0);
});

test('MCP server exposes safe tools over JSON-RPC and HTTP route', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir);
  const init = await hub.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
  assert.equal(init.result.serverInfo.name, 'athena');
  assert.equal(init.result.protocolVersion, '2025-03-26');
  const list = await hub.mcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.ok(list.result.tools.some((x) => x.name === 'athena_inbox_add'));
  assert.equal(await hub.mcp.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const add = await hub.mcp.handle({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'athena_inbox_add', arguments: { text: 'mcp telescope note' } }
  });
  assert.match(add.result.content[0].text, /Saved to inbox/);
  assert.ok(hub.capture().search('telescope', { space: 'shared' }).length >= 1);
  const task = await hub.mcp.handle({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'athena_today_add_task', arguments: { title: 'MCP task' } }
  });
  assert.match(task.result.content[0].text, /Task added/);
  const bad = await hub.mcp.handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'shell.exec' } });
  assert.equal(bad.error.code, -32602);
  const unknown = await hub.mcp.handle({ jsonrpc: '2.0', id: 6, method: 'nope' });
  assert.equal(unknown.error.code, -32601);

  const http = await import('node:http');
  const { handler } = await import('../src/server.js');
  const server = http.createServer(handler(hub));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/mcp';
  const unauth = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(unauth.status, 401);
  const ok = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + hub.mcpKey },
    body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' })
  });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.ok(body.result.tools.length >= 10);
});

test('screen timeline: opt-in captions, where-was-i and search', async (t) => {
  const dir = temp(t);
  const when = new Date(2026, 11, 27, 10, 0);
  const hub = createHub(dir, '', { clock: () => when });
  assert.equal(hub.timeline('Ignored until enabled', 'screen'), null);
  await hub.handle('owner', 'profile', {
    name: '', voice: 3, speed: 1, minutes: 60, games: '', breaks: true, gamesOnly: false,
    pallasReactions: false, clipboardHistory: false, screenTimeline: true
  });
  assert.equal(hub.timeline('VS Code showing a red error dialog', 'screen'), true);
  assert.equal(hub.timeline('VS Code showing a red error dialog', 'screen'), null, 'dedupe');
  hub.timeline('Browser with a chart of monthly sales', 'screen');
  const where = await hub.handle('owner', 'ask', { text: 'where was I?' });
  assert.match(where.reply, /Earlier: .*red error dialog.*Browser with a chart/);
  const seen = await hub.handle('owner', 'ask', { text: 'when did I see error' });
  assert.match(seen.reply, /red error dialog/);
  const recent = await hub.handle('owner', 'timeline', { action: 'recent', since: 0, limit: 5 });
  assert.equal(recent.items.length, 2);
  assert.equal((await hub.handle('owner', 'timeline', { action: 'clear' })).cleared, 2);
});

test('scheduled skills run once a day only when scopes are allowed', async (t) => {
  const dir = temp(t);
  const when = new Date(2026, 11, 27, 7, 30);
  mkdirSync(join(dir, 'skills', 'morning'), { recursive: true });
  writeFileSync(
    join(dir, 'skills', 'morning', 'skill.json'),
    JSON.stringify({
      name: 'Morning note',
      phrases: ['morning note'],
      scopes: [],
      schedule: '07:30',
      steps: [
        { do: 'note', text: 'Morning check' },
        { do: 'agenda', kind: 'task', title: 'Morning task' }
      ]
    })
  );
  mkdirSync(join(dir, 'skills', 'blocked'), { recursive: true });
  writeFileSync(
    join(dir, 'skills', 'blocked', 'skill.json'),
    JSON.stringify({
      name: 'Blocked',
      phrases: ['blocked note'],
      scopes: [],
      schedule: '07:30',
      steps: [{ do: 'note', text: 'should not run' }]
    })
  );
  const hub = createHub(dir, '', { clock: () => when });
  await hub.handle('owner', 'skillReload');
  await hub.handle('owner', 'skillMode', { slug: 'blocked', mode: 'ask' });
  assert.equal(await hub.checkSkillSchedules(), true);
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.agenda.length, 1);
  assert.equal(state.agenda[0].title, 'Morning task');
  assert.ok(state.receipts.some((r) => r.source === 'skill:morning' && r.ok));
  assert.equal(state.skills.find((s) => s.slug === 'morning').schedule, '07:30');
  assert.equal(await hub.checkSkillSchedules(), false, 'once per day');
  assert.equal((await hub.handle('owner', 'state', {})).agenda.length, 1);
});

test('feeds through hub: add, state, digest, voice and brief', async (t) => {
  const dir = temp(t);
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Test</title>
    <item><title>Telescope news</title><link>https://example.com/a</link><description>Mirror update</description><pubDate>Sat, 27 Dec 2026 08:00:00 GMT</pubDate><guid>a1</guid></item>
    <item><title>Second item</title><link>https://example.com/b</link><description>Other</description><pubDate>Fri, 26 Dec 2026 08:00:00 GMT</pubDate><guid>b1</guid></item>
  </channel></rss>`;
  t.mock.method(globalThis, 'fetch', async () => new Response(rss, { status: 200, headers: { 'content-type': 'application/rss+xml' } }));
  const hub = createHub(dir, '', { clock: () => new Date('2026-12-27T09:00:00') });
  const added = await hub.handle('owner', 'feeds', { action: 'add', url: 'https://example.com/feed.xml', name: 'Test' });
  assert.equal(added.feed.count, 2);
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.feedList.length, 1);
  assert.equal(state.feeds[0].title, 'Telescope news');
  const voice = await hub.handle('owner', 'ask', { text: "what's new?" });
  assert.match(voice.reply, /Telescope news/);
  const brief = await hub.handle('owner', 'agenda', { action: 'brief', solo: false });
  assert.match(brief.reply, /Telescope news/);
  const removed = await hub.handle('owner', 'feeds', { action: 'remove', id: state.feedList[0].id });
  assert.equal(removed.feedList.length, 0);
});

test('journal and dreams through hub: check-in, habits, weekly, notebook', async (t) => {
  const dir = temp(t);
  const when = new Date(2026, 11, 27, 22, 5);
  const hub = createHub(dir, '', { clock: () => when });
  await hub.handle('owner', 'journal', { action: 'mood', score: 4 });
  await hub.handle('owner', 'journal', { action: 'energy', score: 3 });
  await hub.handle('owner', 'journal', { action: 'note', text: 'Good focus today' });
  const habit = await hub.handle('owner', 'journal', { action: 'habitAdd', name: 'Stretch', question: 'Did you stretch?' });
  await hub.handle('owner', 'journal', { action: 'habitToggle', habitId: habit.habit.id, value: true });
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.journal.mood, 4);
  assert.equal(Boolean(state.journal.habits[0].done), true);
  const week = await hub.handle('owner', 'ask', { text: 'how was my week' });
  assert.match(week.reply, /Mood averaged 4/);
  assert.match(week.reply, /Stretch 1\/7/);
  const habits = await hub.handle('owner', 'ask', { text: 'how are my habits' });
  assert.match(habits.reply, /Stretch done/);
  const wrote = await hub.handle('owner', 'dreams', { action: 'write', force: true });
  assert.equal(typeof wrote.entry.text, 'string');
  state = await hub.handle('owner', 'state', {});
  assert.equal(state.dream.text, wrote.entry.text);
  const notice = await hub.handle('owner', 'ask', { text: 'what did you notice yesterday' });
  assert.equal(notice.reply, wrote.entry.text);
  await hub.handle('owner', 'journal', { action: 'erase', confirm: 'erase' });
  assert.equal((await hub.handle('owner', 'state', {})).journal.mood, null);
});

test('speakers through hub: enroll synthesized voice, list, remove, identify', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir);
  const pcm = new Int16Array(16000 * 2);
  for (let i = 0; i < pcm.length; i++)
    pcm[i] = Math.round(10000 * Math.sin((2 * Math.PI * 180 * i) / 16000) * (0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * i) / 16000)));
  const enrolled = hub.speakers.enroll('Vi', pcm);
  assert.equal(enrolled.name, 'Vi');
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.speakers.length, 1);
  assert.equal(state.speakers[0].name, 'Vi');
  const id = hub.speakers.identify(pcm);
  assert.equal(id.name, 'Vi');
  await hub.handle('owner', 'speakers', { action: 'remove', id: enrolled.id });
  state = await hub.handle('owner', 'state', {});
  assert.equal(state.speakers.length, 0);
});

test('push through hub: phone-origin subscription, list and remove', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir, 'https://phone.example');
  const code = (await hub.handle('owner', 'code', {})).code;
  const paired = hub.pair(code, 'Phone');
  const phone = hub.authenticate(paired.key, true);
  const p256dh = Buffer.alloc(65, 4).toString('base64url');
  const auth = Buffer.alloc(16, 7).toString('base64url');
  const sub = await hub.handle(phone, 'push', {
    action: 'subscribe',
    endpoint: 'https://push.example/abc',
    p256dh,
    auth,
    label: 'Phone'
  });
  assert.ok(sub.subscription.id);
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.pushes.length, 1);
  assert.equal(state.pushes[0].label, 'Phone');
  assert.ok(state.pushKey.length > 80);
  assert.equal(state.pushes[0].endpoint, undefined, 'endpoint is hidden');
  await hub.handle(phone, 'push', { action: 'unsubscribe', endpoint: 'https://push.example/abc' });
  assert.equal((await hub.handle('owner', 'state', {})).pushes.length, 0);
});

test('ambient capture through hub: timeline text, state, clear', async (t) => {
  const dir = temp(t);
  const when = new Date(2026, 11, 27, 11, 0);
  const hub = createHub(dir, '', { clock: () => when });
  let calls = 0;
  hub.configureAmbient({
    snapshot: async () => Buffer.from('fake-jpeg-' + calls++),
    describe: async () => 'VS Code with a deploy error dialog',
    ocr: async () => ''
  });
  await hub.handle('owner', 'profile', {
    name: '', voice: 3, speed: 1, minutes: 60, games: '', breaks: true, gamesOnly: false,
    pallasReactions: false, clipboardHistory: false, screenTimeline: false, ambientCapture: true
  });
  const tick = await hub.handle('owner', 'ambient', { action: 'tick' });
  assert.match(tick.entry.caption, /deploy error/);
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.ambient.running, true);
  assert.ok(state.ambient.count >= 1);
  const recent = await hub.handle('owner', 'timeline', { action: 'recent', since: 0, limit: 5 });
  assert.ok(recent.items.some((r) => /deploy error/.test(r.text)));
  const cleared = await hub.handle('owner', 'ambient', { action: 'clear' });
  assert.ok(cleared.cleared >= 1);
  await hub.handle('owner', 'profile', {
    name: '', voice: 3, speed: 1, minutes: 60, games: '', breaks: true, gamesOnly: false,
    pallasReactions: false, clipboardHistory: false, screenTimeline: false, ambientCapture: false
  });
});

test('MCP client through hub: add, list, validate, remove', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir);
  const added = await hub.handle('owner', 'mcpClient', {
    action: 'add',
    name: 'Local tools',
    url: 'http://127.0.0.1:3999/mcp',
    token: 'secret-token'
  });
  assert.equal(added.server.name, 'Local tools');
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.mcpServers.length, 1);
  assert.equal(state.mcpServers[0].token, undefined);
  assert.ok(!JSON.stringify(state).includes('secret-token'));
  await assert.rejects(
    () => hub.handle('owner', 'mcpClient', { action: 'add', name: 'Bad', url: 'http://example.com/mcp' }),
    /http/i
  );
  const removed = await hub.handle('owner', 'mcpClient', { action: 'remove', id: added.server.id });
  assert.equal(removed.mcpServers.length, 0);
});

test('watchtower governor gates proactive pushes and exposes state', async (t) => {
  const dir = temp(t);
  let when = new Date(2026, 11, 27, 23, 0);
  const hub = createHub(dir, '', { clock: () => when });
  const quiet = await hub.pushNotify({ title: 'D', body: 'Insight', tag: 'dream' });
  assert.equal(quiet.skipped, 'quiet');
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.proactive.quietNow, true);
  await hub.handle('owner', 'proactive', { action: 'configure', budget: { insight: 1 }, minGapMin: 0 });
  when = new Date(2026, 11, 28, 9, 0);
  const first = await hub.pushNotify({ title: 'D', body: 'Insight', tag: 'dream' });
  assert.equal(first.skipped, undefined, 'first insight allowed');
  when = new Date(2026, 11, 28, 9, 5);
  const second = await hub.pushNotify({ title: 'D', body: 'Insight', tag: 'dream' });
  assert.equal(second.skipped, 'budget');
  const outcome = await hub.handle('owner', 'proactive', { action: 'outcome', id: 'missing', outcome: 'ignored' });
  assert.equal(outcome, null);
});

test('teach Athena: compile a spoken routine into a Skill Card and run it', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir, '', {
    planner: async () => ({
      calls: [
        { do: 'agenda.timer', minutes: 5, title: 'Wind down' },
        { do: 'agenda.timer', minutes: 1, title: 'Tea' }
      ]
    })
  });
  const taught = await hub.handle('owner', 'ask', {
    text: "teach yourself a routine called wind down: when I say wind down, start a five minute timer and a tea timer"
  });
  assert.match(taught.reply, /Taught “wind down”/i);
  const state = await hub.handle('owner', 'state', {});
  const skill = state.skills.find((s) => s.slug === 'wind-down');
  assert.ok(skill && skill.valid);
  assert.equal(skill.phrases[0], 'wind down');
  const run = await hub.handle('owner', 'ask', { text: 'wind down' });
  assert.match(run.reply, /Done: start 5 minute timer Wind down/);
  assert.equal((await hub.handle('owner', 'state', {})).agenda.some((x) => x.title === 'Wind down'), true);
});

test('buried acorns through hub: hide, release by date/phrase, dig', async (t) => {
  const dir = temp(t);
  let when = new Date(2026, 11, 27, 10, 0);
  const hub = createHub(dir, '', { clock: () => when });
  const buried = await hub.handle('owner', 'acorns', { action: 'bury', text: 'The telescope key is in the blue drawer', days: 2 });
  assert.ok(buried.acorn.id);
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.acorns.length, 1);
  assert.equal(state.acorns[0].text, undefined, 'sealed acorn text is hidden');
  const early = await hub.handle('owner', 'ask', { text: 'what did i bury' });
  assert.match(early.reply, /Buried: 1 acorn/);
  when = new Date(2026, 11, 29, 10, 30);
  const due = await hub.handle('owner', 'ask', { text: 'what did i bury' });
  assert.match(due.reply, /Ready to dig: The telescope key/);
  const dug = await hub.handle('owner', 'acorns', { action: 'dig', id: buried.acorn.id });
  assert.match(dug.text, /blue drawer/);
  const phrase = await hub.handle('owner', 'ask', { text: 'bury remember the password hint until i say open sesame' });
  assert.match(phrase.reply, /Buried/);
  const opened = await hub.handle('owner', 'ask', { text: 'open sesame' });
  assert.match(opened.reply, /An acorn opened: “remember the password hint”/);
});

test('nightwatch sky through hub: state, voice and evening brief', async (t) => {
  const dir = temp(t);
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = String(url);
    if (u.includes('geocoding-api'))
      return Response.json({ results: [{ name: 'Lagos', country_code: 'NG', latitude: 6.45, longitude: 3.39 }] });
    if (u.includes('api.open-meteo.com')) return Response.json(weatherPayload);
    return new Response('no', { status: 404 });
  });
  const hub = createHub(dir, '', { clock: () => new Date(2026, 11, 27, 20, 0) });
  await hub.handle('owner', 'weather', { action: 'setPlace', place: 'Lagos' });
  const state = await hub.handle('owner', 'state', {});
  assert.match(state.sky, /lit; sunset|sunrise|New Moon|Crescent|Quarter|Gibbous|Full Moon/i);
  const voice = await hub.handle('owner', 'ask', { text: "what's in the sky tonight" });
  assert.equal(voice.reply, state.sky);
  const brief = await hub.handle('owner', 'agenda', { action: 'brief', solo: false });
  assert.match(brief.reply, /Tonight: /);
});

test('watchwords through hub: watch for phrase on screen captions and fire once', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir);
  const added = await hub.handle('owner', 'ask', { text: 'watch for deploy failed' });
  assert.match(added.reply, /Watching the screen for “deploy failed”/);
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.watchwords.length, 1);
  const hit = hub.timeline('Terminal shows deploy failed with exit code 1', 'screen');
  assert.equal(hit, null, 'timeline storage stays opt-in but scan runs');
  state = await hub.handle('owner', 'state', {});
  assert.equal(state.watchwords.length, 0, 'fired once');
  assert.equal(state.watchHits[0].keyword, 'deploy failed');
  assert.match(state.watchHits[0].text, /exit code 1/);
  const hits = await hub.handle('owner', 'ask', { text: 'watchword hits' });
  assert.match(hits.reply, /deploy failed/);
  const what = await hub.handle('owner', 'ask', { text: 'what are you watching for' });
  assert.match(what.reply, /No watchwords/);
});

test('repeat last action: do that again replays the last skill run', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir, '', {
    planner: async () => ({ calls: [{ do: 'agenda.timer', minutes: 3, title: 'Tea' }] })
  });
  const taught = await hub.handle('owner', 'ask', {
    text: 'teach yourself a routine called tea time: when I say tea time, start a three minute timer'
  });
  assert.match(taught.reply, /Taught/i);
  const first = await hub.handle('owner', 'ask', { text: 'tea time' });
  assert.match(first.reply, /Done:/);
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.lastAction.kind, 'skill');
  assert.equal(state.agenda.filter((a) => a.title === 'Timer' || a.title === 'Tea').length, 1);
  const again = await hub.handle('owner', 'ask', { text: 'do that again' });
  assert.match(again.reply, /Done:/);
  state = await hub.handle('owner', 'state', {});
  assert.equal(state.agenda.length, 2);
  assert.equal((await hub.handle('phone', 'ask', { text: 'do that again' }).catch(() => null)), null);
});

test('document import through hub adds searchable inbox notes', async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const docsDir = mkdtempSync(join(tmpdir(), 'athena-docs-import-'));
  t.after(() => rmSync(docsDir, { recursive: true, force: true }));
  mkdirSync(join(docsDir, 'vault'), { recursive: true });
  writeFileSync(join(docsDir, 'vault', 'launch.md'), '# Launch checklist\nShip the release and update the notes');
  const dir = temp(t);
  const hub = createHub(dir);
  const report = await hub.handle('owner', 'docs', { action: 'import', path: join(docsDir, 'vault') });
  assert.equal(report.imported, 1);
  const voice = await hub.handle('owner', 'ask', { text: 'search notes for launch checklist' });
  assert.match(voice.reply, /Launch checklist/);
  await assert.rejects(() => hub.handle('owner', 'docs', { action: 'import', path: join(docsDir, 'nope') }), /does not exist/);
});

test('MCP client voice commands: search, list tools, call, servers', async (t) => {
  const dir = temp(t);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'mock', version: '1' } } });
    if (body.method === 'notifications/initialized') return Response.json({ jsonrpc: '2.0', id: body.id, result: {} });
    if (body.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'telescope_lookup', description: 'Find telescope details', inputSchema: { type: 'object' } }] } });
    if (body.method === 'tools/call') return Response.json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'Mirror is clean' }] } });
    return Response.json({ jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'no' } });
  });
  const hub = createHub(dir);
  await hub.handle('owner', 'mcpClient', { action: 'add', name: 'Local', url: 'http://127.0.0.1:3999/mcp' });
  const search = await hub.handle('owner', 'ask', { text: 'search mcp tools for telescope' });
  assert.match(search.reply, /Local \/ telescope_lookup/);
  const tools = await hub.handle('owner', 'ask', { text: 'mcp tools for Local' });
  assert.match(tools.reply, /Local tools: telescope_lookup/);
  const call = await hub.handle('owner', 'ask', { text: 'mcp call Local telescope_lookup {"id":1}' });
  assert.equal(call.reply, 'Mirror is clean');
  const servers = await hub.handle('owner', 'ask', { text: 'mcp servers' });
  assert.match(servers.reply, /MCP servers: Local/);
  const bad = await hub.handle('owner', 'ask', { text: 'mcp call Local missing {}' });
  assert.equal(typeof bad.reply, 'string');
});

test('MCP server exposes journal, memory search, standup, acorns, letters and watchwords', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir);
  const list = await hub.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.ok(list.result.tools.length >= 20);
  const call = async (name, args = {}, id = 2) =>
    (await hub.mcp.handle({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })).result;
  const j = await call('athena_journal_add', { mood: 4, note: 'MCP checked in' });
  assert.match(j.content[0].text, /Journal updated: mood 4, note/);
  const today = await call('athena_journal_today');
  assert.match(today.content[0].text, /MCP checked in/);
  await call('athena_acorns_bury', { text: 'sealed via mcp', days: 3 });
  const buried = await call('athena_acorns_list');
  assert.match(buried.content[0].text, /"state": "buried"/);
  await call('athena_watchword_add', { keyword: 'deploy failed' });
  const words = await call('athena_watchword_list');
  assert.match(words.content[0].text, /deploy failed/);
  const standup = await call('athena_standup');
  assert.equal(typeof standup.content[0].text, 'string');
  const letter = await call('athena_letter_latest');
  assert.match(letter.content[0].text, /letter|No letter/i);
});

test('scheduled morning brief: set by voice, fires once at the minute, disable', async (t) => {
  const dir = temp(t);
  const when = new Date(2026, 11, 28, 7, 30);
  const hub = createHub(dir, '', { clock: () => when });
  await hub.handle('owner', 'agenda', { action: 'add', kind: 'task', title: 'Check brief', solo: false });
  const set = await hub.handle('owner', 'ask', { text: 'set morning brief to 7:30 am' });
  assert.match(set.reply, /Morning brief set for 07:30/);
  assert.equal((await hub.handle('owner', 'state', {})).profile.briefAt, '07:30');
  const fired = await hub.checkBrief();
  assert.equal(fired.fired, true);
  assert.match(fired.text, /Next on your list: Check brief/);
  assert.equal((await hub.checkBrief()).fired, false, 'once per day');
  const off = await hub.handle('owner', 'ask', { text: 'disable morning brief' });
  assert.match(off.reply, /turned off/);
  assert.equal((await hub.handle('owner', 'state', {})).profile.briefAt, '');
  await assert.rejects(
    () => hub.handle('owner', 'profile', { name: '', voice: 3, speed: 1, minutes: 60, games: '', breaks: true, gamesOnly: false, briefAt: '25:99' }),
    /Brief time/
  );
});

test('quiet mode (DND): voice, state, push gating, critical bypass, off', async (t) => {
  const dir = temp(t);
  let when = new Date(2026, 11, 27, 10, 0);
  const hub = createHub(dir, '', { clock: () => when });
  const on = await hub.handle('owner', 'ask', { text: 'quiet mode for 30 minutes' });
  assert.match(on.reply, /Quiet mode on for 30 minutes/);
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.dnd.active, true);
  const quiet = await hub.pushNotify({ title: 'T', body: 'Insight', tag: 'dream', category: 'insight', urgency: 1 });
  assert.equal(quiet.skipped, 'dnd');
  const reminder = await hub.pushNotify({ title: 'T', body: 'Due', tag: 'agenda', urgency: 2 });
  assert.equal(reminder.skipped, 'dnd');
  const critical = await hub.pushNotify({ title: 'T', body: 'Watchword', tag: 'alert', category: 'alert', urgency: 3 });
  assert.equal(critical.skipped, undefined, 'critical bypasses DND');
  const status = await hub.handle('owner', 'ask', { text: 'is quiet mode on?' });
  assert.match(status.reply, /Quiet mode is on for about 30 more minutes/);
  when = new Date(2026, 11, 27, 10, 31);
  const expired = await hub.handle('owner', 'state', {});
  assert.equal(expired.dnd.active, false, 'expires automatically');
  const off = await hub.handle('owner', 'ask', { text: 'turn off quiet mode' });
  assert.match(off.reply, /Quiet mode off/);
  const api = await hub.handle('owner', 'dnd', { action: 'on', minutes: 15 });
  assert.equal(api.active, true);
  assert.equal((await hub.handle('owner', 'dnd', { action: 'off' })).active, false);
  await assert.rejects(() => hub.handle('owner', 'dnd', { action: 'on', minutes: 9999 }), /1 minute to 24 hours/);
});

test('server hardening: MCP timing-safe auth and strict extension origins', async (t) => {
  const dir = temp(t);
  const hub = createHub(dir);
  const http = await import('node:http');
  const { handler } = await import('../src/server.js');
  const server = http.createServer(handler(hub));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const wrong = await fetch(base + '/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + '0'.repeat(64) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  });
  assert.equal(wrong.status, 401);
  const goodExt = await fetch(base + '/api/state', {
    method: 'POST',
    headers: {
      origin: 'chrome-extension://' + 'a'.repeat(32),
      'x-athena': '1',
      authorization: 'Bearer ' + hub.ownerKey,
      'content-type': 'application/json'
    },
    body: '{}'
  });
  assert.equal(goodExt.status, 200);
  const badExt = await fetch(base + '/api/state', {
    method: 'POST',
    headers: {
      origin: 'chrome-extension://short',
      'x-athena': '1',
      authorization: 'Bearer ' + hub.ownerKey,
      'content-type': 'application/json'
    },
    body: '{}'
  });
  assert.equal(badExt.status, 403);
});

test('planner can propose MCP client tools through the mcp permission scope', async (t) => {
  const dir = temp(t);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'mock', version: '1' } } });
    if (body.method === 'notifications/initialized') return Response.json({ jsonrpc: '2.0', id: body.id, result: {} });
    if (body.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'telescope_lookup', description: 'Find telescope details', inputSchema: { type: 'object' } }] } });
    if (body.method === 'tools/call') return Response.json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'Mirror is clean' }] } });
    return Response.json({ jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'no' } });
  });
  let seenCaps = [];
  const hub = createHub(dir, '', {
    planner: async (_text, { capabilities }) => {
      seenCaps = capabilities;
      return { calls: [{ do: 'mcp.call', server: 'Local', tool: 'telescope_lookup', arguments: { id: 1 } }] };
    }
  });
  await hub.handle('owner', 'mcpClient', { action: 'add', name: 'Local', url: 'http://127.0.0.1:3999/mcp' });
  const asked = await hub.handle('owner', 'ask', { text: 'add a telescope lookup' });
  assert.ok(seenCaps.some((c) => c.do === 'mcp.call' && /telescope_lookup/.test(c.fields)));
  assert.equal(asked.approval, true);
  const done = await hub.handle('owner', 'confirm', { ticket: asked.ticket, allow: true });
  assert.match(done.reply, /Done: MCP Local telescope_lookup: Mirror is clean\./);
  const state = await hub.handle('owner', 'state', {});
  assert.ok(state.receipts.some((r) => r.scope === 'mcp' && r.detail === 'Mirror is clean'));
  await hub.handle('owner', 'permission', { id: 'mcp', mode: 'off' });
  const blocked = await hub.handle('owner', 'ask', { text: 'add another telescope lookup' });
  assert.match(blocked.reply, /^Nothing was changed: Access is blocked/);
});

test('vault export through hub: set path, mirror inbox and journal, voice export', async (t) => {
  const { mkdtempSync, mkdirSync, existsSync, rmSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const vaultDir = mkdtempSync(join(tmpdir(), 'athena-vault-hub-'));
  t.after(() => rmSync(vaultDir, { recursive: true, force: true }));
  const dir = temp(t);
  const hub = createHub(dir, '', { clock: () => new Date(2026, 11, 27, 10, 0) });
  await hub.handle('owner', 'ask', { text: 'note that the vault export works' });
  await hub.handle('owner', 'journal', { action: 'mood', score: 5 });
  const saved = await hub.handle('owner', 'vault', { action: 'setPath', path: vaultDir });
  assert.equal(saved.path, vaultDir);
  const exported = await hub.handle('owner', 'ask', { text: 'export vault' });
  assert.match(exported.reply, /Exported \d+ Markdown files/);
  const base = join(vaultDir, 'Athena');
  assert.ok(existsSync(join(base, 'Journal', '2026-12-27.md')));
  assert.match(readFileSync(join(base, 'Journal', '2026-12-27.md'), 'utf8'), /mood: "5"/);
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.vault.path, vaultDir);
  await assert.rejects(() => hub.handle('owner', 'vault', { action: 'setPath', path: join(vaultDir, 'missing') }), /does not exist/);
});

test('timeline op search and range endpoints back the Inbox UI', async (t) => {
  const dir = temp(t);
  const when = new Date(2026, 11, 27, 10, 0);
  const hub = createHub(dir, '', { clock: () => when });
  hub.capture().addTimeline({ text: 'VS Code deploy failed dialog', source: 'screen' });
  const found = await hub.handle('owner', 'timeline', { action: 'search', q: 'DEPLOY failed', limit: 5 });
  assert.equal(found.items.length, 1);
  assert.match(found.items[0].text, /deploy failed/);
  const none = await hub.handle('owner', 'timeline', { action: 'search', q: 'zzznomatch', limit: 5 });
  assert.equal(none.items.length, 0);
  const recent = await hub.handle('owner', 'timeline', { action: 'recent', since: +when - 2 * 3600000, limit: 5 });
  assert.equal(recent.items.length, 1);
  await assert.rejects(() => hub.handle('owner', 'timeline', { action: 'bogus' }), /Unknown timeline action/);
});

test('read what I copied: cap, empty, secret refusal, error handling; save copied still works', async (t) => {
  const dir = temp(t);
  let clip = 'meeting moved to 4pm in room 2';
  const hub = createHub(dir, '', {
    clipboardReader: async () => {
      if (clip === '__throw__') throw new Error('no clipboard');
      return clip;
    }
  });
  const said = await hub.handle('owner', 'ask', { text: 'read what I copied' });
  assert.match(said.reply, /^Clipboard says: meeting moved to 4pm in room 2$/);
  const long = await hub.handle('owner', 'ask', { text: 'read the clipboard' });
  clip = 'clipboard line '.repeat(80);
  const capped = await hub.handle('owner', 'ask', { text: 'read the clipboard' });
  assert.ok(capped.reply.length <= 630);
  assert.ok(capped.reply.endsWith('…'));
  clip = 'password=hunter2';
  const secret = await hub.handle('owner', 'ask', { text: 'what does my clipboard say' });
  assert.match(secret.reply, /secret/);
  assert.ok(!secret.reply.includes('hunter2'));
  clip = '   ';
  assert.match((await hub.handle('owner', 'ask', { text: 'read clipboard' })).reply, /empty/);
  clip = '__throw__';
  assert.match((await hub.handle('owner', 'ask', { text: 'read clipboard' })).reply, /could not read/);
  clip = 'save this clipboard note';
  const saved = await hub.handle('owner', 'ask', { text: 'save what I copied' });
  assert.match(saved.reply, /Saved the clipboard/);
});

test('dictation spoken punctuation: terminal marks, commas, new lines, literal words kept', () => {
  assert.equal(cleanDictation('hello comma world period'), 'Hello, world.');
  assert.equal(cleanDictation('is it ready question mark'), 'Is it ready?');
  assert.equal(cleanDictation('line one new line line two exclamation mark'), 'Line one\nLine two!');
  assert.equal(cleanDictation('send it new paragraph second part full stop'), 'Send it\n\nSecond part.');
  assert.equal(cleanDictation('the period is long'), 'The period is long');
  assert.equal(cleanDictation('uh, so i think, um, we ship it'), 'So i think, we ship it');
});
