// Daily standup: deterministic "what did I miss / catch me up" composition from local facts.
const time = (ms) =>
  new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export function composeStandup({
  date = new Date(),
  doneTasks = [],
  openTasks = [],
  timeline = [],
  loopsOpen = [],
  dream = null,
  calendarNext = []
} = {}) {
  const lines = [];
  if (doneTasks.length) {
    const titles = doneTasks.slice(0, 3).map((t) => t.title);
    lines.push('Done today: ' + titles.join(', ') + (doneTasks.length > 3 ? ' (+' + (doneTasks.length - 3) + ' more)' : '') + '.');
  }
  if (openTasks.length) {
    const priority = openTasks.find((t) => t.star) || openTasks[0];
    lines.push('Still open: ' + openTasks.length + '; next is ' + priority.title + '.');
  }
  if (loopsOpen.length) {
    lines.push('Hanging: ' + loopsOpen.slice(0, 2).map((l) => l.text).join('; ') + '.');
  }
  const seen = [];
  for (const row of timeline) {
    const text = String(row.text || '').trim();
    if (!text) continue;
    if (seen.some((s) => s === text)) continue;
    seen.push(text);
    if (seen.length >= 2) break;
  }
  if (seen.length) lines.push('Recently on screen: ' + seen.join(' · ').slice(0, 220) + '.');
  if (dream?.text) lines.push('Notebook: ' + dream.text.slice(0, 180));
  if (calendarNext.length) {
    const first = calendarNext[0];
    lines.push(
      'Next up: ' +
        first.title +
        (first.start ? ' at ' + (first.allDay ? 'all day' : time(first.start)) : '') +
        '.'
    );
  }
  if (!lines.length) return 'Nothing to catch up on: a clean slate for ' + date.toLocaleDateString('en-US', { weekday: 'long' }) + '.';
  return lines.join(' ');
}

export function composeAway({ doneTasks = [], loopsClosed = [], hits = [], events = [], acorns = [] } = {}) {
  const parts = [];
  if (doneTasks.length) parts.push(doneTasks.length + ' task' + (doneTasks.length === 1 ? '' : 's') + ' finished');
  if (loopsClosed.length) parts.push(loopsClosed.length + ' loop' + (loopsClosed.length === 1 ? '' : 's') + ' closed');
  if (hits.length) parts.push('watchword “' + hits[0].keyword + '” fired');
  if (acorns.length) parts.push(acorns.length + ' acorn' + (acorns.length === 1 ? '' : 's') + ' ready to dig');
  if (events.length) parts.push('“' + events[0].title + '” was at ' + time(events[0].start));
  if (!parts.length) return 'All quiet while you were away.';
  return 'While you were away: ' + parts.join('; ') + '.';
}
