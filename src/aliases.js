// Speech dictionary: whole-phrase aliases applied to recognized/typed text before routing.
// Longest phrase first, case-insensitive, word-boundary aware; never matches inside words.
function clean(value, max = 80) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createAliases({ db, save = () => {}, clock = () => new Date() } = {}) {
  const data = (db.aliases ??= []);
  if (!Array.isArray(data)) db.aliases = [];
  const list = () => db.aliases;
  const sort = () => {
    db.aliases.sort((a, b) => b.from.length - a.from.length);
    return db.aliases;
  };
  function add(from, to) {
    const f = clean(from).toLowerCase();
    const t = clean(to);
    if (f.length < 2 || t.length < 1) throw new Error('Alias needs a phrase of 2+ characters and a replacement.');
    if (f === t.toLowerCase()) throw new Error('The replacement is the same as the phrase.');
    if (list().some((a) => a.from === f)) throw new Error('An alias for that phrase already exists.');
    if (list().length >= 100) throw new Error('Too many aliases (max 100).');
    const item = { id: crypto.randomUUID(), from: f, to: t, created: +clock() };
    list().push(item);
    sort();
    save();
    return item;
  }
  function remove(id) {
    const before = list().length;
    db.aliases = list().filter((a) => a.id !== id);
    if (list().length !== before) save();
    return list().length !== before;
  }
  function removeByFrom(phrase) {
    const f = clean(phrase).toLowerCase();
    const hit = list().find((a) => a.from === f);
    return hit ? remove(hit.id) : false;
  }
  function clear() {
    if (!list().length) return;
    db.aliases = [];
    save();
  }
  function apply(text) {
    let out = String(text || '');
    if (!out || !list().length) return out;
    for (const a of sort()) {
      const re = new RegExp('(?<![\\p{L}\\p{N}])' + escapeRegex(a.from).replace(/\s+/g, '\\s+') + '(?![\\p{L}\\p{N}])', 'giu');
      out = out.replace(re, a.to);
    }
    return out;
  }
  return {
    add,
    remove,
    removeByFrom,
    clear,
    apply,
    list: () => list().map(({ id, from, to, created }) => ({ id, from, to, created }))
  };
}
