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

export class SnapshotError extends Error {}

function snapshotBool(p, key, fallback) {
  const value = p[key] === undefined ? fallback : p[key];
  if (typeof value !== 'boolean') throw new SnapshotError('Snapshot profile option “' + key + '” is invalid.');
  return value;
}

export function validateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new SnapshotError('That file is not a settings snapshot.');
  }
  if (snapshot.schema !== SNAPSHOT_SCHEMA || snapshot.version !== SNAPSHOT_VERSION) {
    throw new SnapshotError('Unsupported settings snapshot file.');
  }
  const p = snapshot.profile;
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    throw new SnapshotError('Snapshot is missing profile preferences.');
  }
  const name = p.name === undefined ? '' : p.name;
  if (typeof name !== 'string' || name.length > 36) throw new SnapshotError('Snapshot profile name is invalid.');
  const voice = p.voice === undefined ? 3 : p.voice;
  if (![1, 2, 3, 20].includes(voice)) throw new SnapshotError('Snapshot profile voice is invalid.');
  const speed = p.speed === undefined ? 1 : p.speed;
  if (!Number.isFinite(speed) || speed < 0.8 || speed > 1.25) throw new SnapshotError('Snapshot profile speed is invalid.');
  const minutes = p.minutes === undefined ? 60 : p.minutes;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 480) {
    throw new SnapshotError('Snapshot break interval is invalid.');
  }
  const games = p.games === undefined ? '' : p.games;
  if (typeof games !== 'string' || games.length >= 500) throw new SnapshotError('Snapshot games list is invalid.');
  const timelineDays = p.timelineDays === undefined ? 0 : p.timelineDays;
  if (!Number.isInteger(timelineDays) || timelineDays < 0 || timelineDays > 90) {
    throw new SnapshotError('Snapshot timeline retention is invalid.');
  }
  const briefAt = p.briefAt === undefined ? '' : p.briefAt;
  if (typeof briefAt !== 'string' || !/^(?:$|(?:[01]\d|2[0-3]):[0-5]\d)$/.test(briefAt)) {
    throw new SnapshotError('Snapshot brief time is invalid.');
  }
  const profile = {
    name: name.trim(),
    voice,
    speed,
    minutes,
    games,
    breaks: snapshotBool(p, 'breaks', true),
    gamesOnly: snapshotBool(p, 'gamesOnly', false),
    pallasReactions: snapshotBool(p, 'pallasReactions', false),
    clipboardHistory: snapshotBool(p, 'clipboardHistory', false),
    screenTimeline: snapshotBool(p, 'screenTimeline', false),
    ambientCapture: snapshotBool(p, 'ambientCapture', false),
    almanac: snapshotBool(p, 'almanac', false),
    timelineDays,
    briefAt
  };

  const rawAliases = snapshot.aliases === undefined ? [] : snapshot.aliases;
  if (!Array.isArray(rawAliases) || rawAliases.length > 100) {
    throw new SnapshotError('Snapshot aliases must be a list of at most 100 entries.');
  }
  const aliasSeen = new Set();
  const aliases = [];
  for (const entry of rawAliases) {
    if (!entry || typeof entry !== 'object' || typeof entry.from !== 'string' || typeof entry.to !== 'string') {
      throw new SnapshotError('Snapshot alias entry is invalid.');
    }
    const from = entry.from.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 80);
    const to = entry.to.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (from.length < 2 || !to || from === to.toLowerCase()) {
      throw new SnapshotError('Snapshot alias entry is invalid.');
    }
    if (aliasSeen.has(from)) throw new SnapshotError('Snapshot has duplicate aliases.');
    aliasSeen.add(from);
    aliases.push({ from, to });
  }

  const rawWatchwords = snapshot.watchwords === undefined ? [] : snapshot.watchwords;
  if (!Array.isArray(rawWatchwords) || rawWatchwords.length > 20) {
    throw new SnapshotError('Snapshot watchwords must be a list of at most 20 words.');
  }
  const wordSeen = new Set();
  const watchwords = [];
  for (const entry of rawWatchwords) {
    if (typeof entry !== 'string') throw new SnapshotError('Snapshot watchword entry is invalid.');
    const word = entry.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
    if (word.length < 2) throw new SnapshotError('Snapshot watchword entry is invalid.');
    if (wordSeen.has(word)) throw new SnapshotError('Snapshot has duplicate watchwords.');
    wordSeen.add(word);
    watchwords.push(word);
  }

  const rawPerms = snapshot.skillPermissions === undefined ? {} : snapshot.skillPermissions;
  if (!rawPerms || typeof rawPerms !== 'object' || Array.isArray(rawPerms)) {
    throw new SnapshotError('Snapshot skill permissions are invalid.');
  }
  const permEntries = Object.entries(rawPerms);
  if (permEntries.length > 200) throw new SnapshotError('Too many skill permission entries in snapshot.');
  const skillPermissions = {};
  for (const [slug, mode] of permEntries) {
    if (typeof slug !== 'string' || slug.length < 1 || slug.length > 80 || (mode !== 'ask' && mode !== 'off')) {
      throw new SnapshotError('Snapshot skill permissions are invalid.');
    }
    skillPermissions[slug] = mode;
  }

  return {
    profile,
    aliases,
    watchwords,
    skillPermissions,
    counts: {
      aliases: aliases.length,
      watchwords: watchwords.length,
      skillPermissions: Object.keys(skillPermissions).length,
      profileFields: Object.keys(profile).length
    }
  };
}
