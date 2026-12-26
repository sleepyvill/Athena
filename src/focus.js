// Focus session receipt: deterministic summary of what happened during a completed focus block.
export function composeFocusReceipt({ title = 'Focus', minutes = 0, tasksDone = [], screens = [], hits = [] } = {}) {
  const head = 'Focus · ' + title + ': ' + minutes + ' minute' + (minutes === 1 ? '' : 's') + '.';
  const parts = [];
  if (tasksDone.length)
    parts.push(
      tasksDone.length +
        ' task' +
        (tasksDone.length === 1 ? '' : 's') +
        ' done (' +
        tasksDone.slice(0, 3).join(', ') +
        (tasksDone.length > 3 ? '…' : '') +
        ')'
    );
  const seen = [];
  for (const s of screens) {
    const text = String(s || '').trim();
    if (!text || seen.includes(text)) continue;
    seen.push(text);
    if (seen.length >= 2) break;
  }
  if (seen.length) parts.push('on screen: ' + seen.map((s) => s.slice(0, 80)).join('; '));
  if (hits.length) parts.push('watchword: ' + [...new Set(hits)].slice(0, 2).join(', '));
  if (!parts.length) return head + ' A clean, uninterrupted block.';
  return head + ' ' + parts.join('. ') + '.';
}

export function focusFacts({ startedAt, endedAt, agenda = [], timeline = [], hits = [] } = {}) {
  const done = agenda
    .filter((t) => t.kind === 'task' && t.done && t.done >= startedAt && t.done <= endedAt)
    .map((t) => t.title)
    .slice(0, 5);
  const screens = timeline
    .filter((r) => r.at >= startedAt && r.at <= endedAt)
    .map((r) => r.text)
    .slice(0, 5);
  const keywords = hits.filter((h) => h.at >= startedAt && h.at <= endedAt).map((h) => h.keyword);
  return { tasksDone: done, screens, hits: keywords };
}
