import * as desk from './desktop.js';
import { normalize, sendDevice } from './devices.js';
import { setTimeout as sleep } from 'node:timers/promises';

const say = (reply) => ({ reply });
const action = (scope, label, run, success) => ({
  scope,
  label,
  execute: async () => {
    const result = await run();
    return success || result;
  }
});
export const scopes = {
  apps: 'Open applications',
  files: 'Open and list folders',
  audio: 'Volume and media',
  input: 'Mouse and keyboard',
  routines: 'Custom routines',
  mcp: 'MCP tool calls'
};
export function deviceAction(d, state, brightness) {
  const desc =
    state === 'status'
      ? 'Check ' + d.name
      : brightness
        ? `Set ${d.name} to ${brightness}%`
        : `Turn ${state} ${d.name}`;
  return action(d.id, desc, () => sendDevice(d, state, brightness));
}
export async function route(raw, devices, routines = []) {
  const text = normalize(raw)
    .replace(/^(?:hey[, ]+)?athena[, ]+/, '')
    .replace(/^(?:(?:could|can|would) you )?(?:please )?/, '')
    .replace(/,? please$/, '');
  if (/^(?:time|what(?:'s| is) the time|what time is it)(?: now)?$/.test(text))
    return say(
      "It's " + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.'
    );
  if (/^(?:date|what day is it|what(?:'s| is) (?:the date|today's date))$/.test(text))
    return say('Today is ' + new Date().toLocaleDateString('en-US', { dateStyle: 'full' }) + '.');
  if (/^(?:check )?(?:my )?(?:pc|system|computer) status$/.test(text)) return say(desk.systemStatus());
  if (/^(?:help|what can you do|show commands)$/.test(text))
    return say(
      'Try “open calculator”, “volume down”, “list downloads”, or “remember that I like jazz”. With a connected light, try “turn on the desk lamp”.'
    );
  if (/^(?:show |list )?(?:my )?(?:devices|lights)$/.test(text))
    return say(
      devices.length
        ? 'You have ' + devices.map((d) => d.name).join(', ') + '.'
        : 'No devices are connected yet. Add one in Devices on your PC.'
    );
  let m;
  const findDevice = (name) => devices.find((d) => normalize(d.name) === name.replace(/^the /, ''));
  const missing = say("I couldn't find that device. Check the name in Devices.");
  if ((m = text.match(/^(?:turn|switch) (on|off) (.+)$/))) {
    const device = findDevice(m[2]);
    return device ? deviceAction(device, m[1]) : missing;
  }
  if ((m = text.match(/^(?:turn|switch) (.+) (on|off)$/))) {
    const device = findDevice(m[1]);
    return device ? deviceAction(device, m[2]) : missing;
  }
  if ((m = text.match(/^(?:is |check )(.+?) (?:on|off|status)$/))) {
    const device = findDevice(m[1]);
    if (device) return deviceAction(device, 'status');
  }
  if ((m = text.match(/^(?:set |change |turn )?(?:the )?volume (?:to )?(\d{1,3})(?:%| percent)?$/))) {
    const level = Number(m[1]);
    if (level > 100) return say('Choose a volume between 0 and 100 percent.');
    return action(
      'audio',
      `Set volume to ${level}%`,
      () => desk.controlAudio('volume', level),
      'Volume adjusted.'
    );
  }
  if ((m = text.match(/^(?:set|dim) (.+) to (\d{1,3})(?:%| percent)?$/))) {
    const device = findDevice(m[1]);
    return device ? deviceAction(device, 'on', Number(m[2])) : missing;
  }
  const aliases = {
    'pause music': 'play pause',
    'play music': 'play pause',
    'skip song': 'next track',
    'turn the volume down': 'volume down',
    'turn the volume up': 'volume up'
  };
  const sound = Object.hasOwn(aliases, text) ? aliases[text] : text;
  if ([...desk.playback, 'volume up', 'volume down', 'toggle mute'].includes(sound))
    return action('audio', sound, () => desk.controlAudio(sound), 'I sent the audio control.');
  if (
    (m = text.match(
      /^move (?:the )?(?:mouse|cursor|pointer) (left|up|right|down)(?: (\d{1,3})(?: pixels)?)?$/
    ))
  ) {
    return action('input', text, () => desk.pointer(m[1], Number(m[2] || 100)), 'Pointer moved.');
  }
  const key = text.replace(/^(?:press |shortcut )/, '');
  if (desk.shortcuts.includes(key)) {
    return action(
      'input',
      'Send ' + key + ' in 3 seconds. Focus the target window.',
      async () => {
        await sleep(3000);
        await desk.shortcut(key);
      },
      'Shortcut sent.'
    );
  }
  if ((m = text.match(/^(open|list|show) (?:my |the )?(.+?)(?: folder)?$/))) {
    const name = m[2];
    if (desk.folders.includes(name)) {
      return m[1] === 'open'
        ? action('files', text, () => desk.openTarget(desk.folderPath(name)), 'Opening ' + name + '.')
        : action('files', text, () => desk.listFolder(name));
    }
    if (m[1] === 'open') {
      const open = await desk.appAction(name);
      return open
        ? action('apps', 'Open ' + name, open, 'Opening ' + name + '.')
        : say("I couldn't find that app. Try its name from your application menu.");
    }
  }
  if ((m = text.match(/^run (.+)$/))) {
    const routine = routines.find((r) => normalize(r.name) === m[1]);
    return routine
      ? action(
          'routines',
          'Launch ' + routine.name,
          () => desk.launch(routine.program, routine.args),
          'Routine launched.'
        )
      : say('I can only run routines that you add to the PC configuration.');
  }
  return null;
}
