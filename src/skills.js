import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const SKILL_SCOPES = ['apps', 'files', 'audio', 'input', 'routines'];
const DO_TYPES = new Set(['command', 'device', 'routine', 'agenda', 'note']);

export function normalizePhrase(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/^(?:hey[, ]+)?athena[, ]+/, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function loadSkills(dir, ctx) {
  const skills = [];
  if (!existsSync(dir)) return skills;
  let entries = [];
  try {
    entries = readdirSync(dir).slice(0, 40);
  } catch {
    return skills;
  }
  for (const slug of entries) {
    if (skills.length >= 20) break;
    const folder = join(dir, slug);
    const manifest = join(folder, 'skill.json');
    if (!existsSync(manifest)) continue;
    let raw;
    try {
      raw = JSON.parse(readFileSync(manifest, 'utf8'));
    } catch {
      skills.push({ slug, name: slug, phrases: [], scopes: [], steps: [], errors: ['skill.json is not valid JSON.'], valid: false });
      continue;
    }
    const { skill, errors } = await validateSkill(slug, raw, ctx);
    let markdown = '';
    const mdFile = join(folder, 'SKILL.md');
    if (existsSync(mdFile)) {
      try {
        if (statSync(mdFile).size <= 4096) markdown = readFileSync(mdFile, 'utf8').slice(0, 4096);
      } catch {}
    }
    skills.push({ ...skill, markdown, errors, valid: errors.length === 0 });
  }
  return skills;
}

export async function validateSkill(slug, raw, ctx) {
  const errors = [];
  const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 60) : '';
  if (!name) errors.push('Skill needs a name.');
  const phrases = Array.isArray(raw?.phrases)
    ? raw.phrases.filter((p) => typeof p === 'string' && normalizePhrase(p)).map(normalizePhrase)
    : [];
  if (!phrases.length) errors.push('Add at least one spoken phrase.');
  if (phrases.length > 8) errors.push('Up to 8 phrases per skill.');
  if (new Set(phrases).size !== phrases.length) errors.push('Phrases must be unique.');
  const scopes = Array.isArray(raw?.scopes) ? raw.scopes.filter((s) => typeof s === 'string') : [];
  if (scopes.some((s) => !SKILL_SCOPES.includes(s)))
    errors.push('Scopes must be from: ' + SKILL_SCOPES.join(', ') + '.');
  const steps = Array.isArray(raw?.steps) ? raw.steps.slice(0, 13) : [];
  if (!steps.length) errors.push('Add at least one step.');
  if (steps.length > 12) errors.push('Up to 12 steps per skill.');
  const clean = [];
  for (const [i, step] of steps.entries()) {
    const n = i + 1;
    if (!step || typeof step !== 'object' || !DO_TYPES.has(step.do)) {
      errors.push('Step ' + n + ': unsupported action.');
      continue;
    }
    if (step.do === 'command') {
      const text = String(step.text || '').trim();
      if (!text || text.length > 200) { errors.push('Step ' + n + ': command text is missing.'); continue; }
      const cmd = await ctx.route(text, ctx.devices, ctx.routines).catch(() => null);
      if (!cmd || cmd.reply) { errors.push('Step ' + n + ': command is not a built-in action.'); continue; }
      if (SKILL_SCOPES.includes(cmd.scope) && !scopes.includes(cmd.scope))
        errors.push('Step ' + n + ': needs scope "' + cmd.scope + '".');
      clean.push({ do: 'command', text, scope: cmd.scope });
    } else if (step.do === 'device') {
      const device = ctx.devices.find((d) => ctx.normalize(d.name) === ctx.normalize(step.match || ''));
      if (!device) { errors.push('Step ' + n + ': no device named "' + (step.match || '') + '".'); continue; }
      const state = step.state === 'status' ? 'status' : ['on', 'off'].includes(step.state) ? step.state : '';
      if (!state) { errors.push('Step ' + n + ': device state must be on or off.'); continue; }
      const brightness = step.brightness === undefined ? undefined : Number(step.brightness);
      if (brightness !== undefined && (!Number.isInteger(brightness) || brightness < 0 || brightness > 100)) {
        errors.push('Step ' + n + ': brightness must be 0–100.');
        continue;
      }
      clean.push({ do: 'device', deviceId: device.id, state, brightness });
    } else if (step.do === 'routine') {
      const routine = ctx.routines.find((r) => ctx.normalize(r.name) === ctx.normalize(step.name || ''));
      if (!routine) { errors.push('Step ' + n + ': no routine named "' + (step.name || '') + '".'); continue; }
      if (!scopes.includes('routines')) errors.push('Step ' + n + ': needs scope "routines".');
      clean.push({ do: 'routine', name: routine.name });
    } else if (step.do === 'agenda') {
      const kind = ['task', 'timer'].includes(step.kind) ? step.kind : '';
      if (!kind) { errors.push('Step ' + n + ': agenda kind must be task or timer.'); continue; }
      const title = String(step.title || (kind === 'timer' ? 'Timer' : 'Task')).trim().slice(0, 120);
      if (kind === 'timer') {
        const minutes = Number(step.minutes);
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) { errors.push('Step ' + n + ': timer minutes must be 1–1440.'); continue; }
        clean.push({ do: 'agenda', kind, title, minutes });
      } else clean.push({ do: 'agenda', kind, title });
    } else if (step.do === 'note') {
      const text = String(step.text || '').trim().slice(0, 500);
      if (!text) { errors.push('Step ' + n + ': note text is missing.'); continue; }
      clean.push({ do: 'note', text });
    }
  }
  for (const phrase of phrases) {
    const builtin = await ctx.route(phrase, ctx.devices, ctx.routines).catch(() => null);
    if (builtin) errors.push('Phrase "' + phrase + '" conflicts with a built-in command.');
  }
  let schedule = null;
  if (raw?.schedule !== undefined && raw?.schedule !== null && raw?.schedule !== '') {
    if (typeof raw.schedule === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.schedule)) schedule = raw.schedule;
    else errors.push('Schedule must be a daily 24-hour time like "07:30".');
  }
  return { skill: { slug, name: name || slug, phrases, scopes, steps: clean, schedule }, errors };
}

export function matchSkill(skills, text) {
  const t = normalizePhrase(text);
  if (!t) return null;
  return skills.find((s) => s.valid && s.phrases.includes(t)) || null;
}
