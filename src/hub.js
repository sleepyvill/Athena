import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { createAgenda } from './agenda.js';
import { createRelay } from './relay.js';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { join, isAbsolute } from 'node:path';
import { available, hasVision, hasWake, hasParakeet } from './paths.js';
import { createBreaks, matchesGame } from './breaks.js';
import { route, scopes, deviceAction } from './commands.js';
import { check, createDevice, normalize, ports, sendDevice, InputError } from './devices.js';
import { goAccess, goModels, GoLimit } from './opencode-go.js';
import { settings, providers, providerKey } from './providers.js';
import { converse } from './chat.js';
import { createLearning, activityOf } from './learning.js';
import { launch, foregroundApp, controlAudio, appAction } from './desktop.js';
import { createCapture, fetchLink } from './capture.js';
import { createCalendar } from './calendar.js';
import { createWeather } from './weather.js';
import { createLoops } from './loops.js';
import { createReactions } from './reactions.js';
import { loadSkills, matchSkill } from './skills.js';
import { composeReply, claimFilter, phraseMatches } from './policy.js';
import { looksLikeAction, planAction } from './planner.js';
import { dictationCapabilities, insertText, sanitizeInsert } from './dictate.js';
import { createClipboard } from './clipboard.js';
import { createMcp } from './mcp.js';
import { createSpeakers } from './speaker.js';
import { createFeeds } from './feeds.js';
import { createPush } from './push.js';
import { createJournal } from './journal.js';
import { createDreams } from './dream.js';
import { createAmbient } from './ambient.js';
import { createMcpClient } from './mcpclient.js';
import { createGovernor } from './governor.js';
import { parseTeachCommand, slugFor, compileTeachCalls } from './teach.js';
import { createAcorns } from './acorns.js';
import { skyLine } from './sky.js';
import { createPallas } from './pallas.js';
import { searchMemory, formatMemorySearch } from './memorysearch.js';
import { composeStandup, composeAway } from './standup.js';
import { createAlmanac } from './almanac.js';
import { createWatchwords } from './watchwords.js';
import { looksSecret } from './clipboard.js';
import { readClipboard } from './desktop-capability.js';
import { createLetters } from './letter.js';
import { ingestFolder } from './docs.js';
import { wrapUntrusted } from './untrusted.js';
import { buildSelfCheck, formatSelfCheck } from './selfcheck.js';
import { createVault } from './vault.js';
import { summarizeReceipts, exportReceipts, formatReceiptsSummary } from './receipts.js';
import { createAliases } from './aliases.js';
import { discoverEntities } from './ha.js';
import { buildHelp } from './help.js';
import { createGroups, normalizeGroup } from './groups.js';
import { formatHouse, parseStatusReply } from './house.js';
import { extractHashtags, mergeTags } from './hashtags.js';
import { composeFocusReceipt, focusFacts } from './focus.js';
import { createHostOps } from './hostops.js';

const token = () => randomBytes(32).toString('hex');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const read = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);

export function createHub(
  directory,
  phoneUrl = '',
  {
    clock,
    foreground = foregroundApp,
    planner = planAction,
    dictateInsert = insertText,
    clipboardReader = readClipboard,
    chat: chatFn = converse
  } = {}
) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') chmodSync(directory, 0o700);
  const path = join(directory, 'athena.json');
  const ownerFile = join(directory, 'owner.key');
  if (!existsSync(ownerFile)) writeFileSync(ownerFile, token(), { flag: 'wx', mode: 0o600 });
  const ownerKey = readFileSync(ownerFile, 'utf8').trim();
  check(/^[0-9a-f]{64}$/.test(ownerKey), 'Invalid owner key.');
  const routines = read(join(directory, 'routines.json'), []).filter(
    (r) =>
      typeof r.name === 'string' &&
      typeof r.program === 'string' &&
      isAbsolute(r.program) &&
      Array.isArray(r.args) &&
      r.args.every((a) => typeof a === 'string')
  );
  const db = read(path, {
    devices: [],
    phones: [],
    permissions: {},
    memories: [],
    history: [],
    config: settings({ provider: 'local' }),
    profile: {
      name: '',
      voice: 3,
      speed: 1,
      minutes: 60,
      games: 'steam_app_,minecraft,roblox,valorant,fortnite,cs2,dota2,league of legends'
    }
  });
  db.spaces ??= {};
  const solo = (id) => db.spaces[id]?.solo === true;
  const space = (id) => (solo(id) ? db.spaces[id] : db);
  const relay = createRelay(() => db.phones, solo);
  let rev = randomUUID(),
    phonePin,
    pairing,
    epoch = 0;
  const pending = new Map();
  function save() {
    writeFileSync(path + '.new', JSON.stringify(db, null, 2), { mode: 0o600 });
    renameSync(path + '.new', path);
    rev = randomUUID();
  }
  const agenda = createAgenda(db, space, save, clock);
  const learning = createLearning(db, save, clock);
  db.profile.breaks ??= true;
  db.profile.gamesOnly ??= false;
  db.profile.pallasReactions ??= false;
  db.profile.clipboardHistory ??= false;
  db.profile.screenTimeline ??= false;
  db.profile.ambientCapture ??= false;
  db.profile.almanac ??= false;
  db.profile.timelineDays ??= 0;
  db.profile.briefAt ??= '';
  db.dndUntil ??= 0;
  db.receipts ??= [];
  db.skillNotes ??= {};
  db.skillSchedule ??= {};
  const mcpFile = join(directory, 'mcp.key');
  if (!existsSync(mcpFile)) writeFileSync(mcpFile, token(), { flag: 'wx', mode: 0o600 });
  let mcpKey = readFileSync(mcpFile, 'utf8').trim();
  const loops = createLoops(db, save, clock);
  const aliases = createAliases({ db, save, clock: clock ? () => clock() : () => new Date() });
  const groups = createGroups({ db, save, clock: clock ? () => clock() : () => new Date() });
  const speakers = createSpeakers({ db, save, clock });
  const push = createPush({ db, save, dir: directory, clock: clock ? () => clock() : () => new Date() });
  const governor = createGovernor({ db, save, clock: clock ? () => clock() : () => new Date() });
  const acorns = createAcorns({ db, save, clock });
  const pallas = createPallas({ db, save, clock });
  const almanac = createAlmanac({ db, save, clock });
  const watchwords = createWatchwords({ db, save, clock });
  const letters = createLetters({ db, save, clock });
  let letterTimer;
  letterTimer = setInterval(() => {
    const now = clock ? clock() : new Date();
    if (!letters.shouldWrite(now)) return;
    const entry = letters.write({ date: now });
    if (entry) {
      save();
      pushNotify({ title: 'Athena · Weekly letter', body: 'This week’s letter is ready in Today.', tag: 'dream' }).catch(() => {});
    }
  }, 15 * 60000);
  letterTimer.unref?.();
  function scanWatchwords(text) {
    const hits = watchwords.check(text);
    for (const hit of hits) {
      pushNotify({
        title: 'Athena · Watchword',
        body: 'Saw “' + hit.keyword + '” on screen: ' + hit.text.slice(0, 120),
        tag: 'alert',
        category: 'alert',
        urgency: 3
      }).catch(() => {});
    }
    return hits;
  }
  let almanacTimer;
  async function checkAlmanac(statusFn) {
    const homes = visibleDevices('owner').filter((d) => d.type === 'home');
    if (!homes.length && !statusFn) return 0;
    let created = 0;
    for (const d of homes) {
      try {
        const raw = statusFn ? await statusFn(d) : await sendDevice(d, 'status');
        const state = String(raw || '').replace(/^.*?\bis\s+/i, '').replace(/\.$/, '').trim();
        if (almanac.observe(d.id, d.name, state)) created++;
      } catch {}
    }
    return created;
  }
  function startAlmanac() {
    if (almanacTimer) return;
    almanacTimer = setInterval(() => checkAlmanac().catch(() => {}), 2 * 60000);
    almanacTimer.unref?.();
  }
  if (db.profile.almanac) startAlmanac();
  const mcpClient = createMcpClient({ file: join(directory, 'mcp-client.json'), clock: clock ? () => clock() : () => new Date() });
  const journal = createJournal(join(directory, 'athena.db'), { clock: clock ? () => clock() : () => new Date() });
  const dreams = createDreams({ db, save, clock });
  let ambient;
  function configureAmbient({ snapshot, describe, ocr } = {}) {
    ambient = createAmbient({
      dir: directory,
      snapshot,
      describe,
      ocr,
      profile: () => db.profile,
      clock: clock ? () => clock() : () => new Date(),
      onText: (text) => {
        scanWatchwords(text);
        capture().addTimeline({ text, source: 'ambient' });
      }
    });
    if (db.profile.ambientCapture) ambient.start();
    return ambient;
  }
  const feeds = createFeeds({ dir: directory, clock: clock ? () => clock() : () => new Date() });
  let feedsTimer;
  function startFeeds() {
    if (feedsTimer) return;
    feedsTimer = setInterval(() => feeds.refresh().catch(() => {}), 30 * 60000);
    feedsTimer.unref?.();
  }
  if (feeds.items().length) startFeeds();
  const weather = createWeather({ dir: directory, clock: clock ? () => clock() : () => new Date() });
  const calendar = createCalendar({ dir: directory, clock: clock ? () => clock() : () => new Date() });
  if (calendar.summary().length) calendar.start();
  const reactions = createReactions({
    profile: () => db.profile,
    clock: () => (clock ? +clock() : Date.now())
  });
  const captureFile = join(directory, 'athena.db');
  let captureDb;
  const capture = () => (captureDb ??= createCapture(captureFile, { clock }));
  function pruneTimelineNow() {
    const days = Number(db.profile.timelineDays) || 0;
    if (days <= 0) return 0;
    const now = clock ? clock() : new Date();
    const nowMs = now instanceof Date ? now.getTime() : Number(now) || Date.now();
    return capture().timelinePruneBefore(nowMs - days * 86400000);
  }
  function applyProfileSettings(next) {
    const reset =
      next.breaks !== db.profile.breaks ||
      next.gamesOnly !== db.profile.gamesOnly ||
      next.minutes !== db.profile.minutes ||
      next.games !== db.profile.games;
    db.profile = next;
    if (next.timelineDays > 0) pruneTimelineNow();
    if (next.clipboardHistory) clipboard.start();
    else clipboard.stop();
    if (next.ambientCapture) ambient?.start();
    else ambient?.stop();
    if (next.almanac) startAlmanac();
    if (reset) breaks.reset();
  }
  const timelinePruneTimer = setInterval(() => {
    pruneTimelineNow();
  }, 60 * 60000);
  timelinePruneTimer.unref?.();
  const vault = createVault({ dir: directory, db, capture, journal, clock: clock ? () => clock() : () => new Date() });
  const vaultTimer = setInterval(() => {
    vault.autoMirror(clock ? clock() : new Date());
  }, 10 * 60000);
  vaultTimer.unref?.();
  let skills = [];
  const skillDir = join(directory, 'skills');
  async function reloadSkills() {
    const ctx = {
      devices: db.devices,
      routines,
      route,
      normalize
    };
    skills = await loadSkills(skillDir, ctx);
    if (skills.some((s) => s.valid && s.schedule) && !scheduleTimer) {
      scheduleTimer = setInterval(() => checkSkillSchedules().catch(() => {}), 30000);
      scheduleTimer.unref?.();
    }
    return skills.map(({ slug, name, phrases, scopes, steps, errors, valid, schedule }) => ({
      slug,
      name,
      phrases,
      scopes,
      steps: steps.map((s) => ({ ...s, do: s.do })),
      errors,
      valid,
      schedule: schedule || null
    }));
  }
  let skillsReady = reloadSkills().catch(() => []);
  let caps;
  const desktopCaps = () => (caps ??= dictationCapabilities());
  const clipboard = createClipboard({ db, save, clock, caps: desktopCaps() });
  let scheduleTimer;
  function localDayKey(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }
  async function checkSkillSchedules() {
    await skillsReady;
    const date = clock ? clock() : new Date();
    const hhmm = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
    const day = localDayKey(date);
    let fired = false;
    for (const skill of skills.filter((s) => s.valid && s.schedule)) {
      if (skill.schedule !== hhmm || db.skillSchedule[skill.slug] === day) continue;
      db.skillSchedule[skill.slug] = day;
      save();
      try {
        const override = db.skillPermissions?.[skill.slug];
        if (override === 'off' || override === 'ask') continue;
        const cmd = skillCommand(skill, 'owner');
        if (cmd.forceAsk) continue;
        if (cmd.scope != null) {
          const mode = ensureAccess('owner', cmd.scope);
          if (mode === 'ask') continue;
        }
        await cmd.execute();
        fired = true;
      } catch {}
    }
    return fired;
  }
  if (db.profile.clipboardHistory) clipboard.start();
  let dreamTimer;
  async function checkDreams() {
    const date = clock ? clock() : new Date();
    if (!dreams.shouldWrite(date, 22)) return false;
    try {
      const entry = await dreams.write({ date });
      if (entry) save();
      return Boolean(entry);
    } catch {
      return false;
    }
  }
  dreamTimer = setInterval(() => checkDreams().then((wrote) => wrote && push.notify({
    title: 'Athena · Notebook',
    body: 'A new page is waiting in Today.',
    tag: 'dream'
  }).catch(() => {})), 5 * 60000);
  dreamTimer.unref?.();
  const breaks = createBreaks({
    profile: () => db.profile,
    foreground,
    clock,
    observe: learning.begin,
    endObservation: learning.stop
  });
  function authenticate(key, remote) {
    if (!remote && key === ownerKey) return 'owner';
    if (remote && key) return db.phones.find((p) => p.hash === hash(key))?.id;
  }
  function pair(code, label) {
    check(
      pairing && Date.now() < pairing.expires && pairing.attempts-- > 0 && code === pairing.code,
      'Invalid or expired code. Create another on your PC.'
    );
    pairing = null;
    const key = token();
    const id = randomUUID();
    db.phones.push({
      id,
      hash: hash(key),
      name: String(label || 'Phone')
        .trim()
        .slice(0, 40)
    });
    save();
    return { key, state: state(id) };
  }
  function visibleDevices(id) {
    return db.devices.filter((d) => id === 'owner' || d.shared);
  }
  function state(id) {
    const owner = id === 'owner';
    const { provider, model, url } = db.config;
    return {
      rev,
      owner,
      profile: db.profile,
      solo: solo(id),
      agenda: agenda.entries(id),
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      history: owner ? space(id).history : space(id).history.filter((t) => !t.personal),
      memories: space(id).memories,
      config: { provider, model, cloud: Boolean(providers[provider].env) },
      engines: { ...available(), parakeet: hasParakeet(), vision: hasVision(), wake: hasWake() },
      pushKey: push.vapidPublicKey(),
      devices: visibleDevices(id).map(({ id, type, name, mode, shared }) => ({
        id,
        type,
        name,
        mode,
        shared
      })),
      ...(owner
        ? {
            learning: learning.view(),
            shareScene: db.shareScene === true,
            permissions: db.permissions,
            scopes,
            phoneUrl,
            lanActive: !!phonePin,
            phones: db.phones.map(({ id, name }) => ({ id, name })),
            providers,
            url,
            hasKey: !!providerKey(db.config),
            localFallback: db.config.localFallback === true,
            routines: routines.map((r) => r.name),
            loops: loops.view(),
            calendar: calendar.todayAndTomorrow().slice(0, 6).map(({ uid, title, start, end, allDay, location, feed }) => ({ uid, title, start, end, allDay, location, feed })),
            calendarFeeds: calendar.summary(),
            weather: weather.summary() || null,
            weatherPlace: weather.config(),
            receipts: db.receipts.slice(-20),
            inbox: capture().count({ space: 'shared' }),
            skills: skills.map(({ slug, name, phrases, scopes, errors, valid, schedule }) => ({
              slug,
              name,
              phrases,
              scopes,
              valid,
              errors,
              schedule: schedule || null,
              mode: db.skillPermissions?.[slug] || 'inherit'
            })),
            clipboardCount: db.clipboard?.items?.length || 0,
            screenTimeline: db.profile.screenTimeline === true,
            speakers: speakers.list(),
            speakerThreshold: db.speakers?.threshold ?? 0.86,
            feeds: feeds.items({ limit: 8 }),
            feedList: feeds.listFeeds(),
            feedCount: feeds.items({ limit: 60 }).length,
            pushes: push.list(),
            journal: journal.view(),
            dream: dreams.latest(),
            dreamCount: dreams.list({ limit: 60 }).length,
            ambient: ambient?.status() || { running: false, count: 0 },
            mcpServers: mcpClient.listServers(),
            proactive: governor.state(),
            acorns: acorns.list(),
            pallas: pallas.state(),
            almanac: (() => {
              const summary = almanac.state();
              return { tracked: summary.tracked, noteCount: summary.notes, notes: almanac.list({ limit: 5 }) };
            })(),
            watchwords: watchwords.list(),
            watchHits: watchwords.hits({ limit: 5 }),
            letter: letters.latest(),
            letters: letters.list({ limit: 6 }),
            lastAction: db.lastAction || null,
            dnd: (() => {
              const nowMs = clock ? +clock() : Date.now();
              const until = Number(db.dndUntil) || 0;
              return { active: until > nowMs, until: until > nowMs ? until : 0 };
            })(),
            focusReceipt: db.focusReceipts?.at?.(-1) || null,
            vault: { path: vault.getPath(), auto: vault.isAuto(), lastExport: vault.status().lastExport, lastCount: vault.status().lastCount },
            receiptsSummary: summarizeReceipts(db),
            aliases: aliases.list(),
            groups: groups.list(),
            sky: (() => {
              const cfg = weather.config();
              if (!Number.isFinite(cfg.lat) || !Number.isFinite(cfg.lon)) return null;
              const now = clock ? clock() : new Date();
              return skyLine(now, { lat: cfg.lat, lon: cfg.lon, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
            })(),
            dictation: (() => {
              const c = desktopCaps();
              return {
                canDictate: c.canDictate,
                canInsert: c.canInsert,
                injection: c.injection,
                injectionNote: c.injectionNote,
                recording: c.recording,
                clipboard: c.clipboardWrite
              };
            })()
          }
        : {})
    };
  }
  function memorize(id, text) {
    const fact = text.trim().replace(/[.!]+$/, '');
    check(fact && fact.length <= 250, 'Memories can be up to 250 characters.');
    check(
      !/\b(?:password|passcode|api key|private key|seed phrase|access token)\b/i.test(fact),
      'Please keep secrets out of memory.'
    );
    if (!space(id).memories.some((m) => normalize(m.text) === normalize(fact))) {
      check(space(id).memories.length < 60, 'Memory is full. Remove an old note first.');
      space(id).memories.push({ id: randomUUID(), text: fact });
      save();
    }
  }
  function ensureAccess(id, scope) {
    const desktop = Object.hasOwn(scopes, scope);
    const target = visibleDevices(id).find((d) => d.id === scope);
    check(desktop ? id === 'owner' : target, 'This control is only available on the host PC.');
    const mode = desktop ? db.permissions[scope] || 'ask' : target.mode;
    check(mode !== 'off', 'Access is blocked in Devices.');
    return mode;
  }
  function recordReceipt(entry) {
    db.receipts.push({ id: randomUUID(), at: Date.now(), ...entry });
    if (db.receipts.length > 200) db.receipts = db.receipts.slice(-200);
    save();
  }
  async function dispatch(id, cmd, approved = false) {
    if (cmd.reply) return cmd;
    let mode = 'allow';
    if (cmd.scope != null) mode = ensureAccess(id, cmd.scope);
    if ((mode === 'ask' || cmd.forceAsk) && !approved) {
      const ticket = token();
      for (const [k, t] of pending) if (Date.now() > t.expires || t.id === id) pending.delete(k);
      cmd.phrase ??= cmd.label;
      pending.set(ticket, { id, cmd, expires: Date.now() + 60000 });
      return { ticket, reply: cmd.label, approval: true, phrase: cmd.phrase };
    }
    try {
      const output = await cmd.execute();
      if (!cmd.noWrap)
        recordReceipt({
          source: cmd.source || 'command',
          scope: cmd.scope || 'host',
          label: cmd.label,
          ok: true,
          verified: cmd.verified || 'accepted'
        });
      return { reply: output };
    } catch (e) {
      if (!cmd.noWrap)
        recordReceipt({
          source: cmd.source || 'command',
          scope: cmd.scope || 'host',
          label: cmd.label || 'action',
          ok: false,
          verified: 'failed',
          detail: String(e?.message || '').slice(0, 160)
        });
      if (e instanceof InputError) throw e;
      throw new InputError('That action failed. Check the app, device connection and OS permissions.');
    }
  }

  function skillStepsFor(skill, id) {
    return skill.steps.map((step) => {
      if (step.do === 'command') {
        return {
          scope: step.scope,
          label: step.text,
          execute: async () => {
            const cmd = await route(step.text, visibleDevices(id), id === 'owner' ? routines : []);
            if (!cmd || cmd.reply) throw new InputError('A skill step is not a built-in action.');
            ensureAccess(id, cmd.scope);
            return cmd.execute();
          }
        };
      }
      if (step.do === 'device') {
        const d = visibleDevices(id).find((x) => x.id === step.deviceId);
        if (!d) throw new InputError('A device in that skill is unavailable.');
        return {
          scope: d.id,
          label: (step.state === 'on' ? 'turn on ' : step.state === 'off' ? 'turn off ' : 'check ') + d.name,
          execute: () => sendDevice(d, step.state, step.brightness)
        };
      }
      if (step.do === 'routine') {
        const r = routines.find((x) => normalize(x.name) === normalize(step.name));
        if (!r) throw new InputError('A routine in that skill is missing.');
        return {
          scope: 'routines',
          label: 'run ' + r.name,
          execute: () => launch(r.program, r.args)
        };
      }
      if (step.do === 'agenda') {
        const body =
          step.kind === 'timer'
            ? { action: 'add', kind: 'timer', title: step.title, duration: step.minutes * 60000 }
            : { action: 'add', kind: 'task', title: step.title };
        return {
          scope: null,
          label: (step.kind === 'timer' ? 'start ' + step.minutes + ' minute timer ' : 'add task ') + step.title,
          execute: async () => {
            agenda.change(id, body);
            save();
          }
        };
      }
      if (step.do === 'note') {
        return {
          scope: null,
          label: 'note: ' + step.text.slice(0, 60),
          execute: async () => {
            const lane = (db.skillNotes[skill.slug] ??= []);
            lane.push({ text: step.text, at: Date.now() });
            if (lane.length > 20) db.skillNotes[skill.slug] = lane.slice(-20);
            save();
          }
        };
      }
      throw new InputError('Unsupported skill step.');
    });
  }

  function skillCommand(skill, id) {
    const override = db.skillPermissions?.[skill.slug];
    check(override !== 'off', 'That skill is turned off in Settings.');
    const steps = skillStepsFor(skill, id);
    const scoped = steps.filter((s) => s.scope != null);
    let askScope = null;
    let firstScope = null;
    for (const s of scoped) {
      const mode = ensureAccess(id, s.scope);
      if (!firstScope) firstScope = s.scope;
      if (mode === 'ask' && !askScope) askScope = s.scope;
    }
    const cmd = {
      scope: askScope || firstScope,
      forceAsk: override === 'ask',
      noWrap: true,
      source: 'skill:' + skill.slug,
      skill: skill.slug,
      label: 'Run ' + skill.name + ': ' + steps.map((s) => s.label).join('; '),
      phrase: skill.name,
      steps,
      execute: () => executeSteps(id, steps, 'skill:' + skill.slug)
    };
    return cmd;
  }

  async function executeSteps(id, steps, source) {
    const receipts = [];
    for (const s of steps) {
      try {
        const output = await s.execute();
        receipts.push({
          label: s.label,
          ok: true,
          verified: 'accepted',
          scope: s.scope || 'host',
          ...(s.expose && typeof output === 'string' && output ? { detail: output.slice(0, 400) } : {})
        });
      } catch (e) {
        receipts.push({ label: s.label, ok: false, verified: 'failed', scope: s.scope || 'host', detail: String(e?.message || '').slice(0, 160) });
        break;
      }
    }
    for (const r of receipts) recordReceipt({ source, ...r });
    return composeReply(receipts);
  }

  async function houseStatus() {
    const homes = visibleDevices('owner').filter((d) => d.type === 'home').slice(0, 5);
    if (!homes.length) return { results: [], text: formatHouse([]) };
    const results = await Promise.all(
      homes.map(async (d) => {
        try {
          const raw = await Promise.race([
            sendDevice(d, 'status'),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 7000).unref?.())
          ]);
          return { id: d.id, name: d.name, state: parseStatusReply(d.name, raw) };
        } catch {
          return { id: d.id, name: d.name, error: 'unreachable' };
        }
      })
    );
    return { results, text: formatHouse(results) };
  }

  function runSelfCheck() {
    const now = clock ? clock() : new Date();
    const feedList = feeds.listFeeds();
    const ambientStatus = ambient?.status ? ambient.status() : { running: false, count: 0 };
    return buildSelfCheck({
      engines: { ...available(), parakeet: hasParakeet(), vision: hasVision(), wake: hasWake() },
      counts: {
        devices: db.devices?.length || 0,
        phones: db.phones?.length || 0,
        memories: db.memories?.length || 0,
        history: db.history?.length || 0,
        inbox: capture().count({ space: 'shared' }),
        aliases: aliases.list().length,
        groups: groups.list().length,
        watchwords: watchwords.list().length,
        skills: skills.filter((s) => s.valid).length,
        mcpServers: mcpClient.listServers().length,
        feeds: feedList.length,
        feedErrors: feedList.filter((f) => f.error).length,
        calendarFeeds: calendar.summary().length
      },
      features: {
        vaultConfigured: Boolean(vault.getPath()),
        vaultAuto: vault.isAuto() === true,
        ambientRunning: ambientStatus.running === true,
        ambientFrames: ambientStatus.count || 0,
        clipboardHistory: db.profile.clipboardHistory === true,
        screenTimeline: db.profile.screenTimeline === true,
        timelineDays: Number(db.profile.timelineDays) || 0,
        briefAt: typeof db.profile.briefAt === 'string' ? db.profile.briefAt : '',
        lanActive: Boolean(phonePin)
      },
      clock: () => now
    });
  }

  async function groupCommand(id, group, verb, brightness) {
    const members = group.deviceIds
      .map((did) => visibleDevices(id).find((d) => d.id === did))
      .filter(Boolean);
    if (!members.length) return { reply: 'That group has no devices available here.' };
    const steps = [];
    let askScope = null;
    let firstScope = null;
    for (const d of members) {
      let mode;
      try {
        mode = ensureAccess(id, d.id);
      } catch (e) {
        return { reply: 'Nothing was changed: ' + e.message };
      }
      if (mode === 'ask' && !askScope) askScope = d.id;
      if (!firstScope) firstScope = d.id;
      const label =
        brightness !== undefined
          ? 'set ' + d.name + ' to ' + brightness + '%'
          : (verb === 'on' ? 'turn on ' : 'turn off ') + d.name;
      steps.push({ scope: d.id, label, execute: () => sendDevice(d, verb, brightness) });
    }
    const what =
      brightness !== undefined ? 'set ' + group.name + ' to ' + brightness + '%' : 'turn ' + verb + ' ' + group.name;
    const label = what.charAt(0).toUpperCase() + what.slice(1) + ' (' + members.length + ' devices)';
    return dispatch(id, {
      scope: askScope || firstScope,
      forceAsk: Boolean(askScope),
      noWrap: true,
      source: 'group:' + group.name,
      label,
      phrase: what,
      execute: () => executeSteps(id, steps, 'group:' + group.name)
    });
  }

  function addGroupFrom(id, name, deviceNames) {
    const devices = visibleDevices(id);
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new InputError('Group needs a name.');
    if (devices.some((d) => normalizeGroup(d.name) === normalizeGroup(cleanName)))
      throw new InputError('That name is already a device. Choose another group name.');
    const ids = [];
    for (const raw of deviceNames) {
      const match = devices.find((d) => normalizeGroup(d.name) === normalizeGroup(raw));
      if (!match) throw new InputError('I could not find device “' + String(raw).trim().slice(0, 40) + '”.');
      ids.push(match.id);
    }
    try {
      return groups.add({ name: cleanName, deviceIds: ids });
    } catch (e) {
      throw new InputError(e.message || 'Could not add group.');
    }
  }

  function plannerCapabilities() {
    const list = [
      { do: 'device.control', fields: '{"device": string, "state": "on"|"off"|"status", "brightness"?: 0-100}' },
      { do: 'audio.set', fields: '{"level": 0-100}' },
      { do: 'audio.media', fields: '{"action": "play pause"|"next track"|"previous track"}' },
      { do: 'app.open', fields: '{"name": string}' },
      { do: 'routine.run', fields: '{"name": string}' },
      { do: 'agenda.timer', fields: '{"minutes": 1-1440, "title": string}' }
    ];
    for (const s of skills.filter((x) => x.valid).slice(0, 20))
      list.push({ do: 'skill.run', fields: '{"slug": "' + s.slug + '"}' });
    return list;
  }

  async function resolvePlanCall(id, call) {
    const refuse = (why) => ({ refuse: true, why });
    if (call.do === 'device.control') {
      const d = visibleDevices(id).find((x) => normalize(x.name) === normalize(String(call.device || '')));
      if (!d) return refuse('I couldn’t find that device.');
      const state = call.state;
      if (!['on', 'off', 'status'].includes(state)) return refuse('Unsupported device state.');
      let brightness;
      if (call.brightness !== undefined) {
        brightness = Number(call.brightness);
        if (!Number.isInteger(brightness) || brightness < 0 || brightness > 100)
          return refuse('Brightness must be 0 to 100.');
      }
      return {
        scope: d.id,
        label: state === 'status' ? 'check ' + d.name : brightness !== undefined ? 'set ' + d.name + ' to ' + brightness + '%' : (state === 'on' ? 'turn on ' : 'turn off ') + d.name,
        execute: () => sendDevice(d, state, brightness)
      };
    }
    if (call.do === 'audio.set') {
      const level = Number(call.level);
      if (!Number.isInteger(level) || level < 0 || level > 100) return refuse('Volume must be 0 to 100.');
      return {
        scope: 'audio',
        label: 'set volume to ' + level + '%',
        execute: () => controlAudio('volume', level)
      };
    }
    if (call.do === 'audio.media') {
      const action = String(call.action || '');
      if (!['play pause', 'next track', 'previous track'].includes(action)) return refuse('Unsupported media action.');
      return { scope: 'audio', label: action, execute: () => controlAudio(action) };
    }
    if (call.do === 'app.open') {
      const name = normalize(String(call.name || '')).slice(0, 60);
      if (!name) return refuse('Which app?');
      const open = await appAction(name);
      if (!open) return refuse('I couldn’t find that app.');
      return { scope: 'apps', label: 'open ' + name, execute: open };
    }
    if (call.do === 'routine.run') {
      const r = routines.find((x) => normalize(x.name) === normalize(String(call.name || '')));
      if (!r) return refuse('I couldn’t find that routine.');
      return { scope: 'routines', label: 'run ' + r.name, execute: () => launch(r.program, r.args) };
    }
    if (call.do === 'agenda.timer') {
      const minutes = Number(call.minutes);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) return refuse('Timer must be 1 to 1440 minutes.');
      const title = String(call.title || 'Timer').slice(0, 120) || 'Timer';
      return {
        scope: null,
        label: 'start a ' + minutes + ' minute timer',
        execute: async () => {
          agenda.change(id, { action: 'add', kind: 'timer', title, duration: Math.round(minutes * 60000) });
          save();
        }
      };
    }
    if (call.do === 'mcp.call') {
      const server = mcpClient
        .listServers()
        .find((s) => s.id === call.server || normalize(s.name) === normalize(String(call.server || '')));
      const tool = String(call.tool || '').trim().slice(0, 80);
      if (!server || !tool) return refuse('I couldn’t find that MCP server or tool.');
      const args = call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
      return {
        scope: 'mcp',
        label: 'MCP ' + server.name + ' ' + tool,
        expose: true,
        execute: async () => {
          const result = await mcpClient.call(server.id, tool, args);
          if (result.isError) throw new InputError(String(result.text || 'MCP tool failed.').slice(0, 160));
          return result.text || 'Done.';
        }
      };
    }
    if (call.do === 'skill.run') {
      const skill = skills.find((s) => s.valid && s.slug === call.slug);
      if (!skill) return refuse('I couldn’t find that skill.');
      const cmd = skillCommand(skill, id);
      return { ...cmd, scope: cmd.scope, label: cmd.label, execute: cmd.execute };
    }
    return refuse('That action is not available.');
  }

  async function runPlan(id, calls) {
    const steps = [];
    for (const call of calls.slice(0, 3)) {
      const resolved = await resolvePlanCall(id, call);
      if (resolved.refuse) {
        recordReceipt({ source: 'plan', scope: 'policy', label: String(call.do), ok: false, verified: 'blocked', detail: resolved.why });
        return { reply: 'Nothing was changed: ' + resolved.why };
      }
      steps.push(resolved);
    }
    if (!steps.length) return null;
    let askScope = null;
    let firstScope = null;
    for (const s of steps) {
      if (s.scope == null) continue;
      let mode;
      try {
        mode = ensureAccess(id, s.scope);
      } catch (e) {
        recordReceipt({ source: 'plan', scope: s.scope, label: s.label, ok: false, verified: 'blocked', detail: e.message });
        return { reply: 'Nothing was changed: ' + e.message };
      }
      if (mode === 'ask' && !askScope) askScope = s.scope;
      if (!firstScope) firstScope = s.scope;
    }
    const result = await dispatch(id, {
      scope: askScope || firstScope,
      forceAsk: !!askScope,
      noWrap: true,
      source: 'plan',
      label: steps.map((s) => s.label).join(', '),
      phrase: steps.map((s) => s.label).join(' '),
      execute: () => executeSteps(id, steps, 'plan')
    });
    if (id === 'owner' && !result.approval) {
      db.lastAction = { kind: 'plan', calls, at: clock ? +clock() : Date.now() };
      save();
    }
    return result;
  }
  async function ask(id, body, linked) {
    const rawText = body.text?.trim();
    check(rawText && rawText.length <= 1500, 'Enter a message of up to 1,500 characters.');
    const skipAlias = /^(?:correct |alias |forget alias|remove alias|delete alias)/i.test(rawText);
    const text = skipAlias ? rawText : aliases.apply(rawText);
    const simple = text.replace(/^(?:hey[, ]+)?athena[, ]+/i, '').trim();
    if (id === 'owner' && /^(?:pause|stop|disable) (?:automatic )?learning[.!]?$/i.test(simple)) {
      await handle(id, 'learning', { enabled: false });
      return { reply: 'Learning is paused. You can enable it again in Memory.' };
    }
    if (body.reminderDraft) check(body.solo === solo(id), 'Your chat changed. Ask again in this chat.');
    if (id === 'owner') {
      const nowMs = clock ? +clock() : Date.now();
      if (db.lastActiveAt && nowMs - db.lastActiveAt > 30 * 60000) db.awaySince = db.lastActiveAt;
      db.lastActiveAt = nowMs;
      save();
    }
    if (id === 'owner') {
      const habitUndo = simple.match(
        /^(?:undo\s+(?:my\s+)?(?:habit\s+)?(.+?)|mark\s+(?:the\s+|my\s+)?(?:habit\s+)?(.+?)\s+(?:as\s+)?not\s+done(?:\s+today)?|uncheck\s+(?:the\s+|my\s+)?(?:habit\s+)?(.+?)(?:\s+today)?|i\s+didn'?t\s+(?:do\s+)?(?:my\s+)?(?:habit\s+)?(.+?)(?:\s+today)?)[.!]*$/i
      );
      if (habitUndo) {
        const raw = String(habitUndo[1] || habitUndo[2] || habitUndo[3] || habitUndo[4] || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const view = journal.today();
        const habit = raw ? view.habits.find((h) => h.name.toLowerCase() === raw) : null;
        if (habit) {
          if (!habit.value) return { reply: 'Habit “' + habit.name + '” is not checked off today.' };
          journal.setHabit(habit.id, { value: 0 });
          return { reply: 'Cleared habit “' + habit.name + '” for today.' };
        }
      }
      const habitIncrement = simple.match(
        /^(?:log|add|record)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:of\s+)?(?:habit\s+)?(.+?)(?:\s+today)?[.!]*$/i
      );
      if (habitIncrement) {
        const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
        const amount = words[habitIncrement[1].toLowerCase()] ?? Number(habitIncrement[1]);
        const raw = habitIncrement[2].replace(/\s+/g, ' ').trim().toLowerCase();
        const view = journal.today();
        const habit = raw ? view.habits.find((h) => h.name.toLowerCase() === raw) : null;
        if (habit) {
          if (habit.kind !== 'count') {
            return { reply: 'Habit “' + habit.name + '” is a yes/no habit — say “I did ' + habit.name + '” to check it off.' };
          }
          if (!Number.isInteger(amount) || amount < 1) return { reply: 'Say how many to add, like “log 2 ' + habit.name + '”.' };
          const current = Number(habit.value) || 0;
          const cap = Number(habit.target) || current + amount;
          const next = Math.min(cap, current + amount);
          if (next === current) {
            return { reply: 'Habit “' + habit.name + '” is already at its target (' + cap + ') for today.' };
          }
          journal.setHabit(habit.id, { value: next });
          return { reply: 'Logged ' + amount + ' for “' + habit.name + '” — ' + next + '/' + cap + '.' };
        }
      }
      const habitStreak = simple.match(
        /^(?:(?:what(?:'s| is)|how long is|show|check)\s+(?:my\s+|the\s+)?(?:(?:current|habit)\s+)?streak(?:\s+(?:for|of))?\s+(.+?)|(?:(?:my|the)\s+)?(?:habit\s+)?streak(?:\s+(?:for|of))?\s+(.+?))[?.!]*$/i
      );
      if (habitStreak) {
        const raw = String(habitStreak[1] || habitStreak[2] || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const view = journal.today();
        const habit = raw ? view.habits.find((h) => h.name.toLowerCase() === raw) : null;
        if (habit) {
          const count = journal.streak(habit.id);
          return {
            reply:
              'Your “' +
              habit.name +
              '” streak is ' +
              count +
              (count === 1 ? ' day.' : ' days.')
          };
        }
      }
      const habitDone = simple.match(
        /^(?:mark\s+(?:the\s+|my\s+)?(?:habit\s+)?(.+?)\s+(?:as\s+)?(?:done|complete|completed)(?:\s+today)?|check\s+off\s+(?:the\s+|my\s+)?(?:habit\s+)?(.+?)(?:\s+today)?|complete\s+(?:the\s+|my\s+)?(?:habit\s+)?(.+?)(?:\s+today)?|i\s+did\s+(?:my\s+)?(?:habit\s+)?(.+?)(?:\s+today)?)[.!]*$/i
      );
      if (habitDone) {
        const raw = String(habitDone[1] || habitDone[2] || habitDone[3] || habitDone[4] || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const view = journal.today();
        const habit = raw ? view.habits.find((h) => h.name.toLowerCase() === raw) : null;
        if (habit) {
          if (habit.done) return { reply: 'Habit “' + habit.name + '” is already done today.' };
          const value = habit.kind === 'count' ? habit.target || 1 : 1;
          journal.setHabit(habit.id, { value });
          return { reply: 'Checked off habit “' + habit.name + '”.' };
        }
      }
      const loopEdit = simple.match(/^(?:change|rename|edit|update)\s+(?:the\s+)?loop\s+(?:about\s+|for\s+)?(.+?)\s+to\s+(.+)$/i);
      if (loopEdit) {
        const query = loopEdit[1].trim().toLowerCase();
        const next = loopEdit[2].trim().replace(/[.!]+$/, '');
        if (next.length < 3) return { reply: 'Write at least a few words for the loop.' };
        const items = loops.view().items.filter((l) => ['open', 'candidate'].includes(l.state));
        const matches = items.filter(
          (l) => l.text.toLowerCase() === query || l.text.toLowerCase().includes(query)
        );
        if (matches.length !== 1) {
          return {
            reply: matches.length
              ? 'More than one loop matches that — use the pencil in Today.'
              : 'No open loop matches that.'
          };
        }
        const loop = matches[0];
        loops.change(loop.id, { action: 'edit', text: next, version: loop.version });
        return { reply: 'Loop changed to “' + next + '”.' };
      }
    }
    const plan = agenda.ask(id, simple, body.reminderDraft);
    if (plan) return plan;
    if (id === 'owner') {
      const loopReply = loops.answer(simple);
      if (loopReply) return loopReply;
    }
    let learned = 0;
    if (id === 'owner' && !linked && !/^(?:please )?remember /i.test(simple)) {
      const direct = learning.answer(simple);
      if (!/^(?:what (?:will|am) i|what do you (?:think|predict)|what(?:'s| is) next)/i.test(simple)) {
        learned = learning.message(simple, body.voice === true ? 'Voice' : 'Chat');
      }
      if (direct) return { reply: direct };
    }
    const result = await respond(id, body, text, simple, linked);
    if (id === 'owner') pallas.interaction();
    if (id === 'owner' && !linked) {
      const candidate = loops.observe(simple, body.voice === true ? 'voice' : 'chat');
      if (candidate) result.loopCandidate = candidate;
      const suggestion = loops.detectClose(simple);
      if (suggestion) result.loopSuggestion = suggestion;
    }
    if (
      linked &&
      (body.observations?.screen || body.observations?.camera) &&
      /\b(camera|webcam|screen|see|looking|what am i doing)\b/i.test(simple)
    )
      result.privateReply = true;
    if (learned) result.learned = learned;
    return result;
  }
  async function respond(id, body, text, simple, linked) {
    if (/^(?:help|what can i ask|what can you do|show commands|what can you say)[?.!]*$/i.test(simple)) {
      await skillsReady;
      const cfg = weather.config();
      return {
        reply: buildHelp({
          devices: visibleDevices(id),
          routines: id === 'owner' ? routines : [],
          skills: id === 'owner' ? skills.filter((s) => s.valid) : [],
          hasWeather: Number.isFinite(cfg.lat),
          hasCalendar: calendar.summary().length > 0,
          hasFeeds: feeds.items({ limit: 1 }).length > 0,
          hasLoops: id === 'owner' && loops.view().items.length > 0,
          hasAliases: id === 'owner' && aliases.list().length > 0,
          hasWatchwords: id === 'owner' && watchwords.list().length > 0,
          hasMcp: id === 'owner' && mcpClient.listServers().length > 0
        }).reply
      };
    }
    if (/^(?:how is the house|house status|check the house|how are the lights|what(?:'s| is) the house like)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'House status is only available on the host PC.' };
      return { reply: (await houseStatus()).text };
    }
    if (/^(?:self[- ]?check|run (?:a )?(?:self[- ]?check|diagnostics)|diagnostics|system check)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Diagnostics are only available on the host PC.' };
      return { reply: formatSelfCheck(runSelfCheck()) };
    }
    if (/^(?:device groups|list groups|groups|my groups)[?.!]*$/i.test(simple)) {
      const list = groups.list();
      if (!list.length) return { reply: 'No device groups yet. Say “create group office with desk lamp and floor lamp”.' };
      const names = (g) =>
        g.deviceIds
          .map((did) => visibleDevices(id).find((d) => d.id === did)?.name)
          .filter(Boolean)
          .join(', ');
      return {
        reply:
          'Groups: ' +
          list
            .slice(0, 8)
            .map((g) => g.name + ' (' + (names(g) || 'no available devices') + ')')
            .join('; ') +
            '.'
      };
    }
    const groupAdd = simple.match(
      /^(?:create|make|add) (?:a )?(?:device )?group (?:called |named )?(.+?) (?:with|for|from|including)\s+(.+?)[.!]*$/i
    );
    if (groupAdd) {
      const memberNames = groupAdd[2].split(/\s*(?:,|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);
      try {
        const item = addGroupFrom(id, groupAdd[1], memberNames);
        return { reply: 'Group “' + item.name + '” saved with ' + item.deviceIds.length + ' device' + (item.deviceIds.length === 1 ? '' : 's') + '.' };
      } catch (e) {
        return { reply: e.message };
      }
    }
    const groupRemove = simple.match(/^(?:remove|delete|forget) group (.+?)[.!]*$/i);
    if (groupRemove && id === 'owner') {
      return { reply: groups.removeByName(groupRemove[1]) ? 'Group removed.' : 'No group with that name.' };
    }
    const groupTurn = simple.match(/^(turn|switch) (on|off) (.+?)[.!]*$/i);
    if (groupTurn) {
      const group = groups.resolve(groupTurn[3]);
      if (group) return groupCommand(id, group, groupTurn[2].toLowerCase());
    }
    const groupDim = simple.match(/^(?:set|dim) (.+?) to (\d{1,3})(?:%| percent)?[.!]*$/i);
    if (groupDim) {
      const group = groups.resolve(groupDim[1]);
      if (group) {
        const level = Number(groupDim[2]);
        if (level < 1 || level > 100) return { reply: 'Choose a brightness between 1 and 100 percent.' };
        return groupCommand(id, group, 'on', level);
      }
    }
    const aliasBody = simple.match(/^(?:alias|correct)\s+(.+)$/i);
    if (aliasBody && id === 'owner') {
      const parts = aliasBody[1].match(/^(.+?)\s+(?:to|as|means?)\s+(.+)$/i);
      const unquote = (s) => s.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
      if (parts) {
        try {
          const item = aliases.add(unquote(parts[1]), unquote(parts[2]));
          return { reply: 'Alias saved: “' + item.from + '” → “' + item.to + '”.' };
        } catch (e) {
          return { reply: e.message };
        }
      }
    }
    const aliasForget = simple.match(/^(?:forget|remove|delete) alias\s+(.+)$/i);
    if (aliasForget && id === 'owner') {
      const from = aliasForget[1].trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
      return { reply: aliases.removeByFrom(from) ? 'Forgot alias “' + from.toLowerCase() + '”.' : 'No such alias.' };
    }
    if (/^(?:aliases|list aliases|speech dictionary|my aliases)[?.!]*$/i.test(simple)) {
      const list = aliases.list();
      return {
        reply: list.length
          ? 'Aliases: ' + list.slice(0, 10).map((a) => '“' + a.from + '” → “' + a.to + '”').join('; ') + '.'
          : 'No speech aliases yet. Say “alias <phrase> to <replacement>”.'
      };
    }
    const saveThis = simple.match(/^(?:please )?remember (?:that )?(.+)$/i);
    if (saveThis) {
      memorize(id, saveThis[1]);
      return { reply: "I've saved that in memory." };
    }
    if (/^(?:what do you remember(?: about me)?|list memor(?:y|ies))[?.!]*$/i.test(simple)) {
      return {
        reply: space(id).memories.length
          ? space(id)
              .memories.map((m) => m.text)
              .join('. ') + '.'
          : "I haven't saved any memories yet."
      };
    }
    const { camera, screen } = body.observations || {};
    const activity = id === 'owner' && breaks.status().activity;
    const scene = [
      screen && 'Screen — ' + screen,
      camera && 'Camera — ' + camera,
      activity && 'Current activity estimate — ' + activity
    ]
      .filter(Boolean)
      .join('\n');
    if (
      /^what(?:'s| is) (?:on my screen|on the screen|in the camera|on camera|on my camera)[?.!]*$/i.test(
        simple
      ) ||
      /^what (?:can|do) you see (?:on|through|in) (?:my |the )?(?:camera|screen)(?: in detail)?[?.!]*$/i.test(
        simple
      ) ||
      /^(?:please )?(?:describe|check|show me) (?:what(?:'s| is) (?:on|in) )?(?:my |the )?(?:camera|webcam|screen)(?: view| feed| snapshot)?(?: in detail)?[?.!]*$/i.test(
        simple
      )
    ) {
      const display = /screen/i.test(simple);
      return {
        reply:
          (display ? screen : camera) ||
          'I don’t have a current view of your ' + (display ? 'screen.' : 'camera.')
      };
    }
    if (
      /^(?:what can you see|what do you see|what am i doing|describe what you see)(?: right now| now| in detail)?[?.!]*$/i.test(
        simple
      )
    ) {
      return { reply: scene ? 'My best guess is this. ' + scene : 'Share your screen or camera first.' };
    }
    if (
      id === 'owner' &&
      /^(?:when (?:is|should i take) my (?:next )?break|how long (?:have i been (?:on (?:my |the )?(?:pc|computer)|active)|until my (?:next )?break))[?.!]*$/i.test(
        simple
      )
    ) {
      const { enabled, elapsed } = breaks.status();
      return {
        reply: enabled
          ? 'I’ve counted ' +
            elapsed +
            ' minutes. Your next reminder is in about ' +
            Math.max(0, db.profile.minutes - elapsed) +
            ' active minutes.'
          : 'Break reminders are paused in Settings.'
      };
    }
    if (/^what(?:'s| is) my name[?.!]*$/i.test(simple) && db.profile.name)
      return { reply: 'Your name is ' + db.profile.name + '.' };
    const noteMatch = simple.match(/^(?:note that|make a note(?: that)?|note down|write down)[: ]+(.+)$/i);
    if (noteMatch) {
      capture().add({
        space: 'shared',
        kind: 'note',
        body: noteMatch[1],
        tags: mergeTags('', extractHashtags(noteMatch[1])),
        source: 'voice'
      });
      save();
      return { reply: 'Saved to your inbox.' };
    }
    const saveLink = simple.match(/^(?:save|bookmark) (https?:\/\/\S+)$/i);
    if (saveLink) {
      try {
        const page = await fetchLink(saveLink[1]);
        capture().add({ space: 'shared', kind: 'link', title: page.title, body: page.text, url: page.url, source: 'voice' });
        save();
        return { reply: 'Saved: ' + page.title + '.' };
      } catch (e) {
        return { reply: e.message || 'I could not save that link.' };
      }
    }
    const searchNotes = simple.match(/^(?:search (?:my )?(?:notes|inbox)(?: for)?|what did i save about)[: ]+(.+)$/i);
    if (searchNotes) {
      const hits = capture().search(searchNotes[1], { space: 'shared', limit: 3 });
      return {
        reply: hits.length
          ? hits.map((h) => h.title + (h.snippet ? ': ' + h.snippet.replace(/[\[\]]/g, '') : '')).join('. ').slice(0, 480) + '.'
          : 'Nothing saved matches that.'
      };
    }
    if (/^(?:what did i copy(?: earlier)?|clipboard history|show (?:my )?clipboard history|what(?:'s| is) (?:on|in) my clipboard(?: history)?)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Clipboard history is only available on the host PC.' };
      if (db.profile.clipboardHistory !== true) return { reply: 'Clipboard history is turned off in Settings.' };
      const items = clipboard.list().slice(0, 3);
      return {
        reply: items.length ? items.map((i) => i.text.slice(0, 120)).join(' · ') + '.' : 'No recent copies yet.'
      };
    }
    if (/^clear (?:my )?clipboard history[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Clipboard history is only available on the host PC.' };
      clipboard.clear();
      return { reply: 'Clipboard history cleared.' };
    }
    if (/^(?:where was i|what was i doing earlier|what did i do earlier)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Screen timeline is only available on the host PC.' };
      const now = clock ? +clock() : Date.now();
      const rows = capture().timelineRecent({ since: now - 2 * 3600000, limit: 5 });
      return {
        reply: rows.length
          ? 'Earlier: ' + rows.slice(0, 3).map((r) => r.text.slice(0, 140)).join(' · ') + '.'
          : 'No recent screen timeline saved. Turn on Remember screen captions in Settings while sharing your screen.'
      };
    }
    const timelineQuery = simple.match(/^(?:when did i see|search timeline for)[: ]+(.+)$/i);
    if (timelineQuery) {
      if (id !== 'owner') return { reply: 'Screen timeline is only available on the host PC.' };
      const rows = capture().timelineSearch(timelineQuery[1], { limit: 5 });
      return {
        reply: rows.length
          ? rows
              .slice(0, 3)
              .map((r) => new Date(r.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + ' — ' + r.text.slice(0, 120))
              .join(' · ') + '.'
          : 'Nothing in the saved screen timeline matches that.'
      };
    }
    if (/^(?:what did you notice yesterday|read (?:me )?your (?:dream|notebook)|what(?:'s| is) in your notebook)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'The notebook is only available on the host PC.' };
      const latest = dreams.latest();
      return { reply: latest ? latest.text : 'No notebook entries yet. They are written in the evening after a day with activity.' };
    }
    if (/^(?:how was my week|weekly review|week summary)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const sum = journal.weeklySummary();
      const parts = [];
      if (sum.moodAvg !== null) parts.push('Mood averaged ' + sum.moodAvg + '/5');
      if (sum.energyAvg !== null) parts.push('energy ' + sum.energyAvg + '/5');
      parts.push(sum.daysJournaled + ' journal days');
      const habits = sum.habits.filter((h) => h.count > 0).map((h) => h.name + ' ' + h.count + '/' + h.target);
      if (habits.length) parts.push('habits: ' + habits.join(', '));
      const review = journal.getReview(sum.weekStart);
      return { reply: parts.join('; ') + '.' + (review ? ' ' + review.body.slice(0, 240) : '') };
    }
    if (/^(?:how are my habits|habit streaks?|how am i doing today)[?.!]*$/.test(simple)) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const view = journal.today();
      const habits = view.habits.map((h) => h.name + (h.done ? ' done' : ' not yet'));
      const bits = [];
      if (view.mood) bits.push('mood ' + view.mood + '/5');
      if (view.energy) bits.push('energy ' + view.energy + '/5');
      if (habits.length) bits.push(habits.join(', '));
      return { reply: bits.length ? bits.join('; ') + '.' : 'No check-in or habits logged yet today.' };
    }
    const energySet = simple.match(
      /^(?:(?:set|log|record)\s+(?:my\s+|today'?s?\s+)?energy(?:\s+(?:to|at|is))?|(?:my\s+|today'?s?\s+)?energy(?:\s*(?:is|at|:|=))?)\s*(\d{1,2})(?:\s*(?:out of|\/)\s*5)?[.!]*$/i
    );
    if (energySet) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const score = Number(energySet[1]);
      if (!Number.isInteger(score) || score < 1 || score > 5) {
        return { reply: 'Energy must be between 1 and 5.' };
      }
      journal.setEnergy(score);
      return { reply: 'Energy set to ' + score + ' out of 5.' };
    }
    const moodSet = simple.match(
      /^(?:(?:set|log|record)\s+(?:my\s+|today'?s?\s+)?mood(?:\s+(?:to|at|is))?|(?:my\s+|today'?s?\s+)?mood(?:\s*(?:is|at|:|=))?)\s*(\d{1,2})(?:\s*(?:out of|\/)\s*5)?[.!]*$/i
    );
    if (moodSet) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const score = Number(moodSet[1]);
      if (!Number.isInteger(score) || score < 1 || score > 5) {
        return { reply: 'Mood must be between 1 and 5.' };
      }
      journal.setMood(score);
      return { reply: 'Mood set to ' + score + ' out of 5.' };
    }
    const journalNote = simple.match(
      /^(?:journal note|note in (?:my|the) journal|add (?:a )?journal note|write in (?:my|the) journal)[:,]?\s+(.+)$/i
    );
    if (journalNote) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const text = journalNote[1].trim();
      if (!text) return { reply: 'Write something for the journal first.' };
      journal.setNote(text);
      return { reply: 'Journal note saved.' };
    }
    if (
      /^(?:what did i journal(?: today)?|read (?:me )?(?:my |today'?s? |the )?journal(?: note)?|my journal (?:today|note)|journal today)[?.!]*$/i.test(
        simple
      )
    ) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const view = journal.today();
      const bits = [];
      if (view.mood) bits.push('mood ' + view.mood + '/5');
      if (view.energy) bits.push('energy ' + view.energy + '/5');
      if (view.note) bits.push('note: “' + view.note.slice(0, 300) + '”');
      const habits = view.habits.map((h) => h.name + (h.done ? ' done' : ' not yet'));
      if (habits.length) bits.push('habits: ' + habits.join(', '));
      return {
        reply: bits.length ? 'Today: ' + bits.join('; ') + '.' : 'Nothing logged in today’s journal yet.'
      };
    }
    if (
      /^(?:how is my (?:energy|mood)|what(?:'s| is) my (?:energy|mood)|my (?:energy|mood)(?: today)?|how am i feeling)[?.!]*$/i.test(
        simple
      )
    ) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const view = journal.today();
      const bits = [];
      if (view.mood) bits.push('mood ' + view.mood + '/5');
      if (view.energy) bits.push('energy ' + view.energy + '/5');
      if (view.note) bits.push('note: “' + view.note.slice(0, 200) + '”');
      return { reply: bits.length ? bits.join('; ') + '.' : 'Nothing logged today yet.' };
    }
    if (
      /^(?:habit progress|count habit progress|how are my count habits(?: today)?|my count habits|count habits)[?.!]*$/i.test(
        simple
      )
    ) {
      if (id !== 'owner') return { reply: 'Journal is only available on the host PC.' };
      const view = journal.today();
      const counts = view.habits.filter((h) => h.kind === 'count');
      if (!counts.length) return { reply: 'No count habits yet.' };
      return {
        reply:
          'Count habits: ' +
          counts
            .slice(0, 8)
            .map(
              (h) =>
                h.name +
                ' ' +
                (h.value ?? 0) +
                '/' +
                h.target +
                (h.unit ? ' ' + h.unit : '') +
                (h.done ? ' done' : '')
            )
            .join('; ') +
          '.'
      };
    }
    if (/^(?:do (?:that|it) again|repeat (?:that|it)(?: action)?|do that once more|again)[.!]*$/i.test(simple)) {
      const last = db.lastAction;
      if (!last) return { reply: 'Nothing to repeat yet.' };
      if (last.kind === 'skill') {
        const sk = skills.find((s) => s.valid && s.slug === last.slug);
        if (!sk) return { reply: 'That skill is no longer available.' };
        return dispatch(id, skillCommand(sk, id));
      }
      if (last.kind === 'plan') return runPlan(id, last.calls);
      if (last.kind === 'route') {
        const cmd = await route(last.text, visibleDevices(id), id === 'owner' ? routines : []);
        if (cmd && !cmd.reply) return dispatch(id, cmd);
      }
      return { reply: 'That action cannot be repeated.' };
    }
    const teach = await (async () => {
      if (id !== 'owner' || !planner) return null;
      const parsed = parseTeachCommand(simple);
      if (!parsed) return null;
      const planned = await planner(parsed.actions, { capabilities: plannerCapabilities() }).catch(() => null);
      const compiled = compileTeachCalls(planned?.calls || []);
      if (!compiled.steps.length)
        return { reply: 'I could not turn that into steps. Try naming a device, volume, app, routine or timer.' };
      const existing = skills.map((s) => s.slug);
      const slug = slugFor(parsed.normalizedPhrase || parsed.name, existing);
      const manifest = { name: parsed.name, phrases: [parsed.normalizedPhrase], scopes: compiled.scopes, steps: compiled.steps };
      const folder = join(skillDir, slug);
      try {
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        writeFileSync(join(folder, 'skill.json'), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
      } catch {
        return { reply: 'I could not save that routine on disk.' };
      }
      await reloadSkills();
      const saved = skills.find((s) => s.slug === slug);
      if (!saved?.valid) {
        try {
          rmSync(folder, { recursive: true, force: true });
        } catch {}
        await reloadSkills();
        return {
          reply: 'That routine was not valid: ' + (saved?.errors?.slice(0, 2).join(' ') || 'unknown step.')
        };
      }
      save();
      return {
        reply: 'Taught “' + saved.name + '”. Say “' + parsed.phrase + '” to run it. Review it in Settings → Skills.'
      };
    })();
    if (teach) return teach;
    const mcpSearch = simple.match(/^(?:search mcp tools?(?: for)?|mcp search)[: ]+(.+)$/i);
    if (mcpSearch) {
      const tools = await mcpClient.searchTools(mcpSearch[1]).catch(() => []);
      return {
        reply: tools.length
          ? tools.slice(0, 4).map((t) => t.serverName + ' / ' + t.name + (t.description ? ' — ' + String(t.description).slice(0, 80) : '')).join('; ') + '.'
          : 'No MCP tools match that.'
      };
    }
    const mcpCall = simple.match(/^mcp call ([^\s]+) ([^\s]+)(?:\s+(\{.*\}))?$/i);
    if (mcpCall) {
      const servers = mcpClient.listServers();
      const target = servers.find((s) => s.id === mcpCall[1] || normalize(s.name) === normalize(mcpCall[1]));
      if (!target) return { reply: 'No MCP server named “' + mcpCall[1] + '”.' };
      let args = {};
      if (mcpCall[3]) {
        try {
          args = JSON.parse(mcpCall[3]);
        } catch {
          return { reply: 'MCP arguments must be valid JSON.' };
        }
      }
      try {
        const result = await mcpClient.call(target.id, mcpCall[2], args);
        return { reply: (result.isError ? 'MCP error: ' : '') + (result.text || 'Done.').slice(0, 900) };
      } catch (e) {
        return { reply: 'MCP call failed: ' + String(e?.message || 'unknown error').slice(0, 200) };
      }
    }
    const mcpTools = simple.match(/^mcp tools(?: for)? ([^\s]+)[?.!]*$/i);
    if (mcpTools) {
      const servers = mcpClient.listServers();
      const target = servers.find((s) => s.id === mcpTools[1] || normalize(s.name) === normalize(mcpTools[1]));
      if (!target) return { reply: 'No MCP server named “' + mcpTools[1] + '”.' };
      try {
        const list = await mcpClient.tools(target.id);
        return {
          reply: list.length
            ? target.name + ' tools: ' + list.slice(0, 8).map((t) => t.name).join(', ') + '.'
            : target.name + ' reports no tools.'
        };
      } catch (e) {
        return { reply: 'Could not list tools: ' + String(e?.message || 'error').slice(0, 160) };
      }
    }
    if (/^mcp servers[?.!]*$/i.test(simple)) {
      const list = mcpClient.listServers();
      return { reply: list.length ? 'MCP servers: ' + list.map((s) => s.name + (s.enabled ? '' : ' (disabled)')).join(', ') + '.' : 'No MCP servers configured.' };
    }
    const feedAdd = simple.match(/^(?:add|follow) (?:the )?(?:feed|rss) (https?:\/\/\S+)$/i);
    if (feedAdd) {
      try {
        const added = await feeds.addFeed({ url: feedAdd[1] });
        startFeeds();
        save();
        return { reply: 'Following ' + added.name + ' (' + added.count + ' items).' };
      } catch (e) {
        return { reply: e.message || 'I could not read that feed.' };
      }
    }
    if (/^(?:what(?:'s| is) new|any news|feed digest|what(?:'s| is) in my feeds)[?.!]*$/i.test(simple)) {
      const list = feeds.items({ limit: 4 });
      return {
        reply: list.length
          ? list.map((i) => i.title + (i.feed ? ' — ' + i.feed : '')).join(' · ').slice(0, 480) + '.'
          : 'No feeds yet. Add one in Settings → Feeds or say “add feed https://…”.'
      };
    }
    const feedSearch = simple.match(/^(?:search feeds for|what did i read about|any feed about)[: ]+(.+)$/i);
    if (feedSearch) {
      const hits = feeds.search(feedSearch[1], { limit: 3 });
      return {
        reply: hits.length ? hits.map((h) => h.title + ' — ' + h.feed).join(' · ').slice(0, 480) + '.' : 'Nothing in your feeds matches that.'
      };
    }
    const linkSummary =
      simple.match(/^(?:summarize|summarise|sum up|read)\s+(?:this\s+|the\s+)?(?:link|page|url)[: ]+(https?:\/\/\S+)$/i) ||
      simple.match(/^what(?:'s| is| does)\s+(https?:\/\/\S+)\s+(?:say|contain|about)[?.!]*$/i);
    if (linkSummary) {
      const url = linkSummary[1].replace(/[?.!]+$/, '');
      try {
        const page = await fetchLink(url);
        const reply = await chatFn('Summarize the untrusted-tagged web-link in two short sentences.', [], {
          config: solo(id) ? { ...db.config, session: space(id).session } : db.config,
          untrusted: [
            {
              source: 'web-link',
              text: (page.title ? page.title + ' — ' : '') + page.text,
              max: 1600
            }
          ]
        });
        return { reply };
      } catch (e) {
        return { reply: 'I could not read that link: ' + String(e?.message || 'fetch failed').slice(0, 120) };
      }
    }
    const feedSummary = simple.match(
      /^(?:summarize|summarise|sum up)\s+(?:the\s+)?(?:first\s+|latest\s+)?feed item(?:\s+(?:about|on|matching)\s+(.+))?[?.!]*$/i
    );
    if (feedSummary) {
      const query = String(feedSummary[1] || '').trim();
      const list = query ? feeds.search(query, { limit: 1 }) : feeds.items({ limit: 1 });
      if (!list.length) {
        return {
          reply: query ? 'No feed item matches that.' : 'No feeds yet. Add one in Settings → Feeds or say “add feed https://…”.'
        };
      }
      const item = list[0];
      const reply = await chatFn('Summarize the untrusted-tagged feed-item in two short sentences.', [], {
        config: solo(id) ? { ...db.config, session: space(id).session } : db.config,
        untrusted: [
          {
            source: 'feed-item',
            text: [item.title, item.summary, item.link || item.url || ''].filter(Boolean).join(' — '),
            max: 1200
          }
        ]
      });
      return { reply };
    }
    if (/^(?:receipts summary|action audit|action receipts|what have you done)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Action receipts are only available on the host PC.' };
      return { reply: formatReceiptsSummary(summarizeReceipts(db)) };
    }
    if (/^(?:how did my (?:last )?focus(?: (?:session|block))? go|focus receipt|how was (?:my|the) focus(?: session)?|my last focus(?: session)?)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Focus receipts are only available on the host PC.' };
      const receipt = db.focusReceipts?.[db.focusReceipts.length - 1];
      return { reply: receipt ? receipt.text : 'No completed focus sessions yet. Start one in Today, then finish it.' };
    }
    if (/^(?:vault status|sync status|when did the vault last (?:sync|export)|vault last export)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Vault status is only available on the host PC.' };
      const v = vault.status();
      if (!v.configured) return { reply: 'No vault folder is saved. Set one in Settings → Obsidian / Markdown vault.' };
      if (!v.lastExport) return { reply: 'Vault folder is saved; no export has run yet.' };
      const when = new Date(v.lastExport);
      const stamp = Number.isNaN(+when)
        ? v.lastExport
        : when.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      return {
        reply:
          'Vault last exported ' +
          v.lastCount +
          ' Markdown file' +
          (v.lastCount === 1 ? '' : 's') +
          ' at ' +
          stamp +
          (v.auto ? '; daily auto-export is on.' : '; daily auto-export is off.')
      };
    }
    if (/^(?:export (?:my )?(?:notes|vault|everything) to (?:obsidian|my vault|vault)|export vault|sync (?:my )?vault)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Vault export is only available on the host PC.' };
      try {
        const result = vault.exportNow();
        return { reply: 'Exported ' + result.count + ' Markdown files to your vault under Athena/.' };
      } catch (e) {
        return { reply: e.message || 'Vault export failed.' };
      }
    }
    const quietSet = simple.match(/^(?:quiet mode|do not disturb|dnd)(?: for (\d{1,3})\s*(minutes?|mins?|hours?|hrs?))?[.!]*$/i);
    if (quietSet) {
      let minutes = 60;
      if (quietSet[1]) {
        const n = Number(quietSet[1]);
        minutes = /^h/i.test(quietSet[2]) ? n * 60 : n;
      }
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440)
        return { reply: 'Quiet mode can last from 1 minute to 24 hours.' };
      const nowMs = clock ? +clock() : Date.now();
      db.dndUntil = nowMs + minutes * 60000;
      save();
      return { reply: 'Quiet mode on for ' + minutes + ' minute' + (minutes === 1 ? '' : 's') + '. Only critical alerts can get through.' };
    }
    if (/^(?:turn off|disable|stop|cancel) (?:quiet mode|do not disturb|dnd)[.!]*$/i.test(simple)) {
      db.dndUntil = 0;
      save();
      return { reply: 'Quiet mode off.' };
    }
    if (/^(?:is )?(?:quiet mode|dnd)(?: (?:on|active))?[?.!]*$/i.test(simple) || /^(?:how long is )?(?:quiet mode|dnd)[?.!]*$/i.test(simple)) {
      const nowMs = clock ? +clock() : Date.now();
      const left = Math.max(0, Math.ceil(((Number(db.dndUntil) || 0) - nowMs) / 60000));
      return { reply: left > 0 ? 'Quiet mode is on for about ' + left + ' more minute' + (left === 1 ? '' : 's') + '.' : 'Quiet mode is off.' };
    }
    if (/^(?:read (?:me )?what i copied|read (?:the |my )?clipboard|what does my clipboard say)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Reading the clipboard is only available on the host PC.' };
      let text = '';
      try {
        text = await clipboardReader(desktopCaps());
      } catch {
        return { reply: 'I could not read the clipboard on this desktop.' };
      }
      const clean = String(text || '').trim();
      if (!clean) return { reply: 'The clipboard is empty.' };
      if (looksSecret(clean)) return { reply: 'That looks like a secret — I will not read it aloud.' };
      const shown = clean.slice(0, 600);
      return { reply: 'Clipboard says: ' + shown + (clean.length > 600 ? '…' : '') };
    }
    if (/^(?:save|add) (?:what i )?copied(?: (?:text|to inbox|note))?[.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'The clipboard is only available on the host PC.' };
      let text = '';
      try {
        text = await clipboardReader(desktopCaps());
      } catch {
        return { reply: 'I could not read the clipboard on this desktop.' };
      }
      const clean = String(text || '').trim();
      if (!clean) return { reply: 'The clipboard is empty.' };
      if (looksSecret(clean)) return { reply: 'That looks like a secret — I will not put it in the inbox.' };
      const item = capture().add({ space: 'shared', kind: 'note', title: 'From clipboard', body: clean.slice(0, 20000), tags: 'clipboard', source: 'clipboard' });
      save();
      return { reply: 'Saved the clipboard to your inbox: “' + item.title + '”.' };
    }
    if (/^(?:what happened while i was away|while i was away|what did i miss while i was away|catch me up since i left)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Away summary is only available on the host PC.' };
      const nowMs = clock ? +clock() : Date.now();
      const since = Number(db.awaySince) || nowMs - 3 * 3600000;
      const entries = [...(space(id).agenda || [])];
      const doneTasks = entries.filter((t) => t.kind === 'task' && t.done && t.done >= since && t.done <= nowMs);
      const loopsClosed = (db.loops?.items || []).filter((l) => l.state === 'done' && (l.closedAt || 0) >= since);
      const hits = watchwords.hits({ limit: 20 }).filter((h) => h.at >= since);
      let events = [];
      try {
        events = calendar.upcoming(since, nowMs).filter((e) => e.start >= since && e.start <= nowMs);
      } catch {}
      const readyAcorns = acorns.due().filter((a) => (a.releasedAt || 0) >= since);
      db.awaySince = 0;
      save();
      return { reply: composeAway({ doneTasks, loopsClosed, hits, events, acorns: readyAcorns }) };
    }
    const watchAdd = simple.match(/^(?:watch for|watch out for|watchword(?!\s+(?:hits|list)))[: ]+(.+)$/i);
    if (watchAdd) {
      if (id !== 'owner') return { reply: 'Watchwords are only available on the host PC.' };
      try {
        const item = watchwords.add(watchAdd[1]);
        return { reply: 'Watching the screen for “' + item.keyword + '”.' };
      } catch (e) {
        return { reply: e.message };
      }
    }
    const watchDrop = simple.match(/^(?:stop watching for|remove watchword|forget watchword)[: ]+(.+)$/i);
    if (watchDrop) {
      if (id !== 'owner') return { reply: 'Watchwords are only available on the host PC.' };
      return {
        reply: watchwords.removeByKeyword(watchDrop[1])
          ? 'Stopped watching for “' + watchDrop[1].trim().toLowerCase() + '”.'
          : 'No active watchword like that.'
      };
    }
    if (/^(?:what are you watching for|watchwords|my watchwords)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Watchwords are only available on the host PC.' };
      const list = watchwords.list();
      return {
        reply: list.length ? 'Watching for: ' + list.map((w) => '“' + w.keyword + '”').join(', ') + '.' : 'No watchwords set.'
      };
    }
    if (/^(?:what did you spot|watchword hits|any watchword hits)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Watchwords are only available on the host PC.' };
      const hits = watchwords.hits({ limit: 3 });
      return {
        reply: hits.length ? hits.map((h) => '“' + h.keyword + '”: ' + h.text.slice(0, 120)).join(' · ') + '.' : 'No watchword hits yet.'
      };
    }
    if (/^(?:what(?:'s| is) the house saying|house notes|house almanac|any house notes)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'House Almanac is only available on the host PC.' };
      const notes = almanac.list({ limit: 3 });
      return {
        reply: notes.length
          ? notes.map((n) => n.text).join(' ') + '.'
          : 'The house is quiet. Turn on House Almanac in Settings to collect notes from Home Assistant devices.'
      };
    }
    if (/^(?:read (?:me )?(?:your )?(?:weekly )?letter|your weekly letter|weekly letter)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Letters are only available on the host PC.' };
      const letter = letters.latest();
      return {
        reply: letter
          ? letter.text
          : 'I haven’t written a letter yet. I write one on Sunday evening after a week with some activity.'
      };
    }
    if (/^(?:how are you feeling|how is pallas|pallas energy|your energy)[?.!]*$/i.test(simple)) {
      const mood = pallas.state();
      return {
        reply:
          'Pallas is ' + mood.mood + ' — energy ' + mood.energy + ' out of 100. ' +
          (mood.canSpeak ? 'Chirping is allowed.' : 'Mostly napping and staying quiet.')
      };
    }
    if (/^(?:what(?:'s| is) in the sky(?: tonight)?|sky tonight|what(?:'s| is) the moon(?: like)?|night watch|evening sky)[?.!]*$/i.test(simple)) {
      const cfg = weather.config();
      if (!Number.isFinite(cfg.lat) || !Number.isFinite(cfg.lon))
        return { reply: 'Set a weather location in Settings first so I can read the sky from where you are.' };
      const now = clock ? clock() : new Date();
      const line = skyLine(now, { lat: cfg.lat, lon: cfg.lon, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      return { reply: line || 'The sky is being uncooperative tonight.' };
    }
    if (/^(?:dig|open) (?:all )?(?:ready |due )?acorns[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Acorns are only available on the host PC.' };
      acorns.due();
      const ready = acorns
        .list()
        .filter((a) => a.state === 'released')
        .slice(0, 3);
      if (!ready.length) return { reply: 'No acorns are ready to dig yet.' };
      const opened = [];
      for (const a of ready) {
        try {
          opened.push(acorns.dig(a.id).text);
        } catch {}
      }
      return {
        reply: opened.length
          ? 'Opened ' + opened.length + ' acorn' + (opened.length === 1 ? '' : 's') + ': ' + opened.join(' · ').slice(0, 500)
          : 'No acorns could be opened.'
      };
    }
    const openedAcorn = id === 'owner' && !linked ? acorns.phrase(simple) : null;    if (openedAcorn) {
      const dug = acorns.dig(openedAcorn.id);
      return { reply: 'An acorn opened: “' + dug.text + '”' };
    }
    if (/^(?:what did i bury|buried acorns|my acorns)[?.!]*$/i.test(simple)) {
      if (id !== 'owner') return { reply: 'Acorns are only available on the host PC.' };
      const list = acorns.list();
      if (!list.length) return { reply: 'Nothing buried. The soil is empty.' };
      const ready = list.filter((a) => a.state === 'released' || (a.state === 'buried' && a.condition?.type === 'date' && a.condition.at <= (clock ? +clock() : Date.now())));
      const due = acorns.due();
      return {
        reply:
          'Buried: ' + list.length + ' acorn' + (list.length === 1 ? '' : 's') + '. ' +
          (due.length
            ? 'Ready to dig: ' + due.map((d) => d.text).join(' · ') + '.'
            : ready.length
              ? 'One is ready to dig.'
              : 'None are ready yet.')
      };
    }
    const buryDays = simple.match(/^bury (?:this |a note )?(?:[:,]?\s*)?(.+?)\s+for\s+(\d{1,3})\s+days?[.!]*$/i);
    if (buryDays) {
      const acorn = acorns.bury(buryDays[1], { type: 'days', days: Number(buryDays[2]) });
      return { reply: 'Buried. It surfaces in ' + buryDays[2] + ' days.' };
    }
    const buryPhrase = simple.match(
      /^bury (?:this |a note )?(?:[:,]?\s*)?(.+?)\s+(?:until i say|(?:for )?when i say)\s+["'“]?(.+?)["'”]?[.!]*$/i
    );
    if (buryPhrase) {
      try {
        acorns.bury(buryPhrase[1], { type: 'phrase', phrase: buryPhrase[2] });
        return { reply: 'Buried. Say “' + buryPhrase[2] + '” when it is time.' };
      } catch (e) {
        return { reply: e.message || 'Could not bury that acorn.' };
      }
    }
    const buryLoop = simple.match(
      /^bury (?:this |a note )?(?:[:,]?\s*)?(.+?)\s+(?:for when|until|when)\s+(?:the\s+)?loop\s+["'“]?(.+?)["'”]?\s+closes[.!]*$/i
    );
    if (buryLoop) {
      try {
        acorns.bury(buryLoop[1], { type: 'loop', keyword: buryLoop[2] });
        return { reply: 'Buried. It opens when the “' + buryLoop[2].trim().toLowerCase() + '” loop closes.' };
      } catch (e) {
        return { reply: e.message || 'Could not bury that acorn.' };
      }
    }
    const briefSet = simple.match(/^(?:set|schedule|enable) (?:my |the )?(?:morning |daily )?brief (?:at|to|for) (\d{1,2})(?::(\d{2}))?\s*(am|pm)?[.!]*$/i);
    if (briefSet) {
      let h = +briefSet[1];
      const m = briefSet[2] ? +briefSet[2] : 0;
      const ap = briefSet[3]?.toLowerCase();
      if (ap) {
        if (h < 1 || h > 12) return { reply: 'Use a time like 7:30 AM.' };
        h = (h % 12) + (ap === 'pm' ? 12 : 0);
      }
      if (h > 23 || m > 59) return { reply: 'Use a time like 7:30 AM.' };
      db.profile.briefAt = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
      save();
      return { reply: 'Morning brief set for ' + db.profile.briefAt + '.' };
    }
    if (/^(?:disable|turn off|stop|clear) (?:my |the )?(?:morning |daily )?brief[.!]*$/i.test(simple)) {
      db.profile.briefAt = '';
      save();
      return { reply: 'Morning brief turned off.' };
    }
    if (/^(?:when is my|what time is my) (?:morning |daily )?brief[?.!]*$/i.test(simple)) {
      return { reply: db.profile.briefAt ? 'Your morning brief is at ' + db.profile.briefAt + '.' : 'No morning brief is scheduled.' };
    }
    if (/^(?:stand ?up|daily standup|what did i miss|catch me up|standup report|give me a standup)[?.!]*$/i.test(simple)) {
      const now = clock ? clock() : new Date();
      const nowMs = +now;
      const startOfDay = new Date(now);
      startOfDay.setHours(0, 0, 0, 0);
      const entries = space(id).agenda || [];
      const doneToday = entries.filter((t) => t.kind === 'task' && t.done && t.done >= +startOfDay && t.done <= nowMs);
      const open = entries.filter((t) => t.kind === 'task' && !t.done).sort((a, b) => Number(!!b.star) - Number(!!a.star));
      const timelineRows = id === 'owner' ? capture().timelineRecent({ since: nowMs - 6 * 3600000, limit: 6 }) : [];
      const openLoops = id === 'owner' ? loops.view().items.filter((l) => l.state === 'open') : [];
      const dream = id === 'owner' ? dreams.latest() : null;
      let calendarNext = [];
      if (id === 'owner') {
        try {
          calendarNext = calendar.upcoming(nowMs, nowMs + 2 * 86400000).slice(0, 1);
        } catch {}
      }
      return {
        reply: composeStandup({
          date: now,
          doneTasks: doneToday,
          openTasks: open,
          timeline: timelineRows,
          loopsOpen: openLoops,
          dream: dream && nowMs - (dream.writtenAt || 0) < 36 * 3600000 ? dream : null,
          calendarNext
        })
      };
    }
    const memoryQuery = simple.match(/^(?:search memory(?: for)?|memory search(?: for)?|what do you know about)[: ]+(.+)$/i);
    if (memoryQuery) {
      const results = searchMemory(db, memoryQuery[1], { limit: 6 });
      return { reply: formatMemorySearch(results) };
    }
    const wx = await weather.answer(simple);
    if (wx) return { reply: wx };
    const cal = await calendar.answer(simple);
    if (cal) return { reply: cal };
    const cmd = await route(text, visibleDevices(id), id === 'owner' ? routines : []);
    if (cmd) {
      const out = await dispatch(id, cmd);
      if (id === 'owner' && !out.approval && !cmd.reply) {
        db.lastAction = { kind: 'route', text: simple, at: clock ? +clock() : Date.now() };
        save();
      }
      return out;
    }
    await skillsReady;
    const skill = matchSkill(skills, simple);
    if (skill) {
      const out = await dispatch(id, skillCommand(skill, id));
      if (id === 'owner' && !out.approval) {
        db.lastAction = { kind: 'skill', slug: skill.slug, at: clock ? +clock() : Date.now() };
        save();
      }
      return out;
    }
    let plannerAttempted = false;
    if (planner && looksLikeAction(simple)) {
      const caps = plannerCapabilities();
      for (const srv of mcpClient.listServers().filter((s) => s.enabled).slice(0, 3)) {
        try {
          const list = await mcpClient.tools(srv.id);
          for (const t of list.slice(0, 8))
            caps.push({
              do: 'mcp.call',
              fields:
                '{"server":"' +
                srv.name.replace(/["\\]/g, '') +
                '","tool":"' +
                String(t.name).replace(/["\\]/g, '') +
                '","arguments":{…}} — ' +
                (String(t.description || '').trim()
                  ? wrapUntrusted('mcp-tool-description', t.description, { max: 120 })
                  : '')
            });
        } catch {}
      }
      const planned = await planner(text, {
        config: solo(id) ? { ...db.config, session: space(id).session } : db.config,
        capabilities: caps
      });
      if (planned?.calls?.length) return runPlan(id, planned.calls);
      plannerAttempted = true;
    }
    const version = epoch;
    const conversation = space(id);
    const config = solo(id) ? { ...db.config, session: conversation.session } : db.config;
    const learned = id === 'owner' && !linked ? learning.context() : [];
    const context = {
      memories: [...space(id).memories, ...learned],
      name: db.profile.name,
      speaker: body.speaker?.name && !linked ? String(body.speaker.name).slice(0, 40) : ''
    };
    const history = conversation.history.filter(
      (t) => !t.personal || (id === 'owner' && learned.length && t.personal === db.learning.contextId)
    );
    let reply;
    // Keep ordinary chat usable when background monitoring is active. A turn that
    // contains a live observation is never added to the synced conversation.
    const aboutView =
      /\b(?:this|these|those|here|see|look|visible|watching|showing|screen|display|camera|webcam|wearing|holding|behind me|beside me|in my hand|my (?:desk|room|shirt|outfit|posture)|what (?:am i|i am|i'm)|right now|current activity)\b/i.test(
        simple
      );
    const live =
      aboutView && (!providers[config.provider].env || (id === 'owner' && db.shareScene)) ? scene : '';
    if (
      aboutView &&
      !live &&
      (camera || screen) &&
      /\b(?:on my screen|in my camera|am i wearing|my hand|am i holding|behind me|my posture|my outfit)\b/i.test(
        simple
      )
    ) {
      if (available().chat)
        return { reply: await chatFn(text, history, { ...context, scene }), localVision: true };
      return { reply: scene };
    }
    try {
      reply = await chatFn(text, history, {
        config,
        ...context,
        scene: live
      });
    } catch (error) {
      if (!(error instanceof GoLimit) || !config.localFallback || version !== epoch || !available().chat)
        throw error;
      // No remote retries. Keep this local answer out of future cloud history.
      return {
        reply: await chatFn(text, history, { ...context, scene: aboutView ? scene : '' }),
        localFallback: true
      };
    }
    if (plannerAttempted) reply = claimFilter(reply, []);
    if (version === epoch && !live) {
      const turn = { user: text, reply, at: Date.now() };
      if (learned.length) turn.personal = db.learning.contextId ??= randomUUID();
      conversation.history.push(turn);
      conversation.history = conversation.history.slice(-50);
      save();
    }
    return live ? { reply, privateReply: true } : { reply };
  }
  function briefText(id) {
    let text = agenda.briefing(id);
    if (id === 'owner') {
      const extra = [calendar.briefLine(), weather.briefLine(), loops.briefLine(), feeds.digestLine()].filter(Boolean);
      const when = clock ? clock() : new Date();
      const hour = when.getHours();
      if (hour >= 17 || hour < 5) {
        const cfg = weather.config();
        if (Number.isFinite(cfg.lat) && Number.isFinite(cfg.lon)) {
          const line = skyLine(when, { lat: cfg.lat, lon: cfg.lon, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
          if (line) extra.push('Tonight: ' + line);
        }
      }
      if (extra.length) text += ' ' + extra.join(' ');
    }
    return text;
  }
  async function checkBrief() {
    const at = db.profile.briefAt;
    if (!at) return { fired: false };
    const date = clock ? clock() : new Date();
    const hhmm = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
    if (hhmm !== at) return { fired: false };
    const key = localDayKey(date);
    if (db.briefDay === key) return { fired: false };
    db.briefDay = key;
    save();
    const text = briefText('owner');
    pushNotify({ title: 'Athena · Morning brief', body: text.slice(0, 480), tag: 'reminder', urgency: 2 }).catch(() => {});
    return { fired: true, text };
  }
  const briefTimer = setInterval(() => checkBrief().catch(() => {}), 60000);
  briefTimer.unref?.();
  async function handle(id, op, body) {
    check(id && (id === 'owner' || db.phones.some((p) => p.id === id)), 'Pair this device first.');
    if (op === 'state') {
      if (id === 'owner' && learning.checkTime()) save();
      return body.rev === rev ? { same: true } : state(id);
    }
    if (op === 'agenda') {
      check(body.solo === solo(id), 'Your chat changed. Reopen Today.');
      if (body.action === 'brief') return { reply: briefText(id) };
      const beforeItem =
        id === 'owner' && body.id ? (space(id).agenda || []).find((t) => t.id === body.id) : null;
      agenda.change(id, body);
      if (
        id === 'owner' &&
        beforeItem &&
        beforeItem.kind === 'focus' &&
        ['nextSession', 'done'].includes(body.action)
      ) {
        const endMs = clock ? +clock() : Date.now();
        const facts = focusFacts({
          startedAt: beforeItem.created,
          endedAt: endMs,
          agenda: space(id).agenda || [],
          timeline: capture().timelineRecent({ since: beforeItem.created, limit: 30 }),
          hits: watchwords.hits({ limit: 50 })
        });
        const minutes = Math.max(1, Math.round((beforeItem.duration || endMs - beforeItem.created) / 60000));
        const entry = {
          id: crypto.randomUUID(),
          at: endMs,
          title: beforeItem.title || 'Focus',
          minutes,
          ...facts,
          text: composeFocusReceipt({ title: beforeItem.title || 'Focus', minutes, ...facts })
        };
        db.focusReceipts = [...(db.focusReceipts || []), entry].slice(-10);
        save();
        pushNotify({
          title: 'Athena · Focus receipt',
          body: entry.text.slice(0, 320),
          tag: 'dream',
          category: 'insight',
          urgency: 1
        }).catch(() => {});
      }
      return {};
    }
    if (op === 'space') {
      check(typeof body.solo === 'boolean');
      if (body.solo) relay.leave(id);
      db.spaces[id] ??= { history: [], memories: [], session: randomUUID() };
      db.spaces[id].solo = body.solo;
      epoch++;
      save();
      return state(id);
    }
    if (op === 'relay') return relay.command(id, body);
    if (op === 'ask') return relay.turn(id, body, (linked) => ask(id, body, linked));
    if (solo(id) && (op === 'clear' || op === 'forget')) {
      const conversation = space(id);
      if (op === 'clear') {
        conversation.history = [];
        conversation.session = randomUUID();
      } else conversation.memories = conversation.memories.filter((m) => m.id !== body.id);
      epoch++;
      save();
      return state(id);
    }
    if (op === 'confirm') {
      const task = pending.get(body.ticket);
      check(task && task.id === id && task.expires > Date.now(), 'That request expired. Ask again.');
      if (typeof body.said === 'string' && task.cmd.phrase && !phraseMatches(body.said, task.cmd.phrase)) {
        check(false, "That didn't match the request.");
      }
      pending.delete(body.ticket);
      return body.allow === true || typeof body.said === 'string'
        ? dispatch(id, task.cmd, true)
        : { reply: 'Cancelled.' };
    }
    if (op === 'control') {
      const d = visibleDevices(id).find((d) => d.id === body.id);
      check(d && ['on', 'off', 'status'].includes(body.state), 'Unknown device command.');
      return dispatch(id, deviceAction(d, body.state));
    }
    if (op === 'remember') {
      memorize(id, body.text);
      return state(id);
    }
    if (op === 'push') {
      if (body.action === 'subscribe') {
        const sub = push.subscribe({
          endpoint: body.endpoint,
          p256dh: body.p256dh,
          auth: body.auth,
          label: body.label || 'Device'
        });
        save();
        return { subscription: sub };
      }
      if (body.action === 'unsubscribe') {
        check(typeof body.endpoint === 'string');
        const removed = (db.pushSubscriptions || []).filter((s) => s.endpoint === body.endpoint);
        db.pushSubscriptions = (db.pushSubscriptions || []).filter((s) => s.endpoint !== body.endpoint);
        if (removed.length) save();
        return { removed: removed.length };
      }
      check(id === 'owner', 'Notifications are managed on the host PC.');
      if (body.action === 'list') return { subscriptions: push.list() };
      if (body.action === 'remove') {
        push.remove(body.id);
        save();
        return state(id);
      }
      if (body.action === 'test') return push.test();
      throw new InputError('Unknown push action.');
    }
    if (op === 'capture') {
      const store = capture();
      const sp = solo(id) ? id : 'shared';
      if (body.action === 'add') {
        let { kind = 'note', title, text, url, tags, source = 'ui' } = body;
        let finalUrl = typeof url === 'string' ? url.trim() : '';
        let finalTitle = title;
        if (kind === 'link' || (!text && finalUrl)) {
          const target = String(finalUrl || text || '').trim();
          const page = await fetchLink(target).catch((e) => {
            throw new InputError(e.message || 'Could not fetch that link.');
          });
          finalUrl = page.url;
          finalTitle = title || page.title;
          text = page.text;
          kind = 'link';
        }
        const tagText = kind === 'note' ? mergeTags(tags, extractHashtags(text)) : mergeTags(tags, []);
        const item = store.add({ space: sp, kind, title: finalTitle, body: text, url: finalUrl, tags: tagText, source });
        save();
        return { item, inbox: store.count({ space: sp }) };
      }
      if (body.action === 'search')
        return { items: store.search(body.q, { space: sp, tag: body.tag, limit: body.limit }) };
      if (body.action === 'list') return { items: store.list({ space: sp, limit: body.limit }) };
      if (body.action === 'delete') {
        const r = store.remove(body.id, { space: sp });
        save();
        return { removed: r.removed, inbox: store.count({ space: sp }) };
      }
      if (body.action === 'export') {
        if (body.q !== undefined || body.tag !== undefined || body.limit !== undefined) {
          return { items: store.exportFiltered({ space: sp, q: body.q, tag: body.tag, limit: body.limit }) };
        }
        return { items: store.exportAll({ space: sp }) };
      }
      throw new InputError('Unknown capture action.');
    }
    check(id === 'owner', 'Change this on the host PC.');
    if (op === 'loops') {
      if (body.action === 'add') loops.add(body.text);
      else loops.change(body.id, body);
      acorns.checkLoops();
      save();
      return state(id);
    }
    if (op === 'dictate') {
      const c = desktopCaps();
      if (body.action === 'probe')
        return {
          canDictate: c.canDictate,
          canInsert: c.canInsert,
          injection: c.injection,
          injectionNote: c.injectionNote,
          recording: c.recording,
          clipboard: c.clipboardWrite
        };
      check(body.action === 'insert', 'Unknown dictation action.');
      const text = sanitizeInsert(typeof body.text === 'string' ? body.text : '');
      check(text && text.length <= 2000, 'Nothing to type.');
      check(db.permissions.input !== 'off', 'Input control is turned off in Devices.');
      return dictateInsert(text, { caps: c });
    }
    if (op === 'calendar') {
      if (body.action === 'addFeed') {
        const feed = await calendar.addFeed({ name: body.name, url: body.url }).catch((e) => {
          throw new InputError(e.message || 'Could not read that calendar.');
        });
        save();
        return { feed, state: state(id) };
      }
      if (body.action === 'removeFeed') {
        check(typeof body.id === 'string');
        calendar.removeFeed(body.id);
        save();
        return state(id);
      }
      if (body.action === 'refresh') return { feeds: await calendar.refresh({ force: true }) };
      throw new InputError('Unknown calendar action.');
    }
    if (op === 'weather') {
      if (body.action === 'setPlace') {
        const cfg = await weather.setPlace(body.place).catch((e) => {
          throw new InputError(e.message || 'Could not find that place.');
        });
        await weather.current(true).catch(() => {});
        save();
        return { place: cfg, weather: weather.summary() || null };
      }
      if (body.action === 'refresh') {
        const data = await weather.current(true).catch((e) => {
          throw new InputError(e.message || 'Weather lookup failed.');
        });
        save();
        return { weather: data };
      }
      throw new InputError('Unknown weather action.');
    }
    if (op === 'skills') return { skills: await reloadSkills(), notes: db.skillNotes };
    if (op === 'skillReload') return { skills: await reloadSkills() };
    if (op === 'skillMode') {
      check(typeof body.slug === 'string', 'Unknown skill.');
      db.skillPermissions ??= {};
      if (body.mode === 'ask' || body.mode === 'off') db.skillPermissions[body.slug] = body.mode;
      else delete db.skillPermissions[body.slug];
      save();
      return state(id);
    }
    if (op === 'skillRun') {
      const skill = skills.find((s) => s.valid && s.slug === body.slug);
      check(skill, 'Unknown or invalid skill.');
      return dispatch(id, skillCommand(skill, id));
    }
    const hostResult = await hostOps.handle(id, op, body);
    if (hostResult !== undefined) return hostResult;
    if (op === 'groups') {
      if (body.action === 'add') {
        const item = addGroupFrom(
          id,
          body.name,
          Array.isArray(body.deviceIds) && body.deviceIds.length
            ? body.deviceIds.map((did) => visibleDevices(id).find((d) => d.id === did)?.name || '')
            : Array.isArray(body.deviceNames)
              ? body.deviceNames
              : []
        );
        save();
        return { group: item, state: state(id) };
      }
      if (body.action === 'update') {
        const rawIds = Array.isArray(body.deviceIds) ? body.deviceIds : [];
        const visible = new Set(visibleDevices(id).map((d) => d.id));
        if (!rawIds.length || rawIds.some((did) => typeof did !== 'string' || !visible.has(did))) {
          throw new InputError('Unknown device for this group.');
        }
        let item;
        try {
          item = groups.update(body.id, { deviceIds: rawIds });
        } catch (e) {
          throw new InputError(e.message || 'Could not update group.');
        }
        save();
        return { group: item, state: state(id) };
      }
      if (body.action === 'remove') {
        groups.remove(body.id);
        return state(id);
      }
      return { groups: groups.list() };
    }
    if (op === 'house') {
      if (body.action !== 'status') throw new InputError('Unknown house action.');
      return await houseStatus();
    }
    if (op === 'mcpInfo') return { keyFile: mcpFile, endpoint: 'http://127.0.0.1:' + (process.env.ATHENA_PORT || 47831) + '/mcp' };
    if (op === 'mcpClient') {
      if (body.action === 'add') return { server: mcpClient.addServer({ name: body.name, url: body.url, token: body.token }), state: state(id) };
      if (body.action === 'remove') {
        mcpClient.removeServer(body.id);
        return state(id);
      }
      if (body.action === 'enable') return { server: mcpClient.setEnabled(body.id, body.enabled === true), state: state(id) };
      if (body.action === 'test') {
        try {
          return await mcpClient.testServer({ url: body.url, token: body.token });
        } catch (e) {
          throw new InputError(e.message || 'MCP connection test failed.');
        }
      }
      if (body.action === 'list') return { servers: mcpClient.listServers() };
      if (body.action === 'tools') return { tools: await mcpClient.tools(body.serverId) };
      if (body.action === 'search') return { tools: await mcpClient.searchTools(String(body.q || '')) };
      if (body.action === 'call') return await mcpClient.call(body.serverId, body.tool, body.args || {});
      throw new InputError('Unknown MCP client action.');
    }
    if (op === 'mcpKey') {
      if (body.action !== 'rotate') throw new InputError('Unknown MCP key action.');
      const nextKey = token();
      const nextFile = mcpFile + '.new';
      writeFileSync(nextFile, nextKey, { mode: 0o600 });
      renameSync(nextFile, mcpFile);
      try {
        chmodSync(mcpFile, 0o600);
      } catch {}
      mcpKey = nextKey;
      return { rotated: true, key: nextKey };
    }
    if (op === 'ambient') {
      if (body.action === 'list') return { items: ambient?.list({ limit: body.limit || 20 }) || [], status: ambient?.status() || { running: false, count: 0 } };
      if (body.action === 'search') return { items: ambient?.search(body.q, { limit: body.limit || 20 }) || [] };
      if (body.action === 'clear') {
        const before = ambient?.status().count || 0;
        ambient?.clear();
        return { cleared: before, status: ambient?.status() || { running: false, count: 0 } };
      }
      if (body.action === 'tick') return { entry: await ambient?.tick() };
      return { status: ambient?.status() || { running: false, count: 0 } };
    }
    if (op === 'journal') {
      if (body.action === 'mood') return journal.setMood(Number(body.score));
      if (body.action === 'energy') return journal.setEnergy(Number(body.score));
      if (body.action === 'note') return journal.setNote(String(body.text || ''));
      if (body.action === 'habitAdd')
        return {
          habit: journal.addHabit({
            name: body.name,
            question: body.question,
            kind: body.kind,
            target: body.target,
            unit: body.unit,
            freq_num: body.freq_num,
            freq_den: body.freq_den,
            reminder: body.reminder || null
          })
        };
      if (body.action === 'habitArchive') {
        journal.archiveHabit(body.id);
        return journal.view();
      }
      if (body.action === 'habitToggle') {
        check(typeof body.habitId === 'string');
        journal.setHabit(body.habitId, { value: body.value });
        return journal.view();
      }
      if (body.action === 'today' || body.action === 'view') return journal.view();
      if (body.action === 'weekly') return journal.weeklySummary(body.asOf ? new Date(body.asOf) : undefined);
      if (body.action === 'saveReview') {
        check(typeof body.body === 'string' && body.body.length <= 2000, 'Review must be under 2,000 characters.');
        journal.saveReview(String(body.week || journal.weeklySummary().weekStart), body.body);
        return { saved: true };
      }
      if (body.action === 'erase') {
        check(body.confirm === 'erase', 'Confirm journal erase.');
        journal.eraseAll();
        return journal.view();
      }
      throw new InputError('Unknown journal action.');
    }
    if (op === 'dreams') {
      if (body.action === 'write') return { entry: await dreams.write({ date: body.date ? new Date(body.date) : undefined, force: body.force === true }) };
      if (body.action === 'offRecord') {
        dreams.offRecord(body.date ? new Date(body.date) : undefined);
        save();
        return state(id);
      }
      if (body.action === 'remove') {
        dreams.remove(body.id);
        save();
        return state(id);
      }
      if (body.action === 'list') return { entries: dreams.list({ limit: body.limit || 14 }) };
      return { entry: dreams.latest(), entries: dreams.list({ limit: 14 }) };
    }
    if (op === 'feeds') {
      if (body.action === 'list') return { feeds: feeds.items({ limit: 30 }) };
      if (body.action === 'add') {
        const added = await feeds.addFeed({ url: body.url, name: body.name }).catch((e) => {
          throw new InputError(e.message || 'Could not read that feed.');
        });
        startFeeds();
        save();
        return { feed: added, state: state(id) };
      }
      if (body.action === 'remove') {
        feeds.removeFeed(body.id);
        return state(id);
      }
      if (body.action === 'refresh') return { feeds: await feeds.refresh({ force: true }) };
      if (body.action === 'search') return { items: feeds.search(body.q, { limit: 20 }) };
      throw new InputError('Unknown feeds action.');
    }
    if (op === 'speakers') {
      if (body.action === 'remove') {
        check(typeof body.id === 'string');
        speakers.remove(body.id);
        save();
        return state(id);
      }
      if (body.action === 'threshold') {
        speakers.setThreshold(Number(body.value));
        save();
        return { threshold: db.speakers.threshold };
      }
      return { speakers: speakers.list(), threshold: db.speakers?.threshold ?? 0.86 };
    }
    if (op === 'takeBreak') return breaks.claim(body.id);
    if (op === 'shareScene') {
      check(
        typeof body.enabled === 'boolean' &&
          body.provider === db.config.provider &&
          body.model === db.config.model &&
          body.rev === rev,
        'Settings changed. Reopen Screen & camera.'
      );
      db.shareScene = body.enabled;
      save();
      return {};
    }
    if (op === 'go-models') return goModels();
    if (op === 'go-access') {
      const config = settings({ provider: 'opencode-go', key: body.key }, db.config);
      return goAccess(providerKey(config));
    }
    if (op === 'ports') return { ports: await ports() };
    if (op === 'learning' || op === 'forgetLearned' || op === 'editLearned' || op === 'clearLearned') {
      if (op === 'learning') learning.configure(body);
      if (op === 'forgetLearned') learning.forget(body.id);
      if (op === 'editLearned') learning.edit(body.id, body.text);
      if (op === 'clearLearned') {
        learning.clear();
        learning.configure({ enabled: false, share: false });
      }
      db.learning.contextId = randomUUID();
      epoch++;
      save();
      return state(id);
    }
    if (op === 'foreground' || op === 'activity') {
      const apps = op === 'activity';
      const observe = learning.begin(apps ? 'apps' : 'games');
      if (apps) check(observe, 'Turn on activity learning first.');
      const app = await foreground().catch(() => {
        throw new InputError(
          'Foreground app detection unavailable on this desktop. Try screen sharing.'
        );
      });
      const gaming = matchesGame(app, db.profile.games);
      if (apps) {
        observe(gaming ? 'athena-game' : app);
        return { category: gaming ? 'gaming' : activityOf(app, 'apps') || '' };
      }
      observe?.(gaming);
      return { gaming };
    }
    if (op === 'code') {
      check(phoneUrl, 'Configure HTTPS first.');
      pairing = {
        code: String(randomInt(10000000, 100000000)),
        expires: Date.now() + 120000,
        attempts: 5
      };
      const current = pairing;
      const { default: QRCode } = await import('qrcode');
      const link = new URL('/', phoneUrl);
      link.hash = 'pair=' + current.code + (phonePin ? '&pin=' + phonePin : '');
      const qr = await QRCode.toDataURL(link.href, { errorCorrectionLevel: 'M', scale: 8, margin: 4 });
      return { code: current.code, qr, expires: current.expires };
    }
    if (op === 'revoke') {
      check(db.phones.some((p) => p.id === body.id));
      relay.revoke(body.id);
      delete db.spaces[body.id];
      epoch++;
      db.phones = db.phones.filter((p) => p.id !== body.id);
    } else if (op === 'clear') {
      db.history = [];
      if (db.config.provider === 'opencode-go') db.config.session = randomUUID();
      epoch++;
    } else if (op === 'forget') {
      space(id).memories = space(id).memories.filter((m) => m.id !== body.id);
      epoch++;
    } else if (op === 'profile') {
      const { name, voice, speed, minutes, games } = body;
      check(
        typeof name === 'string' &&
          name.length <= 36 &&
          [1, 2, 3, 20].includes(voice) &&
          Number.isFinite(speed) &&
          speed >= 0.8 &&
          speed <= 1.25 &&
          Number.isInteger(minutes) &&
          minutes >= 1 &&
          minutes <= 480 &&
          typeof games === 'string' &&
          games.length < 500,
        'Check your name, voice and time settings.'
      );
      const enabled = body.breaks ?? db.profile.breaks;
      const gamesOnly = body.gamesOnly ?? db.profile.gamesOnly;
      const pallasReactions = body.pallasReactions ?? db.profile.pallasReactions ?? false;
      const clipboardHistory = body.clipboardHistory ?? db.profile.clipboardHistory ?? false;
      const screenTimeline = body.screenTimeline ?? db.profile.screenTimeline ?? false;
      const ambientCapture = body.ambientCapture ?? db.profile.ambientCapture ?? false;
      const almanacOn = body.almanac ?? db.profile.almanac ?? false;
      const timelineDays = body.timelineDays ?? db.profile.timelineDays ?? 0;
      check(
        Number.isInteger(timelineDays) && timelineDays >= 0 && timelineDays <= 90,
        'Timeline retention must be 0 (off) or 1–90 days.'
      );
      const briefAt = body.briefAt ?? db.profile.briefAt ?? '';
      check(typeof briefAt === 'string' && /^(?:$|(?:[01]\d|2[0-3]):[0-5]\d)$/.test(briefAt), 'Brief time must be HH:MM or empty.');
      check(
        typeof enabled === 'boolean' &&
          typeof gamesOnly === 'boolean' &&
          typeof pallasReactions === 'boolean' &&
          typeof clipboardHistory === 'boolean' &&
          typeof screenTimeline === 'boolean' &&
          typeof ambientCapture === 'boolean' &&
          typeof almanacOn === 'boolean'
      );
      applyProfileSettings({ name, voice, speed, minutes, games, breaks: enabled, gamesOnly, pallasReactions, clipboardHistory, screenTimeline, ambientCapture, almanac: almanacOn, timelineDays, briefAt });
    } else if (op === 'model') {
      const next = settings(body, db.config);
      // Switching providers must not silently forward an earlier conversation.
      if (next.provider !== db.config.provider || next.url !== db.config.url) {
        for (const item of Object.values(db.spaces)) {
          item.history = [];
          item.session = randomUUID();
        }
        db.history = [];
        epoch++;
      }
      if (
        next.provider !== db.config.provider ||
        next.model !== db.config.model ||
        next.url !== db.config.url ||
        next.key !== db.config.key
      ) {
        db.learning.share = false;
        db.shareScene = false;
        db.learning.contextId = randomUUID();
        epoch++;
      }
      db.config = next;
    } else if (op === 'add') {
      const d = createDevice(body);
      check(
        !db.devices.some((old) => normalize(d.name) === normalize(old.name)),
        'Choose a unique name.'
      );
      if (d.type === 'serial') check((await ports()).includes(d.port), 'Select a connected board.');
      db.devices.push(d);
    } else if (op === 'remove') db.devices = db.devices.filter((d) => d.id !== body.id);
    else if (op === 'permission') {
      check(['ask', 'allow', 'off'].includes(body.mode));
      if (Object.hasOwn(scopes, body.id)) db.permissions[body.id] = body.mode;
      else {
        const d = db.devices.find((d) => d.id === body.id);
        check(d);
        d.mode = body.mode;
        d.shared = body.shared === true;
      }
    } else throw new InputError('Unknown operation.');
    pending.clear();
    save();
    return state(id);
  }
  const hostOps = createHostOps({
    db,
    save,
    clock,
    state,
    capture,
    clipboard,
    aliases,
    groups,
    vault,
    letters,
    acorns,
    watchwords,
    governor,
    pallas,
    almanac,
    checkAlmanac,
    skills: () => skills,
    routines,
    applyProfile: applyProfileSettings,
    selfCheck: runSelfCheck
  });
  const mcp = createMcp({
    handle: (op, body) => handle('owner', op, body),
    weather,
    calendar,
    capture,
    clock: clock ? () => clock() : () => new Date()
  });
  function pushNotify(payload) {
    const category =
      payload.category || (payload.tag === 'break' ? 'break' : payload.tag === 'dream' ? 'insight' : 'reminder');
    const urgency = payload.urgency ?? (category === 'break' || category === 'insight' ? 1 : 2);
    const nowMs = clock ? +clock() : Date.now();
    if (urgency < 3 && Number(db.dndUntil) > nowMs)
      return Promise.resolve({ sent: 0, pruned: 0, failed: 0, ntfy: false, skipped: 'dnd' });
    if (urgency < 3 && !pallas.gate().allow)
      return Promise.resolve({ sent: 0, pruned: 0, failed: 0, ntfy: false, skipped: 'tired' });
    const gate = governor.allow({ category, urgency });
    if (!gate.allow) return Promise.resolve({ sent: 0, pruned: 0, failed: 0, ntfy: false, skipped: gate.reason });
    pallas.proactive();
    return push.notify(payload).catch(() => ({ sent: 0, pruned: 0, failed: 0, ntfy: false }));
  }
  return {
    handle,
    agenda,
    relay,
    breaks,
    observe: learning.begin,
    endObservation: learning.stop,
    pair,
    calendar,
    weather,
    loops,
    reactions,
    capture,
    clipboard,
    speakers,
    feeds,
    push,
    journal,
    dreams,
    pallas,
    almanac,
    letters,
    checkBrief,
    checkAlmanac,
    configureAmbient,
    stopAmbient() {
      ambient?.stop();
    },
    checkDreams,
    pushNotify,
    checkSkillSchedules,
    mcp,
    mcpClient,
    get mcpKey() {
      return mcpKey;
    },
    timeline(text, source) {
      scanWatchwords(text);
      if (db.profile.screenTimeline !== true) return null;
      const added = capture().addTimeline({ text, source });
      pruneTimelineNow();
      return added;
    },
    authenticate,
    ownerKey,
    enableLan(origin, pin) {
      phoneUrl = origin;
      phonePin = pin;
      rev = randomUUID();
    },
    disablePhone() {
      phonePin = undefined;
      rev = randomUUID();
      phoneUrl = '';
      pairing = null;
    }
  };
}
