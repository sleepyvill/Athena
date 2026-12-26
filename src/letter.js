// Pallas's weekly letter: a deterministic Sunday summary from local facts only.
function localDay(date) {
  const p = (n) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
}
export function weekKey(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay(); // 0 Sun .. 6 Sat; week starts Monday
  d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  return localDay(d);
}

export function createLetters({ db, save = () => {}, clock = () => new Date() } = {}) {
  const data = (db.letters ??= { entries: [] });
  data.entries ??= [];
  const now = () => +clock();

  function packet(date = clock()) {
    const end = +date;
    const start = end - 7 * 86400000;
    const agenda = [...(db.agenda || []), ...(db.spaces?.owner?.agenda || [])];
    const done = agenda.filter((t) => t.kind === 'task' && t.done && t.done >= start && t.done <= end);
    const loopsClosed = (db.loops?.items || []).filter((l) => l.state === 'done' && (l.closedAt || 0) >= start);
    const loopsOpen = (db.loops?.items || []).filter((l) => l.state === 'open');
    const dreams = (db.dreams?.entries || []).filter((d) => (d.writtenAt || 0) >= start);
    const turns = (db.history || []).filter((t) => (t.at || 0) >= start);
    const memories = (db.memories || []).length;
    return {
      week: weekKey(date),
      date: localDay(date),
      tasksDone: done.length,
      loopClosed: loopsClosed.length,
      loopOpen: loopsOpen.length,
      dreamCount: dreams.length,
      chats: turns.length,
      memories,
      latestDream: dreams.length ? dreams[dreams.length - 1].text : '',
      topLoop: loopsOpen[0]?.text || ''
    };
  }

  function composeLocal(facts) {
    const bits = [];
    bits.push('Week of ' + facts.week + ': ' + facts.tasksDone + ' task' + (facts.tasksDone === 1 ? '' : 's') + ' finished');
    if (facts.loopClosed) bits.push(facts.loopClosed + ' loop' + (facts.loopClosed === 1 ? '' : 's') + ' closed');
    bits.push(facts.chats + ' conversation' + (facts.chats === 1 ? '' : 's'));
    let out = bits.join(', ') + '. ';
    if (facts.latestDream) out += facts.latestDream.slice(0, 180) + ' ';
    else if (facts.tasksDone === 0 && facts.chats === 0) out += 'A quiet week. Even owls approve of those. ';
    if (facts.loopOpen) out += 'Still hanging: ' + (facts.topLoop || facts.loopOpen + ' loops') + '. ';
    else out += 'Nothing is hanging over you. ';
    out += facts.memories + ' things in memory. ';
    return out.trim().slice(0, 700);
  }

  return {
    packet,
    composeLocal,
    write({ date = clock(), force = false } = {}) {
      const key = weekKey(date);
      if (data.entries.some((e) => e.week === key) && !force) return null;
      const facts = packet(date);
      if (!force && facts.tasksDone + facts.loopClosed + facts.chats + facts.dreamCount < 2) return null;
      const entry = { id: crypto.randomUUID(), week: key, writtenAt: now(), text: composeLocal(facts), facts };
      data.entries.push(entry);
      if (data.entries.length > 52) data.entries = data.entries.slice(-52);
      save();
      return entry;
    },
    shouldWrite(date = clock(), hour = 18) {
      const d = date instanceof Date ? date : new Date(date);
      if (d.getDay() !== 0 || d.getHours() < hour) return false;
      return !data.entries.some((e) => e.week === weekKey(d));
    },
    list({ limit = 12 } = {}) {
      return data.entries.slice(-Math.max(1, Math.min(52, Number(limit) || 12))).reverse();
    },
    latest: () => data.entries[data.entries.length - 1] || null,
    remove(id) {
      const before = data.entries.length;
      data.entries = data.entries.filter((e) => e.id !== id);
      if (data.entries.length !== before) save();
      return data.entries.length !== before;
    }
  };
}
