// Teach Athena: compile a spoken routine request into declarative Skill Card steps.
import { normalizePhrase } from './skills.js';

export function parseTeachCommand(text) {
  const raw = String(text || '').trim().replace(/[.!?]+$/, '');
  const prefix = raw.match(/^teach (?:yourself|athena) (?:a )?(?:routine|skill)\s*[:,]?\s*(.*)$/i);
  if (!prefix) return null;
  let rest = prefix[1].trim();
  let name = '';
  const named = rest.match(/^(?:called|named)\s+([^:,]+?)\s*[:,]\s*(.+)$/i);
  if (named) {
    name = named[1].trim();
    rest = named[2].trim();
  } else {
    const namedOnly = rest.match(/^(?:called|named)\s+([^:,]+?)\s+when i say\s+(.+)$/i);
    if (namedOnly) {
      name = namedOnly[1].trim();
      rest = 'when i say ' + namedOnly[2].trim();
    }
  }
  let phrase = '';
  let actions = rest;
  const spoken = rest.match(/^when i say\s+["'“]?([^"'”,:]+)["'”]?[,:]?\s+(?:to\s+)?(.+)$/i);
  if (spoken) {
    phrase = spoken[1].trim();
    actions = spoken[2].trim();
  } else if (rest.includes(':')) {
    const parts = rest.split(':');
    phrase = parts[0].trim();
    actions = parts.slice(1).join(':').trim();
  }
  if (!phrase && name) phrase = name;
  if (!phrase || !actions) return null;
  if (phrase.length > 60 || actions.length > 400) return null;
  if (!name) name = phrase.replace(/\b\w/g, (c) => c.toUpperCase());
  return { name: name.slice(0, 60), phrase, normalizedPhrase: normalizePhrase(phrase), actions };
}

export function slugFor(phrase, existing = []) {
  const base = normalizePhrase(phrase).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'routine';
  if (!existing.includes(base)) return base;
  for (let i = 2; i < 50; i++) if (!existing.includes(base + '-' + i)) return base + '-' + i;
  return base + '-' + Date.now();
}

export function compileTeachCalls(calls) {
  const steps = [];
  const scopes = new Set();
  for (const call of (calls || []).slice(0, 10)) {
    if (!call || typeof call !== 'object') continue;
    if (call.do === 'device.control') {
      const device = String(call.device || '').trim().slice(0, 60);
      const state = call.state === 'status' ? 'status' : ['on', 'off'].includes(call.state) ? call.state : null;
      if (!device || !state) continue;
      const brightness = call.brightness === undefined ? undefined : Number(call.brightness);
      if (brightness !== undefined && (!Number.isInteger(brightness) || brightness < 0 || brightness > 100)) continue;
      steps.push({ do: 'device', match: device, state, ...(brightness !== undefined ? { brightness } : {}) });
    } else if (call.do === 'audio.set') {
      const level = Math.round(Number(call.level));
      if (!Number.isFinite(level) || level < 0 || level > 100) continue;
      steps.push({ do: 'command', text: 'set volume to ' + level });
      scopes.add('audio');
    } else if (call.do === 'audio.media') {
      const action = String(call.action || '');
      if (!['play pause', 'next track', 'previous track'].includes(action)) continue;
      steps.push({ do: 'command', text: action });
      scopes.add('audio');
    } else if (call.do === 'app.open') {
      const app = String(call.name || '').trim().slice(0, 60);
      if (!app) continue;
      steps.push({ do: 'command', text: 'open ' + app });
      scopes.add('apps');
    } else if (call.do === 'routine.run') {
      const name = String(call.name || '').trim().slice(0, 60);
      if (!name) continue;
      steps.push({ do: 'routine', name });
      scopes.add('routines');
    } else if (call.do === 'agenda.timer') {
      const minutes = Number(call.minutes);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) continue;
      steps.push({ do: 'agenda', kind: 'timer', title: String(call.title || 'Timer').slice(0, 120), minutes });
    }
  }
  return { steps, scopes: [...scopes] };
}
