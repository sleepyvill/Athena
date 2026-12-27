import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCapture } from '../src/capture.js';
import { createHub } from '../src/hub.js';

test('capture exportFiltered follows q/tag/limit and returns full bodies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-exp-'));
  try {
    const cap = createCapture(join(dir, 'athena.db'));
    cap.add({ kind: 'note', title: 'Groceries', body: 'oat milk and bread\nsecond line', tags: 'shopping' });
    cap.add({ kind: 'note', title: 'Study', body: 'quadratic equations practice', tags: 'study,math' });
    cap.add({ kind: 'note', title: 'Ideas', body: 'telescope night plan', tags: 'astro' });
    cap.add({ space: 'solo', kind: 'note', title: 'Other space', body: 'private note', tags: 'study' });
    const all = cap.exportFiltered({ space: 'shared' });
    assert.equal(all.length, 3);
    assert.ok(all.some((r) => r.body.includes('\n')), 'full body preserved');
    assert.equal(cap.exportFiltered({ space: 'shared', limit: 2 }).length, 2);
    const q = cap.exportFiltered({ space: 'shared', q: 'telescope' });
    assert.equal(q.length, 1);
    assert.equal(q[0].title, 'Ideas');
    const tag = cap.exportFiltered({ space: 'shared', tag: '#study' });
    assert.equal(tag.length, 1);
    assert.equal(tag[0].title, 'Study');
    const both = cap.exportFiltered({ space: 'shared', q: 'equations', tag: 'study' });
    assert.equal(both.length, 1);
    assert.equal(cap.exportFiltered({ space: 'shared', q: 'bread', tag: 'study' }).length, 0);
    assert.equal(cap.exportFiltered({ space: 'shared', tag: 'nomatch' }).length, 0);
    assert.equal(cap.exportFiltered({ space: 'solo' }).length, 1);
    assert.equal(cap.exportFiltered({ space: 'shared', limit: 9999 }).length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hub capture export: unfiltered stays raw list, filtered follows search and tag', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-exp-hub-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);
  await hub.handle('owner', 'capture', { action: 'add', kind: 'note', text: 'Walkthrough telescope note #astro' });
  await hub.handle('owner', 'capture', { action: 'add', kind: 'note', text: 'Buy oat milk #groceries' });
  const raw = await hub.handle('owner', 'capture', { action: 'export' });
  assert.equal(raw.items.length, 2);
  const filtered = await hub.handle('owner', 'capture', { action: 'export', q: 'telescope', tag: '#astro', limit: 50 });
  assert.equal(filtered.items.length, 1);
  assert.match(filtered.items[0].body, /telescope/);
  assert.match(filtered.items[0].tags, /astro/);
  const tagOnly = await hub.handle('owner', 'capture', { action: 'export', q: '', tag: 'groceries', limit: 50 });
  assert.equal(tagOnly.items.length, 1);
  assert.match(tagOnly.items[0].title, /oat milk/);
  const none = await hub.handle('owner', 'capture', { action: 'export', q: 'nothing', tag: 'astro', limit: 50 });
  assert.equal(none.items.length, 0);
});
