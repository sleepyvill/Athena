import test from 'node:test';
import assert from 'node:assert/strict';
import { extractHashtags, mergeTags } from '../src/hashtags.js';
import { createCapture } from '../src/capture.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('hashtags: extraction rules, URL exclusion, merge caps', () => {
  assert.deepEqual(extractHashtags('Buy milk #Groceries #shopping'), ['groceries', 'shopping']);
  assert.deepEqual(extractHashtags('see https://example.com/#frag and #real'), ['real']);
  assert.deepEqual(extractHashtags('#123 issue #2026 #alpha-beta #alpha-beta'), ['alpha-beta']);
  assert.deepEqual(extractHashtags('no tags here'), []);
  assert.equal(extractHashtags('#a #b #c #d #e #f #g #h #i #j').length, 8);
  assert.equal(mergeTags('Work, #Astro', ['astro', 'new', 'x'], { limit: 3 }), 'work,astro,new');
  assert.equal(mergeTags('', ['a', 'b', 'c']), 'a,b,c');
});

test('hashtag captures: hub voice/op extracts tags, strips hashtags from title, tag filter works', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-tags-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);
  await hub.handle('owner', 'ask', { text: 'note that buy oat milk #Groceries #shopping' });
  const added = await hub.handle('owner', 'capture', {
    action: 'add',
    kind: 'note',
    text: 'Study quadratic equations #study',
    tags: 'math'
  });
  assert.equal(added.item.title, 'Study quadratic equations');
  assert.equal(added.item.tags, 'math,study');
  const byTag = await hub.handle('owner', 'capture', { action: 'search', q: '', tag: 'groceries' });
  assert.equal(byTag.items.length, 1);
  assert.equal(byTag.items[0].title, 'buy oat milk');
  assert.match(byTag.items[0].tags, /groceries/);
  const both = await hub.handle('owner', 'capture', { action: 'search', q: 'equations', tag: 'study' });
  assert.equal(both.items.length, 1);
  const none = await hub.handle('owner', 'capture', { action: 'search', q: 'milk', tag: 'study' });
  assert.equal(none.items.length, 0);
});
