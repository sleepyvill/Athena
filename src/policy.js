// Policy Desk helpers: phrase checks, receipt composition and the unverified-claim filter.
export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function phraseMatches(said, phrase) {
  const want = tokenize(phrase);
  if (want.length < 2) return false;
  const heard = new Set(tokenize(said));
  return want.every((t) => heard.has(t));
}

export function composeReply(receipts) {
  if (!Array.isArray(receipts) || !receipts.length) return 'Nothing was changed.';
  const done = receipts.filter((r) => r.ok);
  const failed = receipts.filter((r) => !r.ok);
  const parts = [];
  if (done.length)
    parts.push(
      'Done: ' +
        done.map((r) => r.label + (r.detail ? ': ' + r.detail : '')).join(', ') +
        '.'
    );
  if (failed.length) parts.push('Not done: ' + failed.map((r) => r.label).join(', ') + '.');
  return parts.join(' ');
}

const claimVerbs =
  /\b(?:opened|launched|turned\s+(?:on|off)|switched\s+(?:on|off)|set\s+(?:the\s+)?(?:volume|brightness|timer|reminder)|played|paused|skipped|added|created|removed|deleted|closed|started|stopped|sent|saved|marked|completed|typed|ran)\b/i;
const negation =
  /\b(?:can't|cannot|couldn't|didn't|don't|won't|wouldn't|not|unable|no|never|nothing|unverified)\b|\?/i;

// A reply may only assert an action was performed when this turn produced an ok receipt.
export function claimFilter(reply, receipts) {
  if (typeof reply !== 'string' || !reply.trim()) return reply;
  if (Array.isArray(receipts) && receipts.some((r) => r.ok)) return reply;
  const firstPerson = /\b(?:I(?:'ve| have| just| already)?|Done[:.,]?|Sure[,!]?|Alright[,!]?)\b[^.!?\n]{0,40}/i;
  const sentences = reply.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    if (!claimVerbs.test(sentence) || negation.test(sentence)) continue;
    const m = sentence.match(claimVerbs);
    const before = sentence.slice(0, m.index);
    if (firstPerson.test(before) || /^done\b/i.test(sentence)) {
      return "I didn't carry that out — nothing was changed.";
    }
  }
  return reply;
}
