// Deterministic caption -> face pose mapping for Silent Commentary. No model call here.
const RULES = [
  ['alert', /\b(?:error|failed|failure|crash(?:ed)?|exception|denied|warning|alert|red (?:box|screen)|stack trace|traceback)\b/i],
  ['tilt', /\b(?:chart|graph|table|spreadsheet|plot|diagram|map|calendar|timeline)\b/i],
  ['squint', /\b(?:code|terminal|console|editor|command line|programming|debugging|text editor|typing)\b/i],
  ['amused', /\b(?:video|movie|game|animation|cartoon|meme|photo|playing|funny|cat|dog)\b/i],
  ['slowBlink', /\b(?:document|article|pdf|book|reading|paragraph|essay|notes)\b/i],
  ['rest', /\b(?:blank|idle|empty|desktop|nothing)\b/i]
];

export function poseFor(caption) {
  const text = String(caption || '');
  if (!text) return null;
  for (const [pose, re] of RULES) if (re.test(text)) return pose;
  return null;
}

export function createReactions({ profile = () => ({}), clock = () => Date.now() } = {}) {
  let last = 0;
  let recent = [];
  function maybe(caption) {
    const p = profile();
    if (p.pallasReactions !== true) return null;
    const pose = poseFor(caption);
    if (!pose || pose === 'rest') return null;
    const now = clock();
    recent = recent.filter((t) => now - t < 60000);
    const gap = p.pallasReactionGapMs ?? 15000;
    if (now - last < gap) return null;
    if (recent.length >= 2) return null;
    last = now;
    recent.push(now);
    return pose;
  }
  return { maybe, reset: () => { last = 0; recent = []; } };
}
