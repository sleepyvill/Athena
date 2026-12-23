import { createConnect } from './connect.js';
import { attachChoices } from './choices.js';
import * as audio from './audio.js';
import { renderPanel } from './panels.js';
import { monitor } from './monitor.js';
import { wakeListener, calibrate, voiceProfile, forgetVoice, personalMatch } from './wake.js';

const $ = (selector) => document.querySelector(selector);
const icon = (name) => '<svg aria-hidden="true"><use href="/icons.svg#' + name + '"/></svg>';
const ui = {
  $,
  icon,
  request,
  notify,
  refresh,
  open,
  close,
  preview,
  toggleWake,
  followSeconds,
  calibrated: () => !!voiceProfile(),
  calibrate: (signal, show) =>
    calibrate(signal, standby.stream(), show).then((saved) => {
      if (saved) standby.refresh();
      return saved;
    }),
  forgetVoice: () => {
    forgetVoice();
    standby.refresh();
  },
  changeMic: () => {
    if (standby.status() === 'on') {
      standby.stop();
      standby.start();
    }
    open('settings');
  },
  get panelSignal() {
    return panelController.signal;
  },
  wakeStatus: () => standby.status(),
  submit,
  quit: async () => {
    standby.stop();
    cancel();
    awareness.stop();
    await request('quit');
    awareness.sync();
    close();
    connection(false);
    say('Athena is offline.');
    $('#hint').textContent = 'Open Athena on your PC to reconnect';
  }
};
let panelController = new AbortController();
let auth = localStorage.athenaKey || '';
const hash = location.hash.slice(1);
const pairingCode =
  location.protocol === 'https:' && /^pair=(\d{8})(?:&pin=[a-f0-9]{64})?$/.exec(hash)?.[1];
if (pairingCode) history.replaceState({}, '', location.pathname);
if (/^[0-9a-f]{64}$/.test(hash)) {
  auth = hash;
  history.replaceState({}, '', location.pathname);
}
let state,
  panel,
  ticket,
  mode = 'idle',
  cycle = 0,
  noticeTimeout,
  continuous = false;
let waitingReply;
let muted = localStorage.muted === 'yes';
const awareness = monitor(ui);
let modalOpen = false,
  remoteActive = false;
let remoteTimeout;
const devices = (ui.connect = createConnect({
  request,
  open,
  close,
  notify,
  refresh,
  awareness,
  submit,
  state: () => state,
  reset() {
    cancel();
    greet();
  },
  modal(active) {
    modalOpen = active;
    if (active) {
      standby.suspend();
      if (mode === 'listen') cancel();
    }
  },
  mirror(e) {
    remoteActive = e.mode !== 'idle';
    clearTimeout(remoteTimeout);
    remoteTimeout = setTimeout(() => {
      remoteActive = false;
    }, 45000);
    if (remoteActive) standby.suspend();
    if (ticket || mode !== 'idle' || panel || modalOpen) {
      if (e.mode === 'reply') notify('Live reply · ' + e.reply.slice(0, 100));
      return;
    }
    if (e.mode === 'listen') say('I’m listening.');
    if (e.mode === 'idle' && $('#reply').textContent === 'I’m listening.') greet();
    if (e.mode === 'wait' && e.question) say('One moment…', e.question);
    if (e.mode === 'reply') {
      continuous = false;
      if (e.voice && !muted) present({ reply: e.reply }, ++cycle, e.question);
      else say(e.reply, e.question);
    }
  }
}));
const idle = () =>
  !remoteActive &&
  !modalOpen &&
  !!state &&
  !panel &&
  mode === 'idle' &&
  !ticket &&
  $('#status').classList.contains('on');
const standby = wakeListener({
  request,
  notify,
  allowed: idle,
  render(status) {
    const button = $('#wakeToggle');
    button.dataset.state = status;
    button.setAttribute('aria-pressed', String(status === 'on'));
    const name = {
      on: '“Hey Athena” on',
      off: 'Enable “Hey Athena”',
      starting: 'Starting mic…',
      paused: 'Resume “Hey Athena”',
      elsewhere: 'Mic in another tab'
    }[status];
    button.querySelector('span').textContent = name;
    button.title =
      status === 'on'
        ? 'Stop listening for “Athena” on this device'
        : 'Use this microphone for local wake detection while the page is open';
    if ($('#wakeSetting')) $('#wakeSetting').checked = ['on', 'starting', 'elsewhere'].includes(status);
    if (mode === 'idle' && !ticket) $('#hint').textContent = idleHint();
  },
  trigger(text) {
    continuous = localStorage.handsfree !== 'no' && !document.hidden;
    if (text) voiceTurn(text, true);
    else startListening(true);
  }
});
function followSeconds() {
  const n = Number(localStorage.followSeconds);
  return [8, 20, 60, 120].includes(n) ? n : 20;
}
function voiceTurn(text, fromWake, follow = false) {
  const phrase = text
    .toLowerCase()
    .replaceAll('’', "'")
    .trim()
    .replace(/^(?:hey[ ,]+)?athena[ ,]+/, '')
    .replace(/[.!?]+$/, '')
    .replace(/^please[, ]+|[, ]+please$/g, '');
  const off = /^(?:stop listening|turn off (?:the |your )?(?:mic|microphone))$/.test(phrase);
  if (
    off ||
    /^(?:that(?:'s| is) all(?: for now)?|end (?:the )?(?:chat|conversation)|go to sleep|goodbye|cancel|never mind|nevermind|stop)$/.test(
      phrase
    )
  ) {
    cancel();
    if (off) standby.stop(true);
    if (!follow) greet();
    notify(off ? 'Microphone off' : 'Conversation ended');
    return;
  }
  if (follow && /^(?:repeat that|say that again|could you repeat that)$/.test(phrase)) {
    return present({ reply: $('#reply').textContent }, ++cycle, $('#question').textContent);
  }
  return submit('ask', { text, voice: true, wake: fromWake }, text);
}
$('#endConversation').onclick = () => cancel();
function idleHint() {
  return standby.status() === 'on' ? 'Say “Athena” or tap the mic' : 'Tap the mic to talk';
}
function toggleWake() {
  if (['on', 'starting', 'elsewhere'].includes(standby.status())) {
    if (mode === 'listen') cancel();
    continuous = false;
    standby.stop(true);
  } else standby.start(true);
}
$('#wakeToggle').onclick = toggleWake;
window.addEventListener('storage', (e) => {
  if (e.key === 'wakeWord' && !e.newValue) {
    if (continuous || mode === 'listen') cancel();
    standby.stop();
  }
  if (e.key === 'handsfree' && e.newValue === 'no' && continuous) cancel();
});
$('#breakStatus').onclick = () => {
  open('settings');
  $('#breakOptions')?.scrollIntoView({ block: 'center' });
};
let claiming = false;
async function focusStatus(focus) {
  const button = $('#breakStatus');
  button.hidden = !focus?.enabled;
  if (!focus?.enabled || !state) return;
  const title =
    (focus.activity || 'Waiting for activity') +
    ' · ' +
    focus.elapsed +
    ' of ' +
    state.profile.minutes +
    ' min';
  button.title = title;
  button.querySelector('span').textContent = (focus.activity || 'Breaks') + ' · ' + focus.elapsed + 'm';
  if ($('#focusNow')) $('#focusNow').textContent = title;
  if (!idle() || !focus.due || claiming) return;
  claiming = true;
  const c = cycle;
  try {
    const { reply } = await request('takeBreak', { id: focus.due });
    if (reply && c === cycle && idle()) await present({ reply }, ++cycle);
    else if (reply) notify(reply);
  } finally {
    claiming = false;
  }
}

function notify(text) {
  const el = $('#notice');
  $('#drawer').open ? $('#drawer').prepend(el) : document.body.append(el);
  el.textContent = text;
  el.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => (el.hidden = true), 4800);
}
export async function request(op, body = {}, signal) {
  const binary = body instanceof Int16Array || body instanceof Blob;
  const r = await fetch('/api/' + op, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': binary
        ? body.type?.split(';')[0] || 'application/octet-stream'
        : 'application/json',
      'X-Athena': '1',
      Authorization: 'Bearer ' + auth
    },
    body: binary ? body : JSON.stringify(body)
  });
  if (r.status === 401) {
    devices.stop();
    waitingReply = undefined;
    $('#breakStatus').hidden = $('#wakeToggle').hidden = true;
    standby.stop();
    const { phone } = await r.json();
    state = null;
    continuous = false;
    cancel();
    awareness.stop();
    awareness.sync();
    $('#status').classList.remove('on');
    $('#status span').textContent = 'Locked';
    open(phone ? 'pair' : 'unlock');
    throw new Error('Connect to Athena first.');
  }
  if (!r.ok) {
    const data = await r.json().catch(() => ({}));
    throw new Error(data.error || 'Could not complete that request.');
  }
  if (op === 'media') return r.blob();
  return op === 'speak' ? r.arrayBuffer() : r.json();
}
function connection(on) {
  if (!on && state) {
    panelController.abort();
    $('#breakStatus').hidden = $('#wakeToggle').hidden = true;
    standby.stop();
    cancel();
    awareness.stop();
  }
  $('#status').classList.toggle('on', on);
  $('#status span').textContent = on ? 'Online' : 'Offline';
  $('#status').title = on ? 'Connected to your PC' : 'Start Athena on your PC';
}
async function refresh(force = false) {
  applyState(await request('state', { rev: force ? null : state?.rev }));
}
function applyState(data) {
  connection(true);
  awareness.sync(data.desktopVision);
  const previous = state;
  if (!data.same) {
    state = data;
    devices.start();
  }
  if (state) {
    $('#wakeToggle').hidden = !state.engines.wake || !state.engines.hearing;
    if (!$('#wakeToggle').hidden && standby.status() === 'off') standby.start();
    focusStatus(data.focus).catch((e) => notify(e.message));
  }
  if (data.same) return;
  const old = previous;
  localStorage.athenaKey = auth;
  const learning = state.learning;
  $('#insights').hidden = !state.owner;
  const prediction = learning?.predictions[0];
  $('#insights span').textContent = prediction?.title || 'Insights';
  $('#insights').classList.toggle('ready', !!prediction);
  $('#insights').title = prediction?.reason || 'Activity and suggestions';
  $('[data-panel=memory]').classList.toggle('learning', !!learning?.enabled);
  $('[data-panel=memory]').title = learning?.enabled ? 'Automatic learning is on' : 'Memory';
  $('#model').innerHTML =
    icon(state.config.cloud ? 'cloud' : 'cpu') + '<span></span>' + icon('chevron-down');
  $('#model span').textContent = state.config.model;
  if (!old || (mode === 'idle' && !ticket && old.profile.name !== state.profile.name)) greet();
  if (
    (panel === 'sync' && old?.phones?.length !== state.phones?.length) ||
    panel === 'history' ||
    panel === 'insights' ||
    (panel === 'memory' &&
      !$('#drawer input:focus') &&
      !$('#drawer [id^=update-]') &&
      !$('#f-text')?.value)
  )
    open(panel);
}
function greet() {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  $('#dialogue').classList.remove('talking');
  $('#reply').textContent = greeting + (state?.profile.name ? ', ' + state.profile.name : '') + '.';
  $('#hint').textContent = idleHint();
  $('#question').hidden = true;
}
function say(text, question = '') {
  $('#dialogue').classList.add('talking');
  $('#reply').textContent = text;
  $('#reply').scrollTop = 0;
  $('#question').textContent = question;
  $('#question').hidden = !question;
}
function setMode(next, hint, follow = false) {
  $('#endConversation').hidden = !follow;
  $('#followTimer').hidden = true;
  if (next !== mode) {
    standby.suspend();
    devices.stage(next);
  }
  mode = next;
  $('#hint').textContent = next === 'idle' && !ticket ? idleHint() : hint;
  const mic = $('#mic');
  mic.dataset.mode = mode;
  const idle = mode === 'idle';
  mic.innerHTML = icon(idle ? 'mic' : mode === 'listen' ? 'audio-lines' : 'square');
  mic.title = idle ? 'Start talking' : mode === 'listen' ? 'Finish speaking' : 'Stop';
  mic.setAttribute('aria-label', mic.title);
  mic.disabled = Boolean(ticket);
  $('#send').disabled = !$('#message').value.trim() || !!ticket;
}
function cancel() {
  waitingReply?.();
  waitingReply = undefined;
  cycle++;
  continuous = false;
  audio.silence();
  setMode('idle', 'Tap the mic to talk');
}
async function preview(profile) {
  cancel();
  const c = cycle;
  setMode('speak', 'Previewing voice…');
  try {
    await audio.play(
      "I'm Athena. Take a breath. One thing at a time, and we'll get it done.",
      profile,
      request
    );
  } finally {
    if (c === cycle) setMode('idle', 'Tap the mic to talk');
  }
}
async function present(data, c, question = '') {
  if (c !== cycle) return;
  if (data.learned)
    notify(
      'Saved ' +
        data.learned +
        ' automatic ' +
        (data.learned === 1 ? 'note' : 'notes') +
        ' · Review in Memory'
    );
  if (data.localVision) notify('Answered on this PC with local visual context.');
  if (data.localFallback) notify('Go limit reached. Qwen answered on this PC.');
  ticket = data.approval ? data.ticket : null;
  $('#approve').hidden = !ticket;
  const reveal = () => {
    if (c === cycle) say(data.reply, question);
  };
  if (ticket || muted || data.remoteVoice) reveal();
  if (ticket) {
    continuous = false;
    setMode('idle', 'Needs your permission');
    return;
  }
  if (!muted && !data.remoteVoice) {
    waitingReply = reveal;
    setMode('speak', 'Preparing voice…');
    try {
      await audio.play(data.reply, state.profile, request, () => {
        if (c !== cycle) return;
        waitingReply = undefined;
        reveal();
        setMode('speak', 'Speaking · Tap to stop');
      });
      if (c === cycle && $('#reply').textContent !== data.reply) reveal();
    } catch (e) {
      reveal();
      if (c === cycle) notify(e.message);
    }
  }
  if (c !== cycle) return;
  waitingReply = undefined;
  if (
    data.remoteVoice ||
    !continuous ||
    document.hidden ||
    panel ||
    modalOpen ||
    localStorage.handsfree === 'no'
  ) {
    continuous = false;
    setMode('idle', idleHint());
    return;
  }
  // Allow speaker echo to settle without briefly rearming the wake detector.
  setMode('wait', 'Ready for a follow-up…', true);
  if (!muted) await new Promise((resolve) => setTimeout(resolve, 220));
  if (c !== cycle) return;
  if (!continuous || document.hidden || panel) return cancel();
  startListening(false, true);
}
async function submit(op, body, question = '') {
  if (!state || ticket) return;
  waitingReply = undefined;
  audio.wake();
  audio.silence();
  const c = ++cycle;
  say('One moment…', question);
  setMode('wait', 'Thinking · Tap to stop');
  try {
    const response = await request(op, body);
    if (c === cycle) {
      refresh().catch(() => {});
      if (response.screenPicker) {
        cancel();
        say(response.reply, question);
        open('connect');
        return;
      }
      await present(response, c, question);
    }
  } catch (e) {
    if (c === cycle) {
      cancel();
      say(e.message, question);
    }
  }
}
async function startListening(fromWake = false, follow = false) {
  if (!state || ticket) return;
  audio.wake();
  const c = ++cycle;
  setMode('wait', 'Opening microphone…', follow);
  try {
    const recording = await audio.listen(
      () => {
        if (fromWake && !muted) audio.cue();
        if (!follow) say('I’m listening.');
        setMode('listen', follow ? 'Listening · Just ask' : 'Pause or tap to send', follow);
        if (follow) {
          const timer = $('#followTimer');
          timer.hidden = false;
          timer.getAnimations().forEach((animation) => animation.cancel());
          timer.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], {
            duration: followSeconds() * 1000,
            fill: 'forwards'
          });
        }
      },
      standby.stream(),
      voiceProfile()?.sensitivity,
      follow ? followSeconds() : 0,
      () => setMode('listen', 'Listening · Pause to send', true)
    );
    if (c !== cycle) return;
    if (!recording) return cancel();
    const { pcm, pattern } = recording;
    if (!follow) say('Just a moment…');
    setMode('wait', 'Transcribing on your PC', follow);
    if (!fromWake && personalMatch(pattern)) return startListening(true);
    const { text } = await request('listen', pcm);
    if (c !== cycle) return;
    if (!fromWake && /^(?:(?:hey|hello|hi)[, ]+)?athena[.!?,]*$/i.test(text.trim()))
      return startListening(true);
    if (!fromWake && /^he had been there[.!?,]*$/i.test(text.trim())) {
      const { detected } = pattern.length <= 56000 ? await request('wake', pattern) : {};
      if (c !== cycle) return;
      if (detected) return startListening(true);
      throw new Error(
        'I heard “he had been there”. If you meant “Hey Athena”, try Settings → Calibrate my voice.'
      );
    }
    if (follow && !text) return cancel();
    if (!text) throw new Error('I didn’t catch that. Tap the mic and try again.');
    await voiceTurn(text, fromWake, follow);
  } catch (e) {
    if (c === cycle) {
      cancel();
      say(
        e.name === 'NotAllowedError'
          ? 'Allow microphone access in your browser to talk to me.'
          : e.message
      );
    }
  }
}
function open(name) {
  if (!state && !['pair', 'unlock'].includes(name)) return;
  $('#notice').hidden = true;
  panelController.abort();
  panelController = new AbortController();
  if (mode === 'listen' || !$('#endConversation').hidden || name === 'calibration') cancel();
  standby.suspend();
  continuous = false;
  dismissChoices();
  if (panel !== name) $('#drawer').scrollTop = 0;
  panel = name;
  $('#close').hidden = !state;
  renderPanel(name, state, {
    ...ui,
    awareness,
    login: async (key) => {
      auth = key;
      await refresh(true);
      close();
    }
  });
  if (!$('#drawer').open) {
    $('#drawer').showModal();
    $('#drawer').scrollTop = 0;
  }
}
function close() {
  panelController.abort();
  if (!state) return;
  if (mode === 'speak' && panel === 'settings') cancel();
  dismissChoices();
  $('#drawer').close();
  panel = null;
  document.body.append($('#notice'));
  $('#panel').replaceChildren();
}
function sound() {
  const btn = $('#sound');
  btn.innerHTML = icon(muted ? 'volume-x' : 'volume-2');
  btn.title = muted ? 'Enable voice' : 'Mute voice';
  btn.setAttribute('aria-label', btn.title);
}
$('#sound').onclick = () => {
  muted = !muted;
  localStorage.muted = muted ? 'yes' : 'no';
  if (muted && mode === 'speak') cancel();
  if (!muted) audio.wake();
  sound();
};
$('#mic').onclick = () => {
  if (mode === 'listen') return audio.finish();
  if (mode !== 'idle') return cancel();
  continuous = localStorage.handsfree !== 'no' && !document.hidden;
  startListening();
};
$('#message').oninput = () => {
  if (!$('#endConversation').hidden) cancel();
  continuous = false;
  $('#send').disabled = !$('#message').value.trim() || !!ticket;
};
$('#composer').onsubmit = (e) => {
  e.preventDefault();
  const text = $('#message').value.trim();
  if (!text || ticket) return;
  $('#message').value = '';
  continuous = false;
  submit('ask', { text }, text);
};
for (const allow of [true, false])
  $(allow ? '#allow' : '#deny').onclick = () => {
    const id = ticket;
    ticket = null;
    $('#approve').hidden = true;
    submit('confirm', { ticket: id, allow }, $('#question').textContent);
  };
for (const el of document.querySelectorAll('[data-panel]')) el.onclick = () => open(el.dataset.panel);
$('#drawer').oncancel = (e) => {
  e.preventDefault();
  close();
};
// A native select or keyboard activation may report (0, 0). Only a pointer
// gesture that actually started on the modal backdrop can dismiss the drawer.
const drawer = $('#drawer');
const dismissChoices = attachChoices(drawer);
let backdropPointer;
function onBackdrop(e) {
  if (e.target !== drawer) return false;
  const { left, right, top, bottom } = drawer.getBoundingClientRect();
  return e.clientX < left || e.clientX >= right || e.clientY < top || e.clientY >= bottom;
}
drawer.onpointerdown = (e) => {
  backdropPointer = e.button === 0 && onBackdrop(e) ? e.pointerId : undefined;
};
drawer.onpointercancel = () => (backdropPointer = undefined);
drawer.onpointerup = (e) => {
  const dismiss = e.pointerId === backdropPointer && onBackdrop(e);
  backdropPointer = undefined;
  if (dismiss) close();
};
$('#close').onclick = close;
for (const source of ['camera', 'screen'])
  $('#' + source).onclick = () => {
    if (awareness.active(source)) awareness.stop(source);
    else open(source);
  };
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !panel && !ticket && !modalOpen) {
    cancel();
    greet();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    continuous = false;
    if (mode === 'listen' || !$('#endConversation').hidden) cancel();
  }
  if (!document.hidden && state) refresh().catch(() => connection(false));
});
window.addEventListener('pagehide', () => {
  panelController.abort();
  standby.stop();
  cancel();
  awareness.stop();
});
sound();
setMode('idle', 'Tap the mic to talk');
async function connect() {
  if (pairingCode) {
    // A QR scan in a browser that is already paired should not add a duplicate.
    if (auth) {
      try {
        await refresh(true);
        return;
      } catch (error) {
        if (panel !== 'pair') throw error;
      }
    }
    try {
      const label = /Android/i.test(navigator.userAgent)
        ? 'Android'
        : /iPhone|iPad/i.test(navigator.userAgent)
          ? 'iPhone'
          : 'Phone';
      const paired = await request('pair', { code: pairingCode, label });
      auth = paired.key;
      localStorage.athenaKey = auth;
      if (paired.state) {
        applyState(paired.state);
        if (panel === 'pair') close();
        return;
      }
    } catch (error) {
      open('pair');
      notify(error.message);
      return;
    }
  }
  await refresh(true);
  if (panel === 'pair' && state) close();
}
connect().catch((e) => {
  if (!panel) {
    connection(false);
    notify(e.message);
  }
});
function resumeConnection() {
  if (!panel || state) refresh().catch(() => connection(false));
}
window.addEventListener('online', resumeConnection);
window.addEventListener('pagehide', () => devices.stop());
window.addEventListener('pageshow', () => devices.start());
setInterval(resumeConnection, 5500);
