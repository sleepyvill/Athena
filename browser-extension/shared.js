// shared.js - settings, validation and host requests shared by the Athena extension pages.
// Loaded as an ES module by popup.js, options.js and background.js.

export const DEFAULT_HOST = 'http://127.0.0.1:47831';
export const TIMEOUT_MS = 12000;

const KEY_PATTERN = /^[a-f0-9]{64}$/;

export function isValidKey(key) {
  return typeof key === 'string' && KEY_PATTERN.test(key);
}

// Accepts http://127.0.0.1:<port>, http://localhost:<port>, or an https:// URL.
// Returns a normalized base URL without a trailing slash, or null when invalid.
export function normalizeHost(input) {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === 'http:') {
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
    if (!url.port) return null;
    if ((url.pathname && url.pathname !== '/') || url.search || url.hash) return null;
    return url.origin;
  }
  if (url.protocol === 'https:') {
    if (!url.hostname) return null;
    const path = url.pathname.replace(/\/+$/, '');
    return url.origin + path;
  }
  return null;
}

export function readSettings() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get({ host: DEFAULT_HOST, key: '' }, (stored) => {
        void chrome.runtime.lastError;
        const host = normalizeHost(stored && stored.host) || DEFAULT_HOST;
        const key = stored && typeof stored.key === 'string' ? stored.key : '';
        resolve({ host, key });
      });
    } catch {
      resolve({ host: DEFAULT_HOST, key: '' });
    }
  });
}

export function failureMessage(status, data) {
  const server = data && typeof data.error === 'string' ? data.error.trim() : '';
  if (status === 401) return 'Set your desktop key in Options. The host did not accept the saved key.';
  if (status === 403) {
    return (
      server ||
      'The host refused the request (403). Check the host address and make sure Athena is running there.'
    );
  }
  if (server) return server;
  if (status === 404) return 'The host does not expose that endpoint (404). Check the host address.';
  if (status === 429) return 'Athena is busy. Try again in a moment.';
  if (status >= 500) {
    return 'Athena could not complete that request. Check the host and model settings.';
  }
  return 'Request failed (' + status + ').';
}

// POSTs JSON to the Athena host. Never throws; resolves { ok, status, data }.
// status is 0 when the host could not be reached or the 12 s timeout fired.
export async function callHost(path, body, settings) {
  const config = settings || (await readSettings());
  const host = normalizeHost(config.host) || DEFAULT_HOST;
  if (!isValidKey(config.key)) {
    return { ok: false, status: 0, data: { error: 'Set your desktop key in Options.' } };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(host + path, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-athena': '1',
        Authorization: 'Bearer ' + config.key
      },
      body: JSON.stringify(body ?? {})
    });
    const text = await response.text();
    let data = {};
    if (text) {
      try {
        const parsed = JSON.parse(text);
        data = parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        data = { raw: text.slice(0, 500) };
      }
    }
    if (!response.ok) data = { ...data, error: failureMessage(response.status, data) };
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 0,
        data: { error: 'Athena did not answer within 12 seconds. The local model may still be loading.' }
      };
    }
    return {
      ok: false,
      status: 0,
      data: { error: 'Could not reach Athena at ' + host + '. Make sure the host is running on your PC.' }
    };
  } finally {
    clearTimeout(timer);
  }
}
