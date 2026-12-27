import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';

test('hub.checkDreams always returns a promise even when no page is due (timer safety)', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-dream-timer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, '', { clock: () => new Date('2026-12-27T12:00:00') });
  const pending = hub.checkDreams();
  assert.equal(typeof pending.then, 'function');
  assert.equal(await pending, false);
});
