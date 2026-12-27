// Vault export: mirror Athena's local notes into an Obsidian-compatible Markdown folder.
// Writes only under <vault>/Athena/, never deletes, uses atomic temp-file renames.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const MAX_CAPTURES = 300;

export function slug(text, max = 48) {
  return (
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'note'
  );
}

const yaml = (value) => JSON.stringify(String(value ?? ''));
function frontmatter(fields) {
  const lines = Object.entries(fields)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => (Array.isArray(v) ? k + ': [' + v.map(yaml).join(', ') + ']' : k + ': ' + yaml(v)));
  return '---\n' + lines.join('\n') + '\n---\n\n';
}

function isoDay(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

export function resolveVaultPath(input) {
  const raw = String(input || '').trim();
  if (!raw) throw new Error('Enter a vault folder path.');
  if (raw.length > 300) throw new Error('Vault path is too long.');
  const expanded = raw.startsWith('~') ? join(homedir(), raw.slice(1)) : raw;
  const full = resolve(expanded);
  let info;
  try {
    info = statSync(full);
  } catch {
    throw new Error('That vault folder does not exist. Create it first.');
  }
  if (!info.isDirectory()) throw new Error('That vault path is not a folder.');
  return full;
}

export function exportVault({ vaultPath, db, capture, journal, clock = () => new Date() } = {}) {
  const root = resolveVaultPath(vaultPath);
  const base = join(root, 'Athena');
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const files = [];
  const write = (rel, content) => {
    const target = resolve(base, rel);
    if (!target.startsWith(base + sep)) throw new Error('Refusing to write outside the vault folder.');
    mkdirSync(join(target, '..'), { recursive: true, mode: 0o700 });
    writeFileSync(target + '.tmp', content, { mode: 0o600 });
    renameSync(target + '.tmp', target);
    files.push(rel.split(sep).join('/'));
  };
  const now = clock();
  const stamp = isoDay(+now);

  // Memories
  const memories = db.memories || [];
  if (memories.length)
    write(
      join('Memories', 'memories.md'),
      frontmatter({ updated: new Date(+now).toISOString(), tags: ['athena', 'memory'] }) +
        '# Memories\n\n' +
        memories.map((m) => '- ' + String(m.text || '').replace(/\s+/g, ' ').trim()).join('\n') +
        '\n'
    );

  // Inbox captures
  if (capture) {
    const rows = capture.exportAll({ space: 'shared' }).slice(-MAX_CAPTURES);
    for (const row of rows) {
      const date = isoDay(row.created);
      const name = date + '-' + slug(row.title, 40) + '-' + String(row.id).slice(0, 8) + '.md';
      const meta = {
        title: row.title || 'Note',
        kind: row.kind || 'note',
        created: new Date(row.created).toISOString(),
        source: row.source || '',
        url: row.url || undefined,
        tags: ['athena', 'inbox', ...(row.tags ? String(row.tags).split(',').map((t) => t.trim()).filter(Boolean) : [])]
      };
      write(
        join('Inbox', name),
        frontmatter(meta) +
          '# ' + (row.title || 'Note') + '\n\n' +
          (row.url ? row.url + '\n\n' : '') +
          String(row.body || '').trim() +
          '\n'
      );
    }
  }

  // Journal + habits
  if (journal?.exportAll) {
    const data = journal.exportAll();
    const habits = new Map(data.habits.map((h) => [h.id, h]));
    const byDay = new Map();
    for (const row of data.journal) byDay.set(row.day, { ...row, entries: [] });
    for (const entry of data.habitEntries) {
      if (!byDay.has(entry.day)) byDay.set(entry.day, { day: entry.day, entries: [] });
      byDay.get(entry.day).entries.push(entry);
    }
    for (const row of [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-500)) {
      const lines = [];
      if (row.note) lines.push(String(row.note).trim());
      const habitLines = (row.entries || [])
        .map((e) => {
          const h = habits.get(e.habitId || e.habit_id);
          if (!h) return '';
          const done = Number(e.value) >= Number(h.target || 1) ? 'x' : ' ';
          return '- [' + done + '] ' + h.name + (h.unit ? ' (' + e.value + ' ' + h.unit + ')' : '');
        })
        .filter(Boolean);
      if (habitLines.length) lines.push((lines.length ? '\n' : '') + '## Habits\n' + habitLines.join('\n'));
      write(
        join('Journal', row.day + '.md'),
        frontmatter({
          date: row.day,
          mood: row.mood ?? undefined,
          energy: row.energy ?? undefined,
          tags: ['athena', 'journal']
        }) +
          '# ' + row.day + '\n\n' +
          lines.join('\n') +
          '\n'
      );
    }
    for (const review of data.reviews || []) {
      write(
        join('Journal', 'reviews', (review.week || 'review') + '.md'),
        frontmatter({ week: review.week, tags: ['athena', 'review'] }) +
          '# Weekly review · ' + review.week + '\n\n' +
          String(review.body || '').trim() +
          '\n'
      );
    }
  }

  // Notebook pages (dreams)
  for (const entry of (db.dreams?.entries || []).slice(-60)) {
    write(
      join('Notebook', (entry.date || isoDay(entry.writtenAt || Date.now())) + '.md'),
      frontmatter({ date: entry.date, written: new Date(entry.writtenAt || Date.now()).toISOString(), tags: ['athena', 'notebook'] }) +
        '# Pallas’s notebook · ' + entry.date + '\n\n' +
        String(entry.text || '').trim() +
        '\n'
    );
  }

  // Weekly letters
  for (const letter of (db.letters?.entries || []).slice(-52)) {
    write(
      join('Letters', (letter.week || 'letter') + '.md'),
      frontmatter({ week: letter.week, written: new Date(letter.writtenAt || Date.now()).toISOString(), tags: ['athena', 'letter'] }) +
        '# Pallas’s letter · week of ' + letter.week + '\n\n' +
        String(letter.text || '').trim() +
        '\n'
    );
  }

  // Memory search notes from skill lanes
  for (const [lane, notes] of Object.entries(db.skillNotes || {})) {
    if (!notes?.length) continue;
    write(
      join('Skills', slug(lane, 40) + '.md'),
      frontmatter({ updated: new Date(+now).toISOString(), tags: ['athena', 'skill', slug(lane, 30)] }) +
        '# Skill notes · ' + lane + '\n\n' +
        notes.map((n) => '- ' + new Date(n.at || Date.now()).toISOString() + ' — ' + String(n.text || '').replace(/\s+/g, ' ')).join('\n') +
        '\n'
    );
  }

  return { dir: base, count: files.length, files, exportedAt: new Date(+now).toISOString(), day: stamp };
}

export function createVault({ dir, db, capture, journal, clock = () => new Date() } = {}) {
  const file = join(dir, 'vault.json');
  const load = () => {
    if (!existsSync(file)) return { path: '', auto: false, lastAutoDay: '', lastExport: '', lastCount: 0 };
    try {
      const value = JSON.parse(readFileSync(file, 'utf8'));
      return {
        path: typeof value.path === 'string' ? value.path : '',
        auto: value.auto === true,
        lastAutoDay: typeof value.lastAutoDay === 'string' ? value.lastAutoDay : '',
        lastExport: typeof value.lastExport === 'string' ? value.lastExport : '',
        lastCount: Number.isInteger(value.lastCount) && value.lastCount >= 0 ? value.lastCount : 0
      };
    } catch {
      return { path: '', auto: false, lastAutoDay: '', lastExport: '', lastCount: 0 };
    }
  };
  let config = load();
  const save = () => {
    writeFileSync(file + '.tmp', JSON.stringify(config, null, 2), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  };
  const dayKey = (date) => {
    const p = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + p(date.getMonth() + 1) + '-' + p(date.getDate());
  };
  return {
    getPath: () => config.path,
    isAuto: () => config.auto === true,
    status: () => ({
      configured: Boolean(config.path),
      auto: config.auto === true,
      lastExport: config.lastExport || '',
      lastCount: Number.isInteger(config.lastCount) && config.lastCount >= 0 ? config.lastCount : 0
    }),
    setPath(input) {
      config.path = resolveVaultPath(input);
      save();
      return config.path;
    },
    setAuto(enabled) {
      if (!config.path) throw new Error('Set a vault folder path first.');
      config.auto = enabled === true;
      save();
      return config.auto;
    },
    exportNow() {
      if (!config.path) throw new Error('Set a vault folder path first.');
      const result = exportVault({ vaultPath: config.path, db, capture: capture ? capture() : undefined, journal, clock });
      config.lastExport = result.exportedAt || new Date(+(clock ? clock() : new Date())).toISOString();
      config.lastCount = Number(result.count) || 0;
      save();
      return result;
    },
    autoMirror(now = clock()) {
      const date = now instanceof Date ? now : new Date(now);
      if (!config.auto || !config.path) return { ran: false };
      if (!existsSync(config.path)) return { ran: false, error: 'Vault folder is no longer available.' };
      const day = dayKey(date);
      if (config.lastAutoDay === day) return { ran: false };
      try {
        const result = exportVault({ vaultPath: config.path, db, capture: capture ? capture() : undefined, journal, clock: () => date });
        config.lastAutoDay = day;
        config.lastExport = result.exportedAt || date.toISOString();
        config.lastCount = Number(result.count) || 0;
        save();
        return { ran: true, ...result };
      } catch (e) {
        return { ran: false, error: e.message || 'Vault auto export failed.' };
      }
    }
  };
}
