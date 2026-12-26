// Dynamic "What can I ask?" help built from the owner's live setup.
export function buildHelp({
  devices = [],
  routines = [],
  skills = [],
  hasWeather = false,
  hasCalendar = false,
  hasFeeds = false,
  hasLoops = false,
  hasAliases = false,
  hasWatchwords = false,
  hasMcp = false
} = {}) {
  const base = ['“open calculator”', '“volume down”', '“list downloads”', '“note that …”', '“remember that I like jazz”'];
  const dynamic = [];
  const device = devices.find((d) => d && typeof d.name === 'string');
  if (device) dynamic.push('“turn on ' + device.name + '”');
  if (routines.length) dynamic.push('“run ' + String(routines[0].name || routines[0]).slice(0, 30) + '”');
  const skill = skills.find((s) => s && s.valid !== false && Array.isArray(s.phrases) && s.phrases.length);
  if (skill) dynamic.push('“' + skill.phrases[0] + '”');
  const examples = [...dynamic.slice(0, 3), ...base].slice(0, 7);
  const extras = [];
  if (hasWeather) extras.push('“will it rain?”');
  if (hasCalendar) extras.push('“what’s on my schedule today?”');
  if (hasFeeds) extras.push('“what’s new?”');
  if (hasLoops) extras.push('“what’s hanging?”');
  if (hasAliases) extras.push('“aliases”');
  if (hasWatchwords) extras.push('“watch for …”');
  if (hasMcp) extras.push('“search MCP tools for …”');
  extras.push('“quiet mode for 30 minutes”', '“catch me up”', '“what can you do?”');
  const line = 'Try ' + examples.slice(0, 7).join(', ') + '.';
  const more = 'Also: ' + extras.slice(0, 6).join(', ') + '.';
  return { reply: (line + ' ' + more).slice(0, 900), examples: examples.slice(0, 7), extras: extras.slice(0, 6) };
}
