import { accessSync, constants, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const runFile = promisify(execFile);

export function hasTool(name, env = process.env) {
  if (!name) return false;
  const dirs = (env.PATH || '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {}
  }
  return false;
}

// One shared desktop seam for dictation, skills and reactions. Every reason this
// machine cannot type/read windows is reported here instead of rediscovered per feature.
export function probeDesktop(env = process.env, platform = process.platform) {
  const tools = Object.fromEntries(
    ['wl-copy', 'wl-paste', 'wtype', 'xdotool', 'xclip', 'hyprctl', 'parecord', 'arecord', 'ydotool'].map(
      (t) => [t, hasTool(t, env)]
    )
  );
  const hyprland = Boolean(env.HYPRLAND_INSTANCE_SIGNATURE) || env.XDG_CURRENT_DESKTOP?.includes('Hyprland');
  const session = env.WAYLAND_DISPLAY ? 'wayland' : env.DISPLAY ? 'x11' : platform === 'linux' ? 'unknown' : platform;
  let injection = 'none';
  let injectionNote = '';
  if (platform === 'win32') injection = 'powershell';
  else if (platform === 'darwin') injection = 'osascript';
  else if (tools.wtype) injection = 'wtype';
  else if (tools['xdotool']) injection = 'xdotool';
  else if (hyprland && tools.hyprctl && tools['wl-copy']) injection = 'hyprctl';
  else if (tools['wl-copy'] || tools['xclip']) injection = 'clipboard';
  else injectionNote = 'No text injection backend found. Install wtype or xdotool.';

  const clipboardWrite = tools['wl-copy'] ? 'wl-copy' : tools['xclip'] ? 'xclip' : platform === 'win32' ? 'powershell' : platform === 'darwin' ? 'pbcopy' : null;
  const clipboardRead = tools['wl-paste'] ? 'wl-paste' : tools['xclip'] ? 'xclip' : platform === 'win32' ? 'powershell' : platform === 'darwin' ? 'pbpaste' : null;
  const recording = tools.parecord ? 'parecord' : tools.arecord ? 'arecord' : null;
  return {
    platform,
    session,
    compositor: hyprland ? 'hyprland' : env.XDG_CURRENT_DESKTOP || '',
    tools,
    hyprland,
    activeWindow: platform === 'win32' || platform === 'darwin' || (hyprland && tools.hyprctl) || tools['xdotool'],
    injection,
    injectionNote,
    clipboardWrite,
    clipboardRead,
    recording,
    canInsert: injection !== 'none' && injection !== 'clipboard',
    canDictate: Boolean(recording && clipboardWrite)
  };
}

export function runCommand(program, args, timeout = 7000) {
  return runFile(program, args, { timeout, windowsHide: true }).then((r) => r.stdout);
}

export function writeClipboard(text, caps) {
  if (caps.clipboardWrite === 'wl-copy') return writeStdin('wl-copy', [], text);
  if (caps.clipboardWrite === 'xclip') return writeStdin('xclip', ['-selection', 'clipboard'], text);
  if (caps.clipboardWrite === 'pbcopy') return writeStdin('pbcopy', [], text);
  if (caps.clipboardWrite === 'powershell')
    return runStdin(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -Value ([Console]::In.ReadToEnd())'],
      text
    );
  return Promise.reject(new Error('No clipboard writer available.'));
}

function writeStdin(program, args, text) {
  return runStdin(program, args, text);
}

function runStdin(program, args, text) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    child.once('error', reject);
    child.once('close', (code) => (code === 0 ? resolve() : reject(new Error(program + ' exited ' + code))));
    child.stdin.end(text);
  });
}

export async function readClipboard(caps) {
  if (caps.clipboardRead === 'wl-paste') return runCommand('wl-paste', ['--no-newline']);
  if (caps.clipboardRead === 'xclip') return runCommand('xclip', ['-selection', 'clipboard', '-o']);
  if (caps.clipboardRead === 'pbpaste') return runCommand('pbpaste', []);
  if (caps.clipboardRead === 'powershell')
    return runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Clipboard -Raw']);
  throw new Error('No clipboard reader available.');
}

export async function activeWindowClass(caps) {
  if (caps.platform !== 'linux' || !caps.activeWindow) return '';
  try {
    if (caps.hyprland) {
      const info = JSON.parse(await runCommand('hyprctl', ['-j', 'activewindow'], 2000));
      return String(info.class || info.title || '').toLowerCase();
    }
    const pid = (await runCommand('xdotool', ['getactivewindow', 'getwindowpid'], 2000)).trim();
    if (!/^\d+$/.test(pid)) return '';
    return readFileSync('/proc/' + pid + '/comm', 'utf8').trim().toLowerCase();
  } catch {
    return '';
  }
}
