// Opt-in clipboard history ring for the host PC. Secrets and oversized values are skipped.
const MAX_ITEM = 4096;
const MAX_ITEMS = 40;
const SECRET =
  /(?:password|passcode|passphrase|api[_ -]?key|secret|bearer\s|authorization:|-----BEGIN|\bsk-[A-Za-z0-9]{16,}\b|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\b\d{13,19}\b)/i;

export function looksSecret(text) {
  if (!text) return true;
  if (text.length > MAX_ITEM) return true;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return true;
  if (SECRET.test(text)) return true;
  const tokens = text.split(/\s+/);
  if (tokens.length === 1 && /^[A-Za-z0-9+/=_-]{32,}$/.test(text) && !/\s/.test(text)) return true;
  return false;
}

export function createClipboard({ db, save, clock = () => new Date(), caps, reader }) {
  const data = (db.clipboard ??= { items: [] });
  data.items ??= [];
  let lastSeen = '';
  let timer;
  async function tick() {
    if (!caps?.clipboardRead) return;
    let text;
    try {
      text = reader ? await reader() : await (await import('./desktop-capability.js')).readClipboard(caps);
    } catch {
      return;
    }
    if (typeof text !== 'string') return;
    const clean = text.trim();
    if (!clean || clean === lastSeen) return;
    lastSeen = clean;
    if (looksSecret(clean)) return;
    data.items = data.items.filter((i) => i.text !== clean);
    data.items.unshift({ text: clean, at: clock().getTime() });
    if (data.items.length > MAX_ITEMS) data.items = data.items.slice(0, MAX_ITEMS);
    save();
  }
  return {
    tick,
    list: (q = '') => {
      const terms = String(q || '').toLowerCase().match(/[a-z0-9]{2,}/g) || [];
      return data.items
        .filter((i) => !terms.length || terms.some((t) => i.text.toLowerCase().includes(t)))
        .slice(0, 20);
    },
    clear: () => {
      data.items = [];
      save();
    },
    start() {
      if (timer) return;
      timer = setInterval(() => tick().catch(() => {}), 2500);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
    status: () => ({ running: Boolean(timer), count: data.items.length })
  };
}
