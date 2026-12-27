// Read-only self-check report: allowlisted counts, booleans and friendly warnings only.
// Never include file paths, keys, tokens, URLs or user content.
export function buildSelfCheck({ engines = {}, counts = {}, features = {}, clock = () => new Date() } = {}) {
  const eng = {
    chat: engines.chat === true,
    hearing: engines.hearing === true,
    speech: engines.speech === true,
    vision: engines.vision === true,
    wake: engines.wake === true,
    parakeet: engines.parakeet === true
  };
  const cleanCounts = {};
  for (const [key, value] of Object.entries(counts || {})) {
    const n = Number(value);
    cleanCounts[key] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }
  const cleanFeatures = {};
  for (const [key, value] of Object.entries(features || {})) {
    if (typeof value === 'boolean' || typeof value === 'string') cleanFeatures[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) cleanFeatures[key] = value;
    else cleanFeatures[key] = Boolean(value);
  }
  const checks = [
    { id: 'chat', ok: eng.chat, label: 'Local chat model' },
    { id: 'hearing', ok: eng.hearing, label: 'Speech recognition' },
    { id: 'speech', ok: eng.speech, label: 'Speech synthesis' },
    { id: 'vision', ok: eng.vision, label: 'Vision model' },
    { id: 'wake', ok: eng.wake, label: 'Wake word' },
    { id: 'feeds', ok: !(cleanCounts.feedErrors > 0), label: 'Feeds' }
  ];
  const warnings = [];
  if (!eng.chat) warnings.push('Local chat model is missing — run npm run setup on the host.');
  if (!eng.hearing) warnings.push('Local speech recognition is missing — run npm run setup on the host.');
  if (!eng.speech) warnings.push('Local speech synthesis is missing — run npm run setup on the host.');
  if (cleanCounts.feedErrors > 0) {
    warnings.push(
      cleanCounts.feedErrors + ' feed' + (cleanCounts.feedErrors === 1 ? '' : 's') + ' last refresh failed.'
    );
  }
  const when = clock();
  const checkedAt = (when instanceof Date ? when : new Date(when)).toISOString();
  return {
    ok: warnings.length === 0,
    checkedAt,
    engines: eng,
    counts: cleanCounts,
    features: cleanFeatures,
    checks,
    warnings
  };
}

export function formatSelfCheck(report) {
  if (!report || typeof report !== 'object') return 'Self-check is unavailable.';
  const checks = Array.isArray(report.checks) ? report.checks : [];
  const ready = checks.filter((c) => c && c.ok === true).length;
  const counts = report.counts || {};
  const inbox = Number.isFinite(Number(counts.inbox)) ? Number(counts.inbox) : 0;
  const memories = Number.isFinite(Number(counts.memories)) ? Number(counts.memories) : 0;
  const warnings = Array.isArray(report.warnings) ? report.warnings.filter((w) => typeof w === 'string') : [];
  return (
    'Self-check: ' +
    ready +
    ' of ' +
    checks.length +
    ' checks ready. ' +
    (warnings.length ? warnings.slice(0, 3).join(' ') : 'Nothing needs attention.') +
    ' Inbox ' +
    inbox +
    ', memories ' +
    memories +
    '.'
  ).slice(0, 600);
}
