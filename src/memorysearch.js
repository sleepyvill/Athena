// Local memory search across saved memories, learning notes, history, loops, dreams and skill notes.
// Deterministic keyword scoring — no embeddings or cloud calls.
const STOP = new Set('the a an to for of on in and or is are was were what do does did i me my you your about with from this that it as at be'.split(' '));

export function termsOf(query) {
  return [...new Set(String(query || '').toLowerCase().match(/[\p{L}\p{N}']+/gu) || [])]
    .filter((t) => t.length >= 2 && !STOP.has(t))
    .slice(0, 8);
}

function clip(text, term) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (value.length <= 220) return value;
  const idx = value.toLowerCase().indexOf(term);
  const start = Math.max(0, idx > 60 ? idx - 60 : 0);
  return (start > 0 ? '…' : '') + value.slice(start, start + 200).trim() + '…';
}

function scoreDoc(text, terms, weight) {
  const lower = text.toLowerCase();
  let hits = 0;
  let first = '';
  for (const t of terms) {
    if (lower.includes(t)) {
      hits += t.length >= 5 ? 2 : 1;
      if (!first) first = t;
    }
  }
  return hits ? { score: hits * weight, term: first } : null;
}

export function searchMemory(db, query, { limit = 10 } = {}) {
  const terms = termsOf(query);
  if (!terms.length) return [];
  const docs = [];
  const push = (source, text, at, weight) => {
    if (typeof text === 'string' && text.trim()) docs.push({ source, text, at: at || 0, weight });
  };
  for (const m of db.memories || []) push('memory', m.text, 0, 5);
  for (const n of db.learning?.notes || []) push('learned note', n.text || n.note, n.at || 0, 4);
  for (const turn of db.history || []) {
    push('chat', typeof turn.user === 'string' ? turn.user : '', turn.at || 0, 3);
    push('chat', typeof turn.reply === 'string' ? turn.reply : '', turn.at || 0, 2);
  }
  for (const loop of db.loops?.items || []) push('loop', loop.text, loop.at || 0, 4);
  for (const d of db.dreams?.entries || []) push('notebook', d.text, d.writtenAt || 0, 3);
  for (const [slug, notes] of Object.entries(db.skillNotes || {}))
    for (const n of notes || []) push('skill ' + slug, n.text, n.at || 0, 2);
  const results = [];
  for (const doc of docs) {
    const hit = scoreDoc(doc.text, terms, doc.weight);
    if (!hit) continue;
    // Small recency boost when timestamps exist (max +1.5).
    const ageDays = doc.at ? Math.max(0, (Date.now() - doc.at) / 86400000) : 999;
    const recency = doc.at ? Math.max(0, 1.5 - ageDays / 30) : 0;
    results.push({
      source: doc.source,
      text: clip(doc.text, hit.term),
      at: doc.at || 0,
      score: Math.round((hit.score + recency) * 100) / 100
    });
  }
  results.sort((a, b) => b.score - a.score || b.at - a.at);
  const seen = new Set();
  return results.filter((r) => {
    const key = r.text.slice(0, 140);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, Math.max(1, Math.min(50, Number(limit) || 10)));
}

export function formatMemorySearch(results) {
  if (!results.length) return 'Nothing in memory matches that.';
  return results
    .slice(0, 4)
    .map((r) => r.text + ' (' + r.source + ')')
    .join(' · ')
    .slice(0, 600) + '.';
}
