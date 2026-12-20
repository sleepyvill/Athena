// Two independently expiring observations per authenticated client. Retain the
// last good caption while its replacement is pending. Stop invalidates in-flight work.
export function createScenes(describe, ttl = 45000) {
  const records = new Map();
  const key = (id, source) => id + '/' + source;
  function clear(id, source) {
    for (const name of source ? [source] : ['camera', 'screen']) {
      const slot = key(id, name);
      clearTimeout(records.get(slot)?.timer);
      records.delete(slot);
    }
  }
  async function sample(id, source, jpeg) {
    const slot = key(id, source);
    const record = records.get(slot) ?? {};
    records.set(slot, record);
    const request = Symbol();
    record.request = request;
    try {
      const text = await describe(jpeg, source);
      if (records.get(slot) !== record || request !== record.request) return '';
      record.text = text;
      record.at = Date.now();
      clearTimeout(record.timer);
      record.timer = setTimeout(() => {
        delete record.text;
        if (!record.request) records.delete(slot);
      }, ttl);
      record.timer.unref();
      return text;
    } finally {
      if (request === record.request) {
        delete record.request;
        if (!record.text && records.get(slot) === record) records.delete(slot);
      }
    }
  }
  function latest(id) {
    const captions = {};
    for (const source of ['camera', 'screen']) {
      const record = records.get(key(id, source));
      if (record?.text && Date.now() - record.at < ttl) captions[source] = record.text;
    }
    return captions;
  }
  return { sample, latest, clear };
}
