// Minimal Streamable-HTTP MCP server (JSON-RPC 2.0). Tools only, no prompts/resources.
// Exposes safe local data and notes to external MCP clients; desktop/device control stays on the host UI.
const PROTOCOL = '2025-03-26';

const tools = [
  {
    name: 'athena_today_list',
    description: 'List open Today tasks, reminders and timers.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_today_add_task',
    description: 'Add a task to the Athena Today list.',
    inputSchema: { type: 'object', properties: { title: { type: 'string', maxLength: 180 } }, required: ['title'], additionalProperties: false }
  },
  {
    name: 'athena_agenda_add_timer',
    description: 'Start a timer in Athena Today.',
    inputSchema: {
      type: 'object',
      properties: { minutes: { type: 'number', minimum: 1, maximum: 1440 }, title: { type: 'string', maxLength: 120 } },
      required: ['minutes'],
      additionalProperties: false
    }
  },
  {
    name: 'athena_remember',
    description: 'Save a memory note on the host PC.',
    inputSchema: { type: 'object', properties: { text: { type: 'string', maxLength: 250 } }, required: ['text'], additionalProperties: false }
  },
  {
    name: 'athena_memory_list',
    description: 'List saved memories, optionally filtered by words.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', maxLength: 200 } }, additionalProperties: false }
  },
  {
    name: 'athena_inbox_add',
    description: 'Save a note or link to the Athena Inbox.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', maxLength: 20000 }, url: { type: 'string', maxLength: 1500 } },
      additionalProperties: false
    }
  },
  {
    name: 'athena_inbox_search',
    description: 'Full-text search over the Athena Inbox.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', maxLength: 200 } }, required: ['query'], additionalProperties: false }
  },
  {
    name: 'athena_loops_list',
    description: 'List open hanging loops and pending candidates.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_weather_now',
    description: 'Current weather summary at the configured place.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_calendar_upcoming',
    description: 'Upcoming calendar events from configured ICS feeds.',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'number', minimum: 1, maximum: 30 } },
      additionalProperties: false
    }
  },
  {
    name: 'athena_device_list',
    description: 'List configured devices and their permission modes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_skills_list',
    description: 'List installed skills and validation state.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_journal_add',
    description: 'Add today’s journal mood (1-5), energy (1-5) or note.',
    inputSchema: {
      type: 'object',
      properties: {
        mood: { type: 'integer', minimum: 1, maximum: 5 },
        energy: { type: 'integer', minimum: 1, maximum: 5 },
        note: { type: 'string', maxLength: 4000 }
      },
      additionalProperties: false
    }
  },
  {
    name: 'athena_journal_today',
    description: 'Read today’s journal and habit check-in.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_memory_search',
    description: 'Search memories, notes, history, loops and notebook locally.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', maxLength: 200 } }, required: ['query'], additionalProperties: false }
  },
  {
    name: 'athena_standup',
    description: 'Read the deterministic daily standup (done tasks, next task, loops, timeline, notebook, calendar).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_acorns_list',
    description: 'List buried acorns (sealed notes stay hidden until released).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_acorns_bury',
    description: 'Bury a sealed note to surface after N days.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', maxLength: 1000 }, days: { type: 'integer', minimum: 1, maximum: 365 } },
      required: ['text'],
      additionalProperties: false
    }
  },
  {
    name: 'athena_letter_latest',
    description: 'Read Pallas’s latest weekly letter.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_watchword_add',
    description: 'Watch screen captions for a keyword and alert once.',
    inputSchema: { type: 'object', properties: { keyword: { type: 'string', maxLength: 60 } }, required: ['keyword'], additionalProperties: false }
  },
  {
    name: 'athena_watchword_list',
    description: 'List active watchwords and recent hits.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'athena_diagnostics',
    description: 'Run Athena self-check: engine readiness, data counts, feature flags and warnings (read-only, no paths or secrets).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  }
];
const names = new Set(tools.map((t) => t.name));

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const textResult = (text, isError = false) => ({ content: [{ type: 'text', text: String(text) }], isError });

export function createMcp({ handle, weather, calendar, capture, clock = () => new Date() }) {
  async function call(name, args = {}) {
    const a = args && typeof args === 'object' ? args : {};
    if (name === 'athena_today_list') {
      const state = await handle('state', {});
      const open = (state.agenda || []).filter((t) => !t.done);
      return textResult(JSON.stringify(open.map(({ id, kind, title, due, duration, star }) => ({ id, kind, title, due, duration, star })), null, 2));
    }
    if (name === 'athena_today_add_task') {
      const title = str(a.title, 180);
      if (!title) return textResult('title is required', true);
      await handle('agenda', { action: 'add', kind: 'task', title, solo: false });
      return textResult('Task added: ' + title);
    }
    if (name === 'athena_agenda_add_timer') {
      const minutes = Number(a.minutes);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) return textResult('minutes must be 1-1440', true);
      await handle('agenda', {
        action: 'add',
        kind: 'timer',
        title: str(a.title, 120) || 'Timer',
        duration: Math.round(minutes * 60000),
        solo: false
      });
      return textResult('Timer started for ' + minutes + ' minutes.');
    }
    if (name === 'athena_remember') {
      const text = str(a.text, 250);
      if (!text) return textResult('text is required', true);
      await handle('remember', { text });
      return textResult('Memory saved.');
    }
    if (name === 'athena_memory_list') {
      const state = await handle('state', {});
      const q = str(a.query, 200).toLowerCase();
      const terms = q.match(/[a-z0-9]{3,}/g) || [];
      const list = (state.memories || []).filter((m) => !terms.length || terms.some((t) => m.text.toLowerCase().includes(t)));
      return textResult(list.map((m) => m.text).join('\n') || 'No matching memories.');
    }
    if (name === 'athena_inbox_add') {
      const text = str(a.text, 20000);
      const url = str(a.url, 1500);
      if (!text && !url) return textResult('text or url is required', true);
      const result = await handle('capture', url ? { action: 'add', kind: 'link', url, text } : { action: 'add', kind: 'note', text });
      return textResult('Saved to inbox: ' + result.item.title);
    }
    if (name === 'athena_inbox_search') {
      const items = capture().search(str(a.query, 200), { space: 'shared', limit: 10 });
      return textResult(items.length ? items.map((i) => `[${i.kind}] ${i.title}${i.snippet ? ' — ' + i.snippet.replace(/[\[\]]/g, '') : ''}`).join('\n') : 'No matches.');
    }
    if (name === 'athena_loops_list') {
      const state = await handle('state', {});
      const items = state.loops?.items || [];
      return textResult(items.map((i) => `${i.state === 'open' ? 'Open' : 'Candidate'}: ${i.text} (${i.age}d)`).join('\n') || 'Nothing hanging.');
    }
    if (name === 'athena_weather_now') {
      const reply = await weather.answer('what is the weather');
      return textResult(reply || 'No weather data available.');
    }
    if (name === 'athena_calendar_upcoming') {
      const days = Math.min(30, Math.max(1, Number(a.days) || 7));
      const now = clock().getTime();
      const list = calendar.upcoming(now, now + days * 86400000).slice(0, 20);
      return textResult(
        list.length
          ? list.map((e) => `${new Date(e.start).toISOString()} ${e.title}${e.location ? ' @ ' + e.location : ''}`).join('\n')
          : 'No upcoming events.'
      );
    }
    if (name === 'athena_device_list') {
      const state = await handle('state', {});
      return textResult(JSON.stringify((state.devices || []).map(({ name, type, mode, shared }) => ({ name, type, mode, shared })), null, 2));
    }
    if (name === 'athena_skills_list') {
      const state = await handle('state', {});
      return textResult(JSON.stringify((state.skills || []).map(({ slug, name, phrases, valid, mode }) => ({ slug, name, phrases, valid, mode })), null, 2));
    }
    if (name === 'athena_journal_add') {
      const done = [];
      if (a.mood !== undefined) {
        await handle('journal', { action: 'mood', score: Number(a.mood) });
        done.push('mood ' + a.mood);
      }
      if (a.energy !== undefined) {
        await handle('journal', { action: 'energy', score: Number(a.energy) });
        done.push('energy ' + a.energy);
      }
      if (a.note !== undefined) {
        await handle('journal', { action: 'note', text: str(a.note, 4000) });
        done.push('note');
      }
      return textResult(done.length ? 'Journal updated: ' + done.join(', ') + '.' : 'Nothing to add.', !done.length);
    }
    if (name === 'athena_journal_today') {
      const state = await handle('state', {});
      const j = state.journal || {};
      return textResult(JSON.stringify({ day: j.day, mood: j.mood, energy: j.energy, note: j.note, habits: j.habits }, null, 2));
    }
    if (name === 'athena_memory_search') {
      const result = await handle('memorySearch', { q: str(a.query, 200), limit: 10 });
      return textResult(result.results.map((r) => `[${r.source}] ${r.text}`).join('\n') || 'No matches.');
    }
    if (name === 'athena_standup') {
      const result = await handle('ask', { text: 'catch me up' });
      return textResult(result.reply || 'No standup available.');
    }
    if (name === 'athena_acorns_list') {
      const state = await handle('state', {});
      const items = (state.acorns || []).filter((x) => x.state !== 'opened');
      return textResult(JSON.stringify(items.map((x) => ({ id: x.id, state: x.state, condition: x.condition, preview: x.preview })), null, 2));
    }
    if (name === 'athena_acorns_bury') {
      const text = str(a.text, 1000);
      if (!text) return textResult('text is required', true);
      const result = await handle('acorns', { action: 'bury', text, days: Number(a.days) || 1 });
      return textResult('Buried acorn ' + result.acorn.id + '.');
    }
    if (name === 'athena_letter_latest') {
      const state = await handle('state', {});
      return textResult(state.letter?.text || 'No letter yet.');
    }
    if (name === 'athena_watchword_add') {
      const keyword = str(a.keyword, 60);
      if (!keyword) return textResult('keyword is required', true);
      const result = await handle('watchwords', { action: 'add', keyword });
      return textResult('Watching for “' + result.item.keyword + '”.');
    }
    if (name === 'athena_watchword_list') {
      const state = await handle('state', {});
      return textResult(
        'Watching for: ' + ((state.watchwords || []).map((w) => w.keyword).join(', ') || 'none') +
          '\nRecent hits: ' + ((state.watchHits || []).map((h) => h.keyword + ' — ' + h.text.slice(0, 100)).join(' | ') || 'none')
      );
    }
    if (name === 'athena_diagnostics') {
      const result = await handle('selfcheck', { action: 'run' });
      return textResult(JSON.stringify(result.report, null, 2));
    }
    return textResult('Unknown tool.', true);
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const notification = msg.id === undefined || msg.id === null;
    const reply = (result) => (notification ? null : { jsonrpc: '2.0', id: msg.id, result });
    const fail = (code, message) => (notification ? null : { jsonrpc: '2.0', id: msg.id, error: { code, message } });
    if (msg.method === 'initialize') {
      return reply({
        protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'athena', version: '1.4.0' }
      });
    }
    if (msg.method === 'notifications/initialized' || msg.method.startsWith('notifications/')) return null;
    if (msg.method === 'ping') return reply({});
    if (msg.method === 'tools/list') return reply({ tools });
    if (msg.method === 'tools/call') {
      const name = msg.params?.name;
      if (!names.has(name)) return fail(-32602, 'Unknown tool.');
      try {
        return reply(await call(name, msg.params?.arguments || {}));
      } catch (e) {
        return reply(textResult(String(e?.message || 'Tool failed.'), true));
      }
    }
    return fail(-32601, 'Method not found');
  }

  return { handle: handleMessage, tools };
}
