// Home Assistant entity discovery: read-only one-shot /api/states lookup for lights/switches.
const DOMAINS = new Set(['light', 'switch', 'input_boolean']);
const MAX_ENTITIES = 1000;
const MAX_RESPONSE = 2 * 1024 * 1024;

export function validateHaUrl(raw) {
  const value = String(raw || '').trim();
  if (!value || value.length > 300) throw new Error('Enter your Home Assistant URL.');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Enter a valid Home Assistant URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Home Assistant URL must be http(s) without credentials.');
  return url.origin + url.pathname.replace(/\/+$/, '');
}

export async function discoverEntities({ url, token, fetchImpl = (...a) => fetch(...a) } = {}) {
  const base = validateHaUrl(url);
  const secret = String(token || '').trim();
  if (!secret || secret.length > 500) throw new Error('Enter a Home Assistant long-lived token.');
  let response;
  try {
    response = await fetchImpl(base + '/api/states', {
      headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    throw new Error('Could not reach Home Assistant.');
  }
  if (!response.ok) throw new Error('Home Assistant returned ' + response.status + '. Check the URL and token.');
  const text = await response.text();
  if (text.length > MAX_RESPONSE) throw new Error('Home Assistant state list is too large.');
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    throw new Error('Home Assistant returned invalid JSON.');
  }
  if (!Array.isArray(list)) throw new Error('Unexpected Home Assistant response.');
  const out = [];
  for (const row of list.slice(0, MAX_ENTITIES)) {
    const entity = String(row?.entity_id || '');
    const domain = entity.split('.')[0];
    if (!DOMAINS.has(domain)) continue;
    const name = String(row?.attributes?.friendly_name || entity).trim().slice(0, 80);
    out.push({
      entity_id: entity.slice(0, 120),
      name: name || entity,
      domain,
      state: String(row?.state ?? '').slice(0, 40)
    });
    if (out.length >= 500) break;
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}
