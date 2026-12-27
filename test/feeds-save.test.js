import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';

test('saving a feed item as a note keeps title, url, summary and hashtags without fetching', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-feedsave-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let fetched = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetched++;
    throw new Error('should not fetch');
  });
  const hub = createHub(dir);
  const res = await hub.handle('owner', 'capture', {
    action: 'add',
    kind: 'note',
    title: 'Walkthrough feed item',
    text: 'Feed summary note #astro\nhttps://93.184.216.34/post',
    url: 'https://93.184.216.34/post'
  });
  assert.equal(fetched, 0);
  assert.equal(res.item.title, 'Walkthrough feed item');
  assert.equal(res.item.url, 'https://93.184.216.34/post');
  assert.match(res.item.tags, /astro/);
  const full = hub.capture().get(res.item.id);
  assert.match(full.body, /Feed summary note/);
  assert.equal(full.url, 'https://93.184.216.34/post');
});
