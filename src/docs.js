// Import local text notes (Markdown/plain) into the Capture Inbox for full-text search.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, extname, basename, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

const EXTS = new Set(['.md', '.markdown', '.txt', '.org']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.local', '.cache', 'dist', 'build', '.venv']);

function titleFor(file, text) {
  const heading = text.match(/^\s*#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return heading.slice(0, 160);
  const first = text.split('\n').map((l) => l.trim()).find(Boolean);
  if (first) return first.slice(0, 160);
  return basename(file, extname(file));
}

export async function ingestFolder(folderPath, { capture, space = 'shared', maxFiles = 200, maxBytes = 512 * 1024 } = {}) {
  if (!capture) throw new Error('Capture store is not available.');
  const raw = String(folderPath || '').trim();
  if (!raw) throw new Error('Enter a folder path.');
  const folder = resolve(raw.startsWith('~') ? join(homedir(), raw.slice(1)) : raw);
  let info;
  try {
    info = await stat(folder);
  } catch {
    throw new Error('That folder does not exist.');
  }
  if (!info.isDirectory()) throw new Error('That path is not a folder.');
  const existing = new Map();
  for (const row of capture.exportAll({ space })) existing.set(row.hash, row.id);
  const report = { imported: 0, skipped: 0, duplicates: 0, files: [] };
  const queue = [{ dir: folder, depth: 0 }];
  while (queue.length && report.imported < maxFiles) {
    const { dir, depth } = queue.shift();
    let entries = [];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (report.imported >= maxFiles) break;
      if (entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 6 && !SKIP_DIRS.has(entry.name)) queue.push({ dir: full, depth: depth + 1 });
        continue;
      }
      if (!EXTS.has(extname(entry.name).toLowerCase())) continue;
      let size = 0;
      try {
        size = (await stat(full)).size;
      } catch {
        continue;
      }
      if (!size || size > maxBytes) {
        report.skipped++;
        continue;
      }
      let text = '';
      try {
        text = (await readFile(full, 'utf8')).replace(/\u0000/g, '').trim();
      } catch {
        report.skipped++;
        continue;
      }
      if (!text) {
        report.skipped++;
        continue;
      }
      const title = titleFor(full, text);
      const body = text.slice(0, 60000);
      const hash = createHash('sha256').update([title, body, ''].join('\n')).digest('hex');
      if (existing.has(hash)) {
        report.duplicates++;
        continue;
      }
      const item = capture.add({ space, kind: 'note', title, body, tags: 'import', source: 'docs' });
      existing.set(hash, item.id);
      report.imported++;
      if (report.files.length < 30) report.files.push(title);
    }
  }
  return report;
}
