import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, renameSync, unlinkSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { root, data, hasVision } from './paths.js';
import { randomUUID } from 'node:crypto';
import { check, InputError } from './devices.js';
import { createScenes } from './scenes.js';
import { describe } from './vision.js';

const script = join(root, 'src', 'desktop_capture.py');
export function supportsDesktopCapture() {
  return (
    process.platform === 'linux' &&
    hasVision() &&
    spawnSync('python3', [script, '--check'], { stdio: 'ignore', timeout: 4500 }).status === 0
  );
}

// This process is owned by the PC host, independent of any web session.
// Frames travel over an anonymous pipe and never enter the synced profile.
export function createAlways({
  directory = data,
  startHelper = () => spawn('python3', ['-u', script], { stdio: ['pipe', 'pipe', 'ignore'] }),
  observe,
  endObservation,
  analyze = describe
} = {}) {
  const file = join(directory, 'desktop-vision.json');
  const scenes = createScenes(analyze);
  let child,
    sources = {},
    error = '',
    restoreToken = '';
  const current = () => scenes.latest('desktop');
  const status = () => ({
    running: Boolean(child),
    sources: { ...sources },
    captions: current(),
    error,
    remembered: existsSync(file)
  });
  function forget() {
    restoreToken = '';
    try {
      if (existsSync(file)) unlinkSync(file);
    } catch {
      error =
        'Could not clear the saved preference. Remove .local/desktop-vision.json before restarting Athena.';
    }
  }
  let capture;
  function snapshot() {
    check(child && !capture && sources.screen === 'on', 'Wait for the shared screen to be ready.');
    return new Promise((resolve, reject) => {
      const key = randomUUID();
      const timer = setTimeout(() => capture?.finish(), 9000);
      capture = {
        key,
        finish(data) {
          clearTimeout(timer);
          capture = null;
          if (data) resolve(Buffer.from(data, 'base64'));
          else reject(new InputError('No screen frame arrived. Check desktop sharing and retry.'));
        }
      };
      child.stdin.write(JSON.stringify({ snapshot: key }) + '\n');
    });
  }
  function stop(remember = false) {
    capture?.finish();
    const previous = child;
    child = null;
    sources = {};
    scenes.clear('desktop');
    endObservation?.('screen');
    endObservation?.('camera');
    error = '';
    if (!remember) forget();
    if (previous) {
      previous.stdin.end();
      previous.kill('SIGTERM');
    }
  }
  function start(resume = false) {
    if (child) return status();
    if (resume) {
      if (!existsSync(file)) return status();
      try {
        const saved = JSON.parse(readFileSync(file, 'utf8'));
        if (saved.enabled !== true || typeof saved.token !== 'string') {
          forget();
          return status();
        }
        restoreToken = saved.token;
      } catch {
        forget();
        return status();
      }
    }
    error = '';
    sources = { screen: 'waiting', camera: 'waiting' };
    const proc = startHelper();
    child = proc;
    const lines = createInterface({ input: proc.stdout });
    function failed() {
      if (child !== proc) return;
      stop();
      error = 'Desktop sharing stopped. Check desktop permissions or use tab sharing.';
    }
    proc.once('error', failed);
    proc.once('exit', failed);
    proc.stdin.on('error', failed);
    proc.stdin.write(JSON.stringify({ token: restoreToken }) + '\n');
    const processing = new Set();
    lines.on('line', async (line) => {
      if (child !== proc) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return failed();
      }
      if (msg.event === 'stop') {
        stop();
        return;
      }
      if (msg.event === 'snapshot') {
        if (capture && msg.key === capture.key && sources.screen === 'on') capture.finish(msg.jpeg);
        return;
      }
      const source = msg.source;
      if (!['camera', 'screen'].includes(source)) return;
      if (msg.event === 'status') {
        if (!['on', 'waiting', 'unavailable', 'denied', 'ended'].includes(msg.state)) return;
        sources[source] = msg.state;
        if (msg.state !== 'on') {
          if (source === 'screen') capture?.finish();
          scenes.clear('desktop', source);
          endObservation?.(source);
          if (msg.state !== 'waiting') forget();
        }
        if (source === 'screen' && msg.state === 'on') restoreToken = msg.token || '';
        if (sources.screen === 'on' && sources.camera === 'on') {
          // Remember only after the desktop granted both requests.
          try {
            writeFileSync(file + '.new', JSON.stringify({ enabled: true, token: restoreToken }), {
              mode: 0o600
            });
            renameSync(file + '.new', file);
          } catch {
            error = 'Could not save the desktop sharing preference.';
          }
        }
      }
      if (msg.event !== 'frame' || sources[source] !== 'on' || processing.has(source)) return;
      processing.add(source);
      try {
        check(typeof msg.jpeg === 'string' && msg.jpeg.length <= 560000);
        const record = observe?.(source);
        const caption = await scenes.sample('desktop', source, Buffer.from(msg.jpeg, 'base64'));
        if (caption && child === proc) record?.(caption);
        if (child === proc && error.startsWith('Frame')) error = '';
      } catch {
        if (child === proc) error = 'Frame analysis interrupted. Retrying automatically.';
      } finally {
        processing.delete(source);
      }
    });
    return status();
  }
  return { start, stop, status, current, snapshot };
}
