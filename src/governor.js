// Watchtower: proactivity governor — interruption budget, quiet hours and feedback learning.
// Inspired by YUI's "speaks first, with restraint" and ProactiveAgent's accept/ignore/reject loop.
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_BUDGET = { insight: 3, greeting: 1, suggestion: 3, reminder: 20, break: 8, alert: 50 };

function minutesOf(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}
function localDay(date) {
  const p = (n) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
}

export function createGovernor({ db, save = () => {}, clock = () => new Date() } = {}) {
  const data = (db.proactivity ??= {
    enabled: true,
    quietStart: '22:00',
    quietEnd: '07:00',
    minGapMin: 10,
    budget: { ...DEFAULT_BUDGET },
    log: [],
    mutedUntil: {}
  });
  data.budget ??= { ...DEFAULT_BUDGET };
  for (const [k, v] of Object.entries(DEFAULT_BUDGET)) if (!Number.isFinite(data.budget[k])) data.budget[k] = v;
  data.log ??= [];
  data.mutedUntil ??= {};

  const nowMs = () => +clock();
  function inQuiet(date = clock()) {
    const m = date.getHours() * 60 + date.getMinutes();
    const a = minutesOf(data.quietStart);
    const b = minutesOf(data.quietEnd);
    return a <= b ? m >= a && m < b : m >= a || m < b;
  }
  function todayLog() {
    const day = localDay(clock());
    return data.log.filter((e) => localDay(new Date(e.at)) === day);
  }
  function allow({ category = 'insight', urgency = 1 } = {}) {
    const cat = String(category || 'insight').toLowerCase().slice(0, 24);
    const level = Math.max(0, Math.min(3, Number(urgency) || 0));
    const now = nowMs();
    if (data.enabled === false) {
      const entry = { id: crypto.randomUUID(), at: now, category: cat, outcome: 'shown' };
      data.log.push(entry);
      if (data.log.length > 200) data.log = data.log.slice(-200);
      return { allow: true, id: entry.id, bypass: 'disabled' };
    }
    if (level < 3) {
      if ((data.mutedUntil[cat] || 0) > now) return { allow: false, reason: 'muted', category: cat };
      if (level < 2 && inQuiet()) return { allow: false, reason: 'quiet', category: cat };
      const last = data.log[data.log.length - 1];
      if (level < 2 && last && now - last.at < data.minGapMin * 60000 && last.category !== 'reminder')
        return { allow: false, reason: 'gap', category: cat };
      const cap = Number(data.budget[cat] ?? 3);
      const count = todayLog().filter((e) => e.category === cat).length;
      if (count >= cap) return { allow: false, reason: 'budget', category: cat };
    }
    const entry = { id: crypto.randomUUID(), at: now, category: cat, outcome: 'shown' };
    data.log.push(entry);
    if (data.log.length > 200) data.log = data.log.slice(-200);
    save();
    return { allow: true, id: entry.id };
  }
  function record(id, outcome) {
    if (!['accepted', 'ignored', 'rejected'].includes(outcome)) throw new Error('Unknown outcome.');
    const entry = data.log.find((e) => e.id === id);
    if (!entry) return null;
    entry.outcome = outcome;
    const now = nowMs();
    if (outcome !== 'accepted') {
      const recent = data.log.filter((e) => e.category === entry.category).slice(-3);
      if (recent.length === 3 && recent.every((e) => ['ignored', 'rejected'].includes(e.outcome))) {
        data.mutedUntil[entry.category] = now + 24 * 3600000;
      }
    }
    save();
    return { id, outcome, muted: (data.mutedUntil[entry.category] || 0) > now };
  }
  function state() {
    const today = todayLog();
    const byCategory = {};
    for (const e of today) {
      byCategory[e.category] ??= { shown: 0, accepted: 0, ignored: 0, rejected: 0 };
      byCategory[e.category].shown++;
      if (e.outcome !== 'shown') byCategory[e.category][e.outcome]++;
    }
    return {
      enabled: data.enabled !== false,
      quietStart: data.quietStart,
      quietEnd: data.quietEnd,
      quietNow: inQuiet(),
      minGapMin: data.minGapMin,
      budget: { ...data.budget },
      mutedUntil: { ...data.mutedUntil },
      today: byCategory
    };
  }
  function configure(body = {}) {
    if (body.enabled !== undefined) data.enabled = body.enabled === true;
    if (body.quietStart !== undefined) {
      if (!HHMM.test(body.quietStart)) throw new Error('quietStart must be HH:MM.');
      data.quietStart = body.quietStart;
    }
    if (body.quietEnd !== undefined) {
      if (!HHMM.test(body.quietEnd)) throw new Error('quietEnd must be HH:MM.');
      data.quietEnd = body.quietEnd;
    }
    if (body.minGapMin !== undefined) {
      const n = Number(body.minGapMin);
      if (!Number.isFinite(n) || n < 0 || n > 240) throw new Error('minGapMin must be 0-240.');
      data.minGapMin = n;
    }
    if (body.budget && typeof body.budget === 'object') {
      for (const [k, v] of Object.entries(body.budget)) {
        if (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100) continue;
        data.budget[String(k).slice(0, 24)] = Math.floor(Number(v));
      }
    }
    if (body.unmute) {
      for (const cat of Array.isArray(body.unmute) ? body.unmute : [body.unmute]) delete data.mutedUntil[String(cat)];
    }
    save();
    return state();
  }
  return { allow, record, state, configure };
}
