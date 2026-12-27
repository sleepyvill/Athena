// Hashtag extraction for captures: #tag tokens outside URLs, letters required, lowercased.
const TAG = /(?:^|\s)#([\p{L}\p{N}_-]{1,24})/gu;

export function extractHashtags(text, { limit = 8 } = {}) {
  const stripped = String(text || '').replace(/https?:\/\/\S+/gi, ' ');
  const out = [];
  for (const m of stripped.matchAll(TAG)) {
    const tag = m[1].toLowerCase().replace(/^[-_]+|[-_]+$/g, '');
    if (!tag || !/[\p{L}]/u.test(tag)) continue;
    if (!out.includes(tag)) out.push(tag);
    if (out.length >= limit) break;
  }
  return out;
}

export function mergeTags(existing = '', extra = [], { limit = 12 } = {}) {
  const out = [];
  const push = (tag) => {
    const clean = String(tag || '').trim().toLowerCase().replace(/^#+/, '').slice(0, 24);
    if (clean && !out.includes(clean) && out.length < limit) out.push(clean);
  };
  for (const t of String(existing || '').split(',')) push(t);
  for (const t of extra || []) push(t);
  return out.join(',');
}
