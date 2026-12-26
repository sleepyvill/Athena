import test from 'node:test';
import assert from 'node:assert/strict';
import { searchMemory, formatMemorySearch, termsOf } from '../src/memorysearch.js';

function sampleDb() {
  const now = Date.now();
  return {
    memories: [{ id: '1', text: 'I like the telescope and astronomy' }, { id: '2', text: 'My favorite color is turquoise' }],
    learning: { notes: [{ text: 'I am learning Japanese', at: now - 86400000 }] },
    history: [
      { user: 'How do I fix the leaky tap?', reply: 'Tighten the valve under the sink.', at: now - 3600000 },
      { user: 'Explain black holes', reply: 'A region where gravity traps light.', at: now - 7200000 }
    ],
    loops: { items: [{ text: 'email Sam about the invoice', state: 'open', at: now }] },
    dreams: { entries: [{ text: 'The telescope got attention; the invoice did not.', writtenAt: now - 43200000 }] },
    skillNotes: { 'wind-down': [{ text: 'Wind down routine started', at: now - 100000 }] }
  };
}

test('memory search: terms, ranking, sources and snippets', () => {
  assert.deepEqual(termsOf('What do I know about the telescope?'), ['know', 'telescope']);
  const db = sampleDb();
  const results = searchMemory(db, 'telescope');
  assert.ok(results.length >= 2);
  assert.equal(results[0].source, 'memory');
  assert.match(results[0].text, /telescope/);
  assert.ok(results.some((r) => r.source === 'notebook'));
  const invoice = searchMemory(db, 'invoice Sam');
  assert.equal(invoice[0].source, 'loop');
  assert.match(formatMemorySearch(invoice), /email Sam about the invoice \(loop\)/);
  assert.equal(searchMemory(db, 'zzzzunknown').length, 0);
  assert.equal(formatMemorySearch([]), 'Nothing in memory matches that.');
  assert.ok(searchMemory(db, 'tap', { limit: 1 }).length <= 1);
});
