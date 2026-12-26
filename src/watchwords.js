// Watchwords: "watch for X" on screen captions / ambient text; fires once when spotted.
export function createWatchwords({ db, save = () => {}, clock = () => new Date() } = {}) {
  const data = (db.watchwords ??= { items: [], hits: [] });
  data.items ??= [];
  data.hits ??= [];
  function clean(text) {
    return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  return {
    add(keyword) {
      const k = clean(keyword);
      if (k.length < 2) throw new Error('Watchword must be at least 2 characters.');
      if (data.items.some((w) => w.keyword === k && !w.firedAt)) throw new Error('Already watching for that.');
      if (data.items.filter((w) => !w.firedAt).length >= 20) throw new Error('Too many active watchwords (max 20).');
      const item = { id: crypto.randomUUID(), keyword: k, created: +clock(), firedAt: 0 };
      data.items.push(item);
      save();
      return item;
    },
    remove(id) {
      const before = data.items.length;
      data.items = data.items.filter((w) => w.id !== id);
      if (data.items.length !== before) save();
      return data.items.length !== before;
    },
    removeByKeyword(keyword) {
      const k = clean(keyword);
      const hit = data.items.find((w) => w.keyword === k && !w.firedAt);
      if (!hit) return false;
      hit.firedAt = +clock();
      save();
      return true;
    },
    list() {
      return data.items.filter((w) => !w.firedAt).map(({ id, keyword, created }) => ({ id, keyword, created }));
    },
    hits({ limit = 10 } = {}) {
      return data.hits.slice(-Math.max(1, Math.min(50, Number(limit) || 10))).reverse();
    },
    check(text) {
      const value = String(text || '').toLowerCase();
      if (!value) return [];
      const matched = [];
      for (const w of data.items) {
        if (w.firedAt) continue;
        const pattern = w.keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp('(?:^|[^a-z0-9])' + pattern + '(?:$|[^a-z0-9])').test(value)) {
          w.firedAt = +clock();
          const hit = { id: crypto.randomUUID(), keyword: w.keyword, text: String(text).slice(0, 240), at: w.firedAt };
          data.hits.push(hit);
          matched.push(hit);
        }
      }
      if (data.hits.length > 50) data.hits = data.hits.slice(-50);
      if (matched.length) save();
      return matched;
    },
    clear() {
      data.hits = [];
      data.items = [];
      save();
    }
  };
}
