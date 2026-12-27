// House status summary across configured Home Assistant devices (read-only status checks).
export function parseStatusReply(name, raw) {
  const text = String(raw || '').trim();
  const prefix = String(name || '').trim() + ' is ';
  if (text.startsWith(prefix)) return text.slice(prefix.length).replace(/\.$/, '').trim();
  const m = text.match(/\bis\s+([^.!?]+)[.!]?$/i);
  return m ? m[1].trim() : '';
}

export function formatHouse(results = []) {
  if (!results.length) return 'No Home Assistant devices are configured.';
  const parts = results.slice(0, 5).map((r) =>
    r.error ? r.name + ' did not answer' : r.state ? r.name + ' is ' + r.state : r.name + ' has no state'
  );
  return 'The house: ' + parts.join('; ') + '.';
}
