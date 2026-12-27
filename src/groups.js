// Device groups: named sets of devices controlled together.
function clean(value, max = 40) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}
export function normalizeGroup(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

export function createGroups({ db, save = () => {}, clock = () => new Date() } = {}) {
  const data = (db.groups ??= []);
  if (!Array.isArray(data)) db.groups = [];
  const list = () => db.groups;
  return {
    list: () => list().map(({ id, name, deviceIds, created }) => ({ id, name, deviceIds, created })),
    resolve(name) {
      const key = normalizeGroup(name);
      if (!key) return null;
      return list().find((g) => normalizeGroup(g.name) === key) || null;
    },
    add({ name, deviceIds = [] }) {
      const label = clean(name);
      const key = normalizeGroup(label);
      if (label.length < 1) throw new Error('Group needs a name.');
      if (list().some((g) => normalizeGroup(g.name) === key)) throw new Error('A group with that name already exists.');
      if (list().length >= 20) throw new Error('Too many device groups (max 20).');
      const ids = [...new Set((Array.isArray(deviceIds) ? deviceIds : []).filter((x) => typeof x === 'string'))];
      if (!ids.length) throw new Error('Pick at least one device for the group.');
      if (ids.length > 10) throw new Error('A group can hold up to 10 devices.');
      const item = { id: crypto.randomUUID(), name: label, deviceIds: ids, created: +clock() };
      list().push(item);
      save();
      return { id: item.id, name: item.name, deviceIds: [...ids], created: item.created };
    },
    update(id, { deviceIds = [] } = {}) {
      const item = list().find((g) => g.id === id);
      if (!item) throw new Error('Group not found.');
      const ids = [...new Set((Array.isArray(deviceIds) ? deviceIds : []).filter((x) => typeof x === 'string'))];
      if (!ids.length) throw new Error('A group needs at least one device. Remove the whole group instead.');
      if (ids.length > 10) throw new Error('A group can hold up to 10 devices.');
      item.deviceIds = ids;
      save();
      return { id: item.id, name: item.name, deviceIds: [...ids], created: item.created };
    },
    remove(id) {
      const before = list().length;
      db.groups = list().filter((g) => g.id !== id);
      if (list().length !== before) save();
      return list().length !== before;
    },
    removeByName(name) {
      const g = this.resolve(name);
      return g ? this.remove(g.id) : false;
    },
    clear() {
      if (!list().length) return;
      db.groups = [];
      save();
    }
  };
}
