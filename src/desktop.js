import os from 'node:os';
import path from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const mac = process.platform === 'darwin';
const win = process.platform === 'win32';
const run = async (program, args) =>
  (await runFile(program, args, { timeout: 7000, windowsHide: true })).stdout.trim();
const powershell = (source) =>
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', source]);
const apple = (script) => run('osascript', ['-e', script]);

export function launch(program, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
      shell: false
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export function openTarget(target) {
  return launch(win ? 'explorer.exe' : mac ? 'open' : 'xdg-open', [target]);
}

export function systemStatus() {
  const gb = (n) => (n / 2 ** 30).toFixed(1);
  return `This PC is running ${os.type().replace('Windows_NT', 'Windows')}. It has ${gb(os.freemem())} GB of free memory out of ${gb(os.totalmem())} GB, and it's been up for ${Math.floor(os.uptime() / 3600)} hours.`;
}

const common = {
  calculator: ['calc.exe', 'Calculator', 'gnome-calculator'],
  'text editor': ['notepad.exe', 'TextEdit', 'gnome-text-editor'],
  'file manager': ['explorer.exe', 'Finder', 'xdg-open']
};

export async function appAction(name) {
  if (['browser', 'web browser', 'my browser'].includes(name)) {
    return () => openTarget('https://www.google.com/');
  }
  if (Object.hasOwn(common, name)) {
    const [windows, appleApp, linux] = common[name];
    return () =>
      win
        ? launch(windows, [])
        : mac
          ? launch('open', ['-a', appleApp])
          : name === 'file manager'
            ? openTarget(os.homedir())
            : launch(linux, []);
  }
  if (win) {
    const apps = JSON.parse(await powershell('Get-StartApps | ConvertTo-Json -Compress'));
    const app = apps.find((x) => x.Name.toLowerCase() === name);
    if (app) return () => launch('explorer.exe', ['shell:AppsFolder\\' + app.AppID]);
  } else if (mac) {
    for (const dir of [
      '/Applications',
      '/System/Applications',
      path.join(os.homedir(), 'Applications')
    ]) {
      const app = (await readdir(dir).catch(() => [])).find((x) => x.toLowerCase() === name + '.app');
      if (app) return () => openTarget(path.join(dir, app));
    }
  } else {
    const dirs = [
      process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'),
      ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')
    ];
    for (const base of dirs) {
      const dir = path.join(base, 'applications');
      for (const file of await readdir(dir).catch(() => [])) {
        if (!file.endsWith('.desktop')) continue;
        const entry = path.join(dir, file);
        const content = (await readFile(entry, 'utf8').catch(() => '')).split(/\n\[/)[0];
        if (!/^Type=Application$/m.test(content) || /^(Hidden|NoDisplay)=true$/im.test(content))
          continue;
        if (
          content
            .match(/^Name=(.+)$/m)?.[1]
            .trim()
            .toLowerCase() === name
        ) {
          return () => run('gio', ['launch', entry]);
        }
      }
    }
  }
}

export const folders = ['home', 'downloads', 'documents', 'music', 'pictures', 'videos', 'desktop'];
export function folderPath(name) {
  return name === 'home' ? os.homedir() : path.join(os.homedir(), name[0].toUpperCase() + name.slice(1));
}

export async function listFolder(name) {
  const entries = (await readdir(folderPath(name))).filter((x) => !x.startsWith('.'));
  if (!entries.length) return `I found no visible items in ${name}.`;
  return `I found ${entries.length} items in ${name}. ${entries.slice(0, 8).join(', ').slice(0, 480)}${entries.length > 8 ? ' and more' : ''}.`;
}

// Only fixed keys are translated to native events. No shell, key logging or typed command strings.
const media = {
  'play pause': [179, 'playpause', 'play-pause'],
  'next track': [176, 'next track', 'next'],
  'previous track': [177, 'previous track', 'previous']
};
const keys = {
  copy: [67, 'c'],
  paste: [86, 'v'],
  'select all': [65, 'a'],
  undo: [90, 'z'],
  save: [83, 's'],
  'new tab': [84, 't'],
  find: [70, 'f']
};
export const shortcuts = Object.keys(keys);
export const playback = Object.keys(media);
const keyboardAPI =
  'using System; using System.Runtime.InteropServices; public class Key { [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra); }';

function windowsKeys(code, ctrl = false, repeats = 1) {
  const key = (vk, up) => `[Key]::keybd_event(${vk},0,${up ? 2 : 0},[UIntPtr]::Zero);`;
  return powershell(
    `Add-Type '${keyboardAPI}';${ctrl ? key(17, false) : ''}${(key(code, false) + key(code, true)).repeat(repeats)}${ctrl ? key(17, true) : ''}`
  );
}

export async function controlAudio(action, value) {
  if (Object.hasOwn(media, action)) {
    const [code, command, player] = media[action];
    if (win) return windowsKeys(code);
    if (mac) return apple(`tell application "Music" to ${command}`);
    return run('playerctl', [player]);
  }
  if (win) {
    if (action === 'toggle mute') return windowsKeys(173);
    if (value !== undefined) {
      if (!Number.isInteger(value) || value < 0 || value > 100) throw new Error('Invalid volume');
      await windowsKeys(174, false, 50);
      if (value > 0) await windowsKeys(175, false, Math.round(value / 2));
      return;
    }
    return windowsKeys(action === 'volume up' ? 175 : 174, false, 3);
  }
  if (mac) {
    if (action === 'toggle mute')
      return apple('set volume output muted (not (output muted of (get volume settings)))');
    const amount =
      value ?? `((output volume of (get volume settings)) ${action === 'volume up' ? '+' : '-'} 5)`;
    return apple(`set volume output volume ${amount}`);
  }
  const toggle = action === 'toggle mute';
  const level = value === undefined ? (action === 'volume up' ? '+' : '-') + '5%' : value + '%';
  return run('pactl', [
    toggle ? 'set-sink-mute' : 'set-sink-volume',
    '@DEFAULT_SINK@',
    toggle ? 'toggle' : level
  ]);
}

export async function shortcut(name) {
  const [code, key] = keys[name];
  if (win) return windowsKeys(code, true);
  if (mac) return apple(`tell application "System Events" to keystroke "${key}" using command down`);
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE)
    return run('hyprctl', ['dispatch', 'sendshortcut', 'CTRL,' + key + ',activewindow']);
  return run('xdotool', ['key', 'ctrl+' + key]);
}

export async function pointer(direction, distance) {
  const dx = direction === 'left' ? -distance : direction === 'right' ? distance : 0;
  const dy = direction === 'up' ? -distance : direction === 'down' ? distance : 0;
  if (win)
    return powershell(
      `Add-Type -AssemblyName System.Windows.Forms; $p=[System.Windows.Forms.Cursor]::Position; [System.Windows.Forms.Cursor]::Position=[System.Drawing.Point]::new(($p.X+${dx}),($p.Y+${dy}))`
    );
  if (mac) {
    const coords = (await run('cliclick', ['p'])).split(',').map(Number);
    return run('cliclick', [`m:${coords[0] + dx},${coords[1] + dy}`]);
  }
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) {
    const pos = JSON.parse(await run('hyprctl', ['-j', 'cursorpos']));
    return run('hyprctl', ['dispatch', 'movecursor', String(pos.x + dx), String(pos.y + dy)]);
  }
  return run('xdotool', ['mousemove_relative', '--', String(dx), String(dy)]);
}

// Called only while the owner has the game timer active. Never return window titles.
export async function foregroundApp() {
  if (win)
    return powershell(
      `Add-Type 'using System; using System.Runtime.InteropServices; public class F { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint n); }'; [uint32]$id=0; [void][F]::GetWindowThreadProcessId([F]::GetForegroundWindow(),[ref]$id); (Get-Process -Id $id).ProcessName`
    );
  if (mac)
    return apple(
      'tell application "System Events" to get name of first application process whose frontmost is true'
    );
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE)
    return JSON.parse(await run('hyprctl', ['-j', 'activewindow'])).class || '';
  const pid = await run('xdotool', ['getactivewindow', 'getwindowpid']);
  if (!/^\d+$/.test(pid)) return '';
  return (await readFile('/proc/' + pid + '/comm', 'utf8')).trim();
}

// A generic local alert avoids exposing the active app or camera caption on the lock screen.
export async function notifyBreak(kind) {
  const agenda = kind === 'agenda';
  const title = agenda ? 'Athena · Today' : 'Athena · Break time';
  const message = agenda
    ? 'An item is due. Open Today in Athena.'
    : 'Time to stretch and rest your eyes.';
  if (mac) return apple(`display notification "${message}" with title "${title}"`);
  if (win)
    return powershell(`Add-Type -AssemblyName System.Windows.Forms
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [System.Drawing.SystemIcons]::Information
$icon.Visible = $true
try { $icon.ShowBalloonTip(4000, '${title}', '${message}', [System.Windows.Forms.ToolTipIcon]::Info)
Start-Sleep -Seconds 4 } finally { $icon.Dispose() }`);
  return run('notify-send', ['--app-name=Athena', title, message]);
}
