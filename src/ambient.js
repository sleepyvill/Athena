// src/ambient.js — opt-in screen keyframe + OCR + caption capture
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  readdirSync
} from 'node:fs';
import { join } from 'node:path';

const MAX_ENTRIES = 200;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const DEDUPE_WINDOW_MS = 10_000;
const SCENE_AVG_DELTA = 1.5;
const OCR_LIMIT = 600;
const TEXT_LIMIT = 900;

const execFileAsync = promisify(execFile);

async function defaultOcr(path) {
  try {
    const { stdout } = await execFileAsync('tesseract', [path, 'stdout', '--psm', '6'], {
      timeout: 6000
    });
    return stdout || '';
  } catch {
    return '';
  }
}

function normalizeOcr(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, OCR_LIMIT)
    .trim();
}

function average(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  return buf.length ? sum / buf.length : 0;
}

export function createAmbient({
  dir,
  snapshot,
  describe,
  ocr,
  onText,
  profile = () => ({}),
  clock = () => new Date(),
  intervalMs = 20000
} = {}) {
  const baseDir = dir || join(process.cwd(), '.local');
  const ambientDir = join(baseDir, 'ambient');
  const indexFile = join(ambientDir, 'index.json');
  const ocrFn = typeof ocr === 'function' ? ocr : defaultOcr;
  const describeFn = typeof describe === 'function' ? describe : async () => '';
  let timer = null;
  let lastStats = null;

  function loadEntries() {
    try {
      const parsed = JSON.parse(readFileSync(indexFile, 'utf8'));
      if (!parsed || !Array.isArray(parsed.entries)) return [];
      return parsed.entries.filter((entry) => entry && typeof entry === 'object' && entry.file);
    } catch {
      return [];
    }
  }

  let entries = loadEntries();

  function saveIndex() {
    mkdirSync(ambientDir, { recursive: true });
    const tmp = indexFile + '.new';
    writeFileSync(tmp, JSON.stringify({ entries }, null, 2), { mode: 0o600 });
    renameSync(tmp, indexFile);
  }

  function removeFile(file) {
    try {
      unlinkSync(join(ambientDir, file));
    } catch {}
  }

  function pruneInMemory() {
    const days = Number(profile()?.timelineDays) || 0;
    const retention = days > 0 ? Math.min(RETENTION_MS, days * 24 * 60 * 60 * 1000) : RETENTION_MS;
    const cutoff = clock().getTime() - retention;
    const kept = [];
    let removed = 0;
    for (const entry of entries) {
      const ts = Date.parse(entry.at);
      if (!Number.isFinite(ts) || ts < cutoff) {
        removeFile(entry.file);
        removed++;
      } else {
        kept.push(entry);
      }
    }
    if (kept.length > MAX_ENTRIES) {
      const drop = kept.length - MAX_ENTRIES;
      for (let i = 0; i < drop; i++) {
        removeFile(kept[i].file);
        removed++;
      }
      kept.splice(0, drop);
    }
    entries = kept;
    return removed;
  }

  function prune() {
    const removed = pruneInMemory();
    if (removed) saveIndex();
    return removed;
  }

  async function previousStats() {
    if (lastStats) return lastStats;
    const last = entries[entries.length - 1];
    if (!last) return null;
    try {
      const buf = readFileSync(join(ambientDir, last.file));
      lastStats = { avg: average(buf), length: buf.length };
      return lastStats;
    } catch {
      return null;
    }
  }

  async function tick() {
    if (profile()?.ambientCapture !== true) return null;
    if (typeof snapshot !== 'function') return null;
    let buf;
    try {
      buf = await snapshot();
    } catch {
      return null;
    }
    if (!buf || typeof buf.length !== 'number' || buf.length === 0) return null;
    if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);

    const now = clock();
    const at = now.toISOString();
    const nowMs = now.getTime();
    const hash = createHash('sha256').update(buf).digest('hex');
    const last = entries[entries.length - 1];
    if (last) {
      if (last.hash === hash) return null;
      const lastMs = Date.parse(last.at);
      if (Number.isFinite(lastMs) && nowMs - lastMs < DEDUPE_WINDOW_MS) return null;
      const prev = await previousStats();
      if (prev) {
        const overlap =
          Math.min(prev.length, buf.length) / Math.max(prev.length, buf.length);
        const avg = average(buf);
        if (overlap > 0.5 && Math.abs(avg - prev.avg) < SCENE_AVG_DELTA) return null;
      }
    }

    const short = randomBytes(3).toString('hex');
    const stamp = at.replace(/[:.]/g, '-');
    const file = `frame-${stamp}-${short}.jpg`;
    const filePath = join(ambientDir, file);
    try {
      mkdirSync(ambientDir, { recursive: true });
      writeFileSync(filePath, buf, { mode: 0o600 });
    } catch {
      return null;
    }

    let caption = '';
    try {
      caption = String((await describeFn(buf, 'screen')) ?? '').trim();
    } catch {
      caption = '';
    }

    let ocrText = '';
    try {
      ocrText = normalizeOcr(await ocrFn(filePath));
    } catch {
      ocrText = '';
    }

    let text = caption;
    if (ocrText && !text.toLowerCase().includes(ocrText.toLowerCase())) {
      text = text ? `${text} · ${ocrText}` : ocrText;
    }
    text = text.slice(0, TEXT_LIMIT).trim();

    const entry = {
      id: `${at}-${short}`,
      at,
      file,
      caption,
      ocr: ocrText,
      hash,
      bytes: buf.length
    };
    entries.push(entry);
    pruneInMemory();
    saveIndex();
    lastStats = { avg: average(buf), length: buf.length };

    if (text && typeof onText === 'function') {
      try {
        await onText(text, 'ambient');
      } catch {}
    }
    return entry;
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      tick().catch(() => {});
    }, intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function status() {
    return {
      running: timer !== null,
      count: entries.length,
      lastCapture: entries[entries.length - 1]?.at ?? null,
      dir: ambientDir
    };
  }

  function list({ limit = 20 } = {}) {
    const n = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 20;
    return entries.slice(Math.max(0, entries.length - n)).reverse();
  }

  function search(q, { limit = 10 } = {}) {
    const query = String(q ?? '').trim().toLowerCase();
    if (!query) return [];
    const n = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 10;
    const hits = [];
    for (let i = entries.length - 1; i >= 0 && hits.length < n; i--) {
      const entry = entries[i];
      const hay = `${entry.caption ?? ''}\n${entry.ocr ?? ''}`.toLowerCase();
      if (hay.includes(query)) hits.push(entry);
    }
    return hits;
  }

  function clear() {
    const files = new Set(entries.map((entry) => entry.file));
    try {
      for (const name of readdirSync(ambientDir)) {
        if (/^frame-.*\.jpg$/.test(name)) files.add(name);
      }
    } catch {}
    for (const file of files) removeFile(file);
    entries = [];
    lastStats = null;
    saveIndex();
  }

  return { tick, start, stop, status, list, search, clear, prune };
}
