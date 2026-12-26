// Shared logic for the `npm run ask` CLI: ask the local Athena host and optionally confirm tickets.
export function buildAskRequest(text, { allow = false } = {}) {
  const clean = String(text || '').trim();
  if (!clean) throw new Error('Ask a question first: npm run ask -- "what time is it?"');
  if (clean.length > 1500) throw new Error('Questions are limited to 1,500 characters.');
  return { text: clean, voice: false, ...(allow ? {} : {}) };
}

export async function askHost({ text, allow = false, host = 'http://127.0.0.1:47831', key, fetchImpl = (...a) => fetch(...a) } = {}) {
  if (!key || !/^[0-9a-f]{64}$/.test(key)) throw new Error('Athena owner key not found. Start Athena on this PC first.');
  const base = String(host || '').replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(base)) throw new Error('ATHENA_URL must be an http(s) URL.');
  const payload = buildAskRequest(text, { allow });
  const call = async (path, body) => {
    const response = await fetchImpl(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-athena': '1',
        Origin: base,
        Authorization: 'Bearer ' + key
      },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) throw new Error(data.error || 'Athena returned ' + response.status + '.');
    return data;
  };
  let data;
  try {
    data = await call('/api/ask', payload);
  } catch (e) {
    return { kind: 'error', message: e.name === 'TypeError' ? 'Could not reach Athena at ' + base + '.' : e.message, exitCode: 1 };
  }
  if (data.approval) {
    if (!allow)
      return {
        kind: 'approval',
        reply: String(data.reply || data.label || 'Approval required.'),
        ticket: data.ticket,
        message: 'Approval required: ' + String(data.reply || data.label || 'action') + '. Re-run with --allow to confirm.',
        exitCode: 3
      };
    try {
      const confirmed = await call('/api/confirm', { ticket: data.ticket, allow: true });
      return { kind: 'confirmed', reply: String(confirmed.reply || 'Done.'), exitCode: 0 };
    } catch (e) {
      return { kind: 'error', message: e.message || 'Confirmation failed.', exitCode: 1 };
    }
  }
  return { kind: 'reply', reply: String(data.reply || ''), exitCode: 0 };
}
