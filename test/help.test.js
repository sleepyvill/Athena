import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHelp } from '../src/help.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('help: dynamic examples from live devices, routines, skills and features', () => {
  const help = buildHelp({
    devices: [{ name: 'Desk lamp' }, { name: 'Kettle' }],
    routines: [{ name: 'open my editor' }],
    skills: [{ valid: true, phrases: ['wind down'] }],
    hasWeather: true,
    hasCalendar: true,
    hasLoops: true
  });
  assert.match(help.reply, /turn on Desk lamp/);
  assert.match(help.reply, /run open my editor/);
  assert.match(help.reply, /wind down/);
  assert.match(help.reply, /will it rain/);
  assert.match(help.reply, /what’s on my schedule today/);
  assert.match(help.reply, /catch me up/);
  assert.ok(help.reply.length <= 900);
  const bare = buildHelp({});
  assert.match(bare.reply, /open calculator/);
  assert.ok(!bare.reply.includes('turn on'));
  assert.ok(help.examples.length <= 7);
});

test('help through hub reflects installed routines, skills and devices', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-help-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'routines.json'), JSON.stringify([{ name: 'open notes', program: '/usr/bin/true', args: [] }]));
  mkdirSync(join(dir, 'skills', 'wind-down'), { recursive: true });
  writeFileSync(join(dir, 'skills', 'wind-down', 'skill.json'), JSON.stringify({ name: 'Wind down', phrases: ['wind down'], scopes: [], steps: [{ do: 'note', text: 'x' }] }));
  const hub = createHub(dir);
  await hub.handle('owner', 'add', { name: 'Desk lamp', type: 'home', url: 'http://ha:8123', token: 't', entity: 'light.desk' });
  const reply = await hub.handle('owner', 'ask', { text: 'what can I ask?' });
  assert.match(reply.reply, /turn on Desk lamp/);
  assert.match(reply.reply, /run open notes/);
  assert.match(reply.reply, /wind down/);
  assert.match(reply.reply, /quiet mode for 30 minutes/);
});
