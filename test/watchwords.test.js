import test from 'node:test';
import assert from 'node:assert/strict';
import { createWatchwords } from '../src/watchwords.js';

test('watchwords: add, check once, hits, remove, clear', () => {
  const db = {};
  let saves = 0;
  const w = createWatchwords({ db, save: () => saves++, clock: () => new Date(1000) });
  const a = w.add('Deploy failed');
  assert.equal(a.keyword, 'deploy failed');
  assert.throws(() => w.add('deploy failed'), /Already watching/);
  assert.throws(() => w.add('x'), /at least 2/);
  assert.equal(w.list().length, 1);
  const hits = w.check('Terminal shows deploy failed with exit code 1');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].keyword, 'deploy failed');
  assert.deepEqual(w.check('deploy failed again'), [], 'fires once');
  assert.equal(w.list().length, 0);
  assert.equal(w.hits()[0].text.includes('exit code'), true);
  w.add('invoice');
  w.remove(w.add('telescope').id);
  assert.equal(w.list().length, 1);
  assert.equal(w.check('the INVOICE arrived').length, 1);
  assert.equal(w.check('invoices').length, 0, 'whole-word match');
  w.add('lag');
  w.clear();
  assert.equal(w.list().length, 0);
  assert.ok(saves > 0);
});
