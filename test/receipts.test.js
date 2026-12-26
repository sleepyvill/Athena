import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { summarizeReceipts, exportReceipts, formatReceiptsSummary } from '../src/receipts.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('receipts summary and export: counts, hash, formats, empty', () => {
  const db = {
    receipts: [
      { id: '1', at: 100, source: 'plan', scope: 'audio', label: 'set volume', ok: true, verified: 'accepted' },
      { id: '2', at: 200, source: 'skill:x', scope: 'host', label: 'note', ok: true, verified: 'accepted', detail: 'done' },
      { id: '3', at: 300, source: 'command', scope: 'apps', label: 'open x', ok: false, verified: 'failed' }
    ]
  };
  const s = summarizeReceipts(db);
  assert.equal(s.total, 3);
  assert.equal(s.ok, 2);
  assert.equal(s.failed, 1);
  assert.equal(s.byScope.audio, 1);
  assert.equal(s.verified.failed, 1);
  assert.match(formatReceiptsSummary(s), /3 actions: 2 ok, 1 failed; top scopes/);
  const nd = exportReceipts(db, { clock: () => new Date('2026-12-27T06:00:00Z') });
  assert.equal(nd.count, 3);
  assert.equal(nd.format, 'ndjson');
  assert.equal(nd.data.trim().split('\n').length, 3);
  assert.equal(nd.sha256, createHash('sha256').update(nd.data).digest('hex'));
  assert.equal(nd.filename, 'athena-receipts-2026-12-27.ndjson');
  const js = exportReceipts(db, { format: 'json', clock: () => new Date('2026-12-27T06:00:00Z') });
  assert.equal(JSON.parse(js.data).count, 3);
  assert.equal(js.sha256, createHash('sha256').update(js.data).digest('hex'));
  assert.equal(exportReceipts({}).count, 0);
  assert.equal(formatReceiptsSummary(summarizeReceipts({})), 'No action receipts yet.');
});

test('receipts through hub: export op, summary op, voice summary', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-receipts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);
  await hub.handle('owner', 'agenda', { action: 'add', kind: 'task', title: 'Receipt task', solo: false });
  const summary = await hub.handle('owner', 'receipts', { action: 'summary' });
  assert.ok(summary.total >= 0);
  const exported = await hub.handle('owner', 'receipts', { action: 'export', format: 'ndjson' });
  assert.equal(exported.filename.startsWith('athena-receipts-'), true);
  assert.equal(exported.sha256.length, 64);
  const voice = await hub.handle('owner', 'ask', { text: 'receipts summary' });
  assert.match(voice.reply, /action/);
  assert.equal(typeof exported.data, 'string');
});
