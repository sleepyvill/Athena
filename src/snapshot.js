// Settings snapshot export: strict non-secret allowlist of preferences and personalization.
// Never include API keys, tokens, URLs, webhooks, device credentials, sessions, or user content.
export const SNAPSHOT_SCHEMA = 'athena.settings.snapshot';
export const SNAPSHOT_VERSION = 1;

const str = (value, max = 200) => String(value ?? '').slice(0, max);

function bool(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

export function buildSettingsSnapshot({
  db = {},
  aliases,
  groups,
  watchwords,
  skills = [],
  routines = [],
  clock = () => new Date()
} = {}) {
  const p = db.profile || {};
  const now = clock();
  const exportedAt = (now instanceof Date ? now : new Date(now)).toISOString();
  const provider = db.config?.provider === 'local' ? 'local' : str(db.config?.provider, 40) || 'local';
  const skillPermissions = {};
  for (const [slug, mode] of Object.entries(db.skillPermissions || {})) {
    if ((mode === 'ask' || mode === 'off') && typeof slug === 'string' && slug.length <= 80) {
      skillPermissions[slug] = mode;
    }
  }
  const tlDays = Number.isInteger(p.timelineDays) && p.timelineDays >= 0 && p.timelineDays <= 90 ? p.timelineDays : 0;
  return {
    schema: SNAPSHOT_SCHEMA,
    version: SNAPSHOT_VERSION,
    exportedAt,
    profile: {
      name: str(p.name, 36),
      voice: [1, 2, 3, 20].includes(p.voice) ? p.voice : 3,
      speed: Number.isFinite(p.speed) ? p.speed : 1,
      minutes: Number.isInteger(p.minutes) ? p.minutes : 60,
      games: str(p.games, 500),
      breaks: bool(p.breaks, true),
      gamesOnly: bool(p.gamesOnly),
      pallasReactions: bool(p.pallasReactions),
      clipboardHistory: bool(p.clipboardHistory),
      screenTimeline: bool(p.screenTimeline),
      ambientCapture: bool(p.ambientCapture),
      almanac: bool(p.almanac),
      timelineDays: tlDays,
      briefAt: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(p.briefAt || '')) ? p.briefAt : ''
    },
    model: {
      provider,
      model: str(db.config?.model, 120),
      localFallback: db.config?.localFallback === true
    },
    devices: (Array.isArray(db.devices) ? db.devices : [])
      .filter((d) => d && typeof d.name === 'string')
      .slice(0, 100)
      .map((d) => ({ name: str(d.name, 80), type: str(d.type, 20) })),
    aliases: (aliases?.list?.() || [])
      .filter((a) => a && typeof a.from === 'string' && typeof a.to === 'string')
      .slice(0, 200)
      .map((a) => ({ from: str(a.from, 80), to: str(a.to, 160) })),
    groups: (groups?.list?.() || [])
      .filter((g) => g && typeof g.name === 'string')
      .slice(0, 50)
      .map((g) => ({ name: str(g.name, 60), devices: Array.isArray(g.deviceIds) ? g.deviceIds.length : 0 })),
    watchwords: (watchwords?.list?.() || [])
      .filter((w) => w && typeof w.keyword === 'string')
      .slice(0, 50)
      .map((w) => str(w.keyword, 60)),
    skills: skills
      .filter((s) => s && typeof s.slug === 'string')
      .slice(0, 200)
      .map((s) => ({ slug: str(s.slug, 80), name: str(s.name || s.slug, 80), valid: s.valid !== false })),
    skillPermissions,
    routines: routines
      .filter((r) => r && typeof r.name === 'string')
      .slice(0, 100)
      .map((r) => str(r.name, 80))
  };
}
