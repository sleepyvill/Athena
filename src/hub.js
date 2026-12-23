import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { createAgenda } from './agenda.js';
import { createRelay } from './relay.js';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { join, isAbsolute } from 'node:path';
import { available, hasVision, hasWake, hasParakeet } from './paths.js';
import { createBreaks, matchesGame } from './breaks.js';
import { route, scopes, deviceAction } from './commands.js';
import { check, createDevice, normalize, ports, InputError } from './devices.js';
import { goAccess, goModels, GoLimit } from './opencode-go.js';
import { settings, providers, providerKey } from './providers.js';
import { converse } from './chat.js';
import { createLearning, activityOf } from './learning.js';
import { foregroundApp } from './desktop.js';

const token = () => randomBytes(32).toString('hex');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const read = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);

export function createHub(directory, phoneUrl = '', { clock, foreground = foregroundApp } = {}) {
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
            routines: routines.map((r) => r.name)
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
  async function dispatch(id, cmd, approved = false) {
    if (cmd.reply) return cmd;
    if (ensureAccess(id, cmd.scope) === 'ask' && !approved) {
      const ticket = token();
      for (const [k, t] of pending) if (Date.now() > t.expires || t.id === id) pending.delete(k);
      pending.set(ticket, { id, cmd, expires: Date.now() + 60000 });
      return { ticket, reply: cmd.label, approval: true };
    }
    try {
      return { reply: await cmd.execute() };
    } catch (e) {
      if (e instanceof InputError) throw e;
      throw new InputError('That action failed. Check the app, device connection and OS permissions.');
    }
  }
  async function ask(id, body, linked) {
    const text = body.text?.trim();
    check(text && text.length <= 1500, 'Enter a message of up to 1,500 characters.');
    const simple = text.replace(/^(?:hey[, ]+)?athena[, ]+/i, '').trim();
    if (id === 'owner' && /^(?:pause|stop|disable) (?:automatic )?learning[.!]?$/i.test(simple)) {
      await handle(id, 'learning', { enabled: false });
      return { reply: 'Learning is paused. You can enable it again in Memory.' };
    }
    if (body.reminderDraft) check(body.solo === solo(id), 'Your chat changed. Ask again in this chat.');
    const plan = agenda.ask(id, simple, body.reminderDraft);
    if (plan) return plan;
    let learned = 0;
    if (id === 'owner' && !linked && !/^(?:please )?remember /i.test(simple)) {
      const direct = learning.answer(simple);
      if (!/^(?:what (?:will|am) i|what do you (?:think|predict)|what(?:'s| is) next)/i.test(simple)) {
        learned = learning.message(simple, body.voice === true ? 'Voice' : 'Chat');
      }
      if (direct) return { reply: direct };
    }
    const result = await respond(id, body, text, simple, linked);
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
    const cmd = await route(text, visibleDevices(id), id === 'owner' ? routines : []);
    if (cmd) return dispatch(id, cmd);
    const version = epoch;
    const conversation = space(id);
    const config = solo(id) ? { ...db.config, session: conversation.session } : db.config;
    const learned = id === 'owner' && !linked ? learning.context() : [];
    const context = { memories: [...space(id).memories, ...learned], name: db.profile.name };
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
        return { reply: await converse(text, history, { ...context, scene }), localVision: true };
      return { reply: scene };
    }
    try {
      reply = await converse(text, history, {
        config,
        ...context,
        scene: live
      });
    } catch (error) {
      if (!(error instanceof GoLimit) || !config.localFallback || version !== epoch || !available().chat)
        throw error;
      // No remote retries. Keep this local answer out of future cloud history.
      return {
        reply: await converse(text, history, { ...context, scene: aboutView ? scene : '' }),
        localFallback: true
      };
    }
    if (version === epoch && !live) {
      const turn = { user: text, reply, at: Date.now() };
      if (learned.length) turn.personal = db.learning.contextId ??= randomUUID();
      conversation.history.push(turn);
      conversation.history = conversation.history.slice(-50);
      save();
    }
    return live ? { reply, privateReply: true } : { reply };
  }
  async function handle(id, op, body) {
    check(id && (id === 'owner' || db.phones.some((p) => p.id === id)), 'Pair this device first.');
    if (op === 'state') {
      if (id === 'owner' && learning.checkTime()) save();
      return body.rev === rev ? { same: true } : state(id);
    }
    if (op === 'agenda') {
      check(body.solo === solo(id), 'Your chat changed. Reopen Today.');
      if (body.action === 'brief') return { reply: agenda.briefing(id) };
      agenda.change(id, body);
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
      pending.delete(body.ticket);
      return body.allow === true ? dispatch(id, task.cmd, true) : { reply: 'Cancelled.' };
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
    check(id === 'owner', 'Change this on the host PC.');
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
      check(typeof enabled === 'boolean' && typeof gamesOnly === 'boolean');
      const reset =
        enabled !== db.profile.breaks ||
        gamesOnly !== db.profile.gamesOnly ||
        minutes !== db.profile.minutes ||
        games !== db.profile.games;
      db.profile = { name, voice, speed, minutes, games, breaks: enabled, gamesOnly };
      if (reset) breaks.reset();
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
  return {
    handle,
    agenda,
    relay,
    breaks,
    observe: learning.begin,
    endObservation: learning.stop,
    pair,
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
