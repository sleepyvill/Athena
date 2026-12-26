#!/usr/bin/env node
// language: JavaScript, file: scripts/dictate.js, runtime: Node >= 22
// One-key dictation: record a sentence, transcribe on the Athena host, type into the focused window.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, unlinkSync, accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanDictation } from '../src/dictate.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const local = join(root, '.local');
const origin = 'http://127.0.0.1:' + (process.env.ATHENA_PORT || 47831);
const lockFile = join(local, 'dictate.lock');

function notify(message) {
  try {
    const child = spawn('notify-send', ['--app-name=Athena', 'Athena dictation', message], {
      stdio: 'ignore',
      detached: true
    });
    child.unref();
  } catch {}
  console.error(message);
}

function hasTool(name) {
  for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {}
  }
  return false;
}

function acquireLock() {
  try {
    const old = Number(readFileSync(lockFile, 'utf8'));
    if (old && old !== process.pid) {
      try {
        process.kill(old, 0);
        process.kill(old, 'SIGTERM');
        notify('Cancelled previous dictation.');
      } catch {}
    }
  } catch {}
  writeFileSync(lockFile, String(process.pid), { mode: 0o600 });
}

function releaseLock() {
  try {
    if (Number(readFileSync(lockFile, 'utf8')) === process.pid) unlinkSync(lockFile);
  } catch {}
}

async function post(path, body, type) {
  const headers = { 'x-athena': '1', Origin: origin, Authorization: 'Bearer ' + key };
  if (type) headers['Content-Type'] = type;
  const r = await fetch(origin + '/api/' + path, { method: 'POST', headers, body });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(data.error || 'Athena returned ' + r.status);
  return data;
}

let key;
try {
  key = readFileSync(join(local, 'owner.key'), 'utf8').trim();
} catch {
  console.error('Athena owner key not found. Start Athena on this PC first.');
  process.exit(1);
}

acquireLock();
let recorder;
let stopped = false;
const cleanup = () => {
  stopped = true;
  try {
    recorder?.kill('SIGTERM');
  } catch {}
  releaseLock();
};
process.once('SIGINT', () => {
  cleanup();
  process.exit(130);
});
process.once('SIGTERM', () => {
  cleanup();
  process.exit(143);
});

const recorderName = hasTool('parecord') ? 'parecord' : hasTool('arecord') ? 'arecord' : null;
if (!recorderName) {
  releaseLock();
  notify('Install parecord or arecord to dictate.');
  process.exit(1);
}
const args =
  recorderName === 'parecord'
    ? ['--format=s16le', '--rate=16000', '--channels=1', '--raw']
    : ['-q', '-t', 'raw', '-f', 'S16_LE', '-r', '16000', '-c', '1'];
const maxMs = Number(process.env.ATHENA_DICTATE_MAX || 20) * 1000;
const silenceMs = Number(process.env.ATHENA_DICTATE_SILENCE || 1200);
const started = Date.now();
let speech = false;
let silenceSince = 0;
let bytes = 0;

recorder = spawn(recorderName, args, { stdio: ['ignore', 'pipe', 'ignore'] });
const chunks = [];
let pending = Buffer.alloc(0);

recorder.stdout.on('data', (chunk) => {
  chunks.push(chunk);
  bytes += chunk.length;
  pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
  const frameBytes = 640; // 20 ms of 16 kHz s16le mono
  while (pending.length >= frameBytes) {
    const frame = pending.subarray(0, frameBytes);
    pending = pending.subarray(frameBytes);
    let sum = 0;
    for (let i = 0; i < frame.length; i += 2) {
      const s = frame.readInt16LE(i);
      sum += s * s;
    }
    const rms = Math.sqrt(sum / (frame.length / 2));
    const now = Date.now();
    if (rms > 320) {
      speech = true;
      silenceSince = 0;
    } else if (speech) {
      if (!silenceSince) silenceSince = now;
      if (now - silenceSince >= silenceMs) recorder.kill('SIGTERM');
    }
    if (now - started >= maxMs) recorder.kill('SIGTERM');
  }
});

recorder.on('error', () => {
  releaseLock();
  notify('Could not start the recorder.');
  process.exit(1);
});

recorder.on('close', async () => {
  if (stopped) return;
  try {
    const raw = Buffer.concat(chunks);
    if (!speech || raw.length < 4000) {
      notify('Heard nothing to type.');
      return;
    }
    const { text } = await post('listen', raw, 'application/octet-stream');
    const clean = cleanDictation(text || '');
    if (clean.length < 2) {
      notify('Heard nothing to type.');
      return;
    }
    const result = await post('dictate', JSON.stringify({ action: 'insert', text: clean }), 'application/json');
    if (result.method === 'copied') notify('Copied — press Ctrl+V.');
  } catch (e) {
    notify(e.message || 'Dictation failed.');
  } finally {
    releaseLock();
  }
});
