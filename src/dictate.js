import {
  probeDesktop,
  runCommand,
  writeClipboard as systemWriteClipboard,
  readClipboard as systemReadClipboard
} from './desktop-capability.js';
import { setTimeout as sleep } from 'node:timers/promises';

export function cleanDictation(text) {
  if (typeof text !== 'string') return '';
  let out = text
    .replace(/\b(?:um+|uh+|erm+|hmm+)\b[,.]?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Spoken punctuation: terminal markers only at end, comma anywhere as a standalone word,
  // new line/paragraph as breaks. Literal words like “the period is long” stay untouched.
  out = out
    .replace(/\s+(?:new paragraph)\b/gi, '\n\n')
    .replace(/\s+(?:new line|newline)\b/gi, '\n')
    .replace(/\s+(?:full stop|period)\s*$/i, '.')
    .replace(/\s+(?:question mark)\s*$/i, '?')
    .replace(/\s+(?:exclamation mark|exclamation point)\s*$/i, '!')
    .replace(/\s+(?:comma)\b/gi, ',');
  out = out
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/^[,;:\s]+/, '')
    .replace(/\s+([,.?!])/g, '$1')
    .replace(/^[a-z]/, (c) => c.toUpperCase());
  out = out.replace(/([.!?]\s+|\n+)([a-z])/g, (_m, p, c) => p + c.toUpperCase()).trim();
  return out;
}

export function sanitizeInsert(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim();
}

export function dictationCapabilities(env = process.env, platform = process.platform) {
  return probeDesktop(env, platform);
}

// Types text into whatever window currently holds focus. Text is passed as argv or
// stdin, never shell-interpolated. Returns how the text reached the target.
export async function insertText(text, options = {}) {
  const caps = options.caps || probeDesktop();
  const run = options.run || runCommand;
  const writeClip = options.writeClipboard || ((value) => systemWriteClipboard(value, caps));
  const readClip = options.readClipboard || (() => systemReadClipboard(caps));
  const wait = options.sleep || sleep;
  const clean = sanitizeInsert(text);
  if (!clean) throw new Error('Nothing to type.');
  if (clean.length > 2000) throw new Error('Dictation can type up to 2,000 characters.');

  if (caps.platform === 'win32') {
    await writeClip(clean);
    await run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "Add-Type -AssemblyName System.Windows.Forms; Start-Sleep -Milliseconds 80; [System.Windows.Forms.SendKeys]::SendWait('^v')"
    ]);
    return { method: 'paste', chars: clean.length };
  }
  if (caps.platform === 'darwin') {
    await writeClip(clean);
    await run('osascript', ['-e', 'tell application "System Events" to keystroke "v" using command down']);
    return { method: 'paste', chars: clean.length };
  }
  if (caps.injection === 'wtype') {
    await run('wtype', ['--', clean]);
    return { method: 'type', chars: clean.length };
  }
  if (caps.injection === 'xdotool') {
    await run('xdotool', ['type', '--clearmodifiers', '--delay', '12', '--', clean]);
    return { method: 'type', chars: clean.length };
  }
  if (caps.injection === 'hyprctl') {
    let previous = '';
    try {
      previous = await readClip();
    } catch {}
    await writeClip(clean);
    await run('hyprctl', ['dispatch', 'sendshortcut', 'CTRL,V,activewindow']);
    if (previous && previous !== clean) {
      wait(280)
        .then(() => writeClip(previous))
        .catch(() => {});
    }
    return { method: 'paste', chars: clean.length };
  }
  if (caps.clipboardWrite) {
    await writeClip(clean);
    return { method: 'copied', chars: clean.length };
  }
  throw new Error(caps.injectionNote || 'No text injection backend is available on this desktop.');
}
