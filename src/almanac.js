// House Almanac: turn device state checks into short "house lore" notes.
const MAX_NOTES = 60;

export function createAlmanac({ db, save = () => {}, clock = () => new Date() } = {}) {
  const data = (db.almanac ??= { states: {}, notes: [] });
  data.states ??= {};
  data.notes ??= [];
  const now = () => +clock();

  function note(deviceId, name, text) {
    data.notes.push({ id: crypto.randomUUID(), at: now(), device: deviceId, name, text });
    if (data.notes.length > MAX_NOTES) data.notes = data.notes.slice(-MAX_NOTES);
    save();
    return data.notes[data.notes.length - 1];
  }

  function observe(deviceId, name, rawState) {
    const state = String(rawState || '').toLowerCase().replace(/[.]$/, '').trim();
    if (!deviceId || !state) return null;
    const t = now();
    const prev = data.states[deviceId];
    const label = name || deviceId;
    if (prev && prev.state !== state) {
      const durationMin = Math.max(0, Math.round((t - prev.since) / 60000));
      const transitions = [...(prev.transitions || []), t].filter((x) => t - x <= 30 * 60000);
      if (transitions.length >= 4)
        return note(deviceId, label, label + ' has been flickering — ' + transitions.length + ' changes in half an hour.');
      data.states[deviceId] = { state, since: t, name: label, transitions, notedSince: false };
      if (prev.state === 'on' && durationMin >= 45)
        return note(deviceId, label, label + ' stayed on for ' + durationMin + ' minutes.');
      return null;
    }
    if (!prev) {
      data.states[deviceId] = { state, since: t, name: label, transitions: [t], notedSince: false };
      return null;
    }
    prev.name = label;
    if (state === 'on' && !prev.notedSince) {
      const minutes = Math.round((t - prev.since) / 60000);
      if (minutes >= 45) {
        prev.notedSince = true;
        return note(deviceId, label, label + ' has been on for ' + minutes + ' minutes.');
      }
    }
    return null;
  }

  return {
    observe,
    list: ({ limit = 10 } = {}) => data.notes.slice(-Math.max(1, Math.min(60, Number(limit) || 10))).reverse(),
    clear() {
      data.notes = [];
      data.states = {};
      save();
    },
    state: () => ({ tracked: Object.keys(data.states).length, notes: data.notes.length })
  };
}
