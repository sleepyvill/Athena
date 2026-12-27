import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSelfCheck, formatSelfCheck } from '../src/selfcheck.js';
import { createHub } from '../src/hub.js';

test('buildSelfCheck allowlists counts/booleans, warns on missing core engines and feed errors', () => {
  const okReport = buildSelfCheck({
    engines: { chat: true, hearing: true, speech: true, vision: true, wake: true, parakeet: true },
    counts: { inbox: 3, memories: '7', feedErrors: 0, bad: 'x' },
    features: { vaultConfigured: true, briefAt: '07:30', timelineDays: 14, extra: { nested: 'secret' } },
    clock: () => new Date('2026-12-27T07:30:00.000Z')
  });
  assert.equal(okReport.ok, true);
  assert.equal(okReport.checkedAt, '2026-12-27T07:30:00.000Z');
  assert.deepEqual(okReport.warnings, []);
  assert.equal(okReport.counts.inbox, 3);
  assert.equal(okReport.counts.memories, 7);
  assert.equal(okReport.counts.bad, 0);
  assert.equal(okReport.checks.length, 6);
  assert.equal(okReport.checks.find((c) => c.id === 'chat').ok, true);
  assert.equal(okReport.features.extra, true);
  assert.match(formatSelfCheck(okReport), /^Self-check: 6 of 6 checks ready\. Nothing needs attention\. Inbox 3, memories 7\.$/);

  const badReport = buildSelfCheck({
    engines: { chat: false, hearing: false, speech: true, vision: false, wake: false },
    counts: { feedErrors: 2, inbox: 1 },
    clock: () => 1800000000000
  });
  assert.equal(badReport.ok, false);
  assert.equal(badReport.warnings.length, 3);
  assert.match(badReport.warnings[0], /chat model is missing/);
  assert.match(badReport.warnings[1], /speech recognition is missing/);
  assert.match(badReport.warnings[2], /2 feeds last refresh failed/);
  const spoken = formatSelfCheck(badReport);
  assert.match(spoken, /^Self-check: 1 of 6 checks ready\./);
  assert.match(spoken, /Local chat model is missing/);
  assert.equal(formatSelfCheck(null), 'Self-check is unavailable.');
});

test('hub selfcheck op and voice diagnostics: report counts, no secrets, owner only', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  await hub.handle('owner', 'capture', { action: 'add', kind: 'note', text: 'diagnostic inbox note' });
  const vaultDir = join(dir, 'vault');
  mkdirSync(vaultDir);
  await hub.handle('owner', 'vault', { action: 'setPath', path: vaultDir });
  const op = await hub.handle('owner', 'selfcheck', { action: 'run' });
  const report = op.report;
  assert.equal(typeof report.ok, 'boolean');
  assert.equal(report.counts.inbox, 1);
  assert.equal(report.features.vaultConfigured, true);
  assert.equal(typeof report.engines.chat, 'boolean');
  const raw = JSON.stringify(report);
  assert.equal(raw.includes(vaultDir), false);
  assert.equal(raw.includes(dir), false);
  assert.equal(raw.includes(hub.ownerKey), false);
  const voice = await hub.handle('owner', 'ask', { text: 'run diagnostics' });
  assert.match(voice.reply, /^Self-check: \d+ of 6 checks ready\./);
  assert.match(voice.reply, /Inbox 1, memories 0\./);
  await assert.rejects(() => hub.handle('owner', 'selfcheck', { action: 'nope' }), /Unknown selfcheck action/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  await assert.rejects(() => hub.handle(phone, 'selfcheck', { action: 'run' }), /host PC/);
  const phoneVoice = await hub.handle(phone, 'ask', { text: 'self check' });
  assert.match(phoneVoice.reply, /only available on the host PC/);
});

test('MCP athena_diagnostics returns the allowlisted self-check report', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-mcpdiag-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);
  const list = await hub.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const names = list.result.tools.map((tool) => tool.name);
  assert.ok(names.includes('athena_diagnostics'));
  const call = await hub.mcp.handle({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'athena_diagnostics', arguments: {} }
  });
  assert.equal(call.result.isError, false);
  const text = call.result.content[0].text;
  const report = JSON.parse(text);
  assert.equal(typeof report.ok, 'boolean');
  assert.equal(typeof report.engines.chat, 'boolean');
  assert.equal(report.counts.inbox, 0);
  assert.ok(Array.isArray(report.warnings));
  assert.equal(text.includes(dir), false);
  assert.equal(text.includes(hub.ownerKey), false);
});
