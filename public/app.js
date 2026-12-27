import { createToday } from './today.js';
import { createConnect } from './connect.js';
import { attachChoices } from './choices.js';
import * as audio from './audio.js';
import { renderPanel } from './panels.js';
import { monitor } from './monitor.js';
import { toggleOverlay } from './overlay.js';
import { nativeSpeechAvailable, nativeListen } from './onspeech.js';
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
  overlay: toggleOverlay,
  preview,
  toggleWake,
  followSeconds,
  muted: () => muted,
  copy: copyText,
  edit: editQuestion,
  readTurn,
  listenHere,
  prepareChime: () => {
    if (!muted) audio.wake();
  },
  chime: () => {
    if (!muted && mode === 'idle' && !remoteActive && !playbackBlocked() && !ticket) audio.chime();
  },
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
const bootPanel = new URLSearchParams(location.search).get('panel');
let state,
  panel,
  ticket,
  mode = 'idle',
  cycle = 0,
  noticeTimeout,
  continuous = false;
const trail = [];
const drafts = ['', ''];
let sendingDraft;
let waitingReply, turn, updateQuick, speech;
function drawSpeech() {
  const active = !!speech;
  $('#voicePlayer').hidden = !active;
  $('#holdHome').hidden = !speech?.started;
  const read = $('#readerListen');
  if (read) read.hidden = active && speech.text === turn?.reply;
  if (!active) {
    $('#playerText').textContent = '';
    $('#playerState').textContent = '';
    return;
  }
  const { paused, started, kind, text } = speech;
  const label = paused ? 'Resume' : 'Pause';
  const symbol = icon(paused ? 'play' : 'pause');
  $('#voicePlayer').dataset.playing = String(started && !paused);
  $('#playerState').textContent = paused
    ? 'Paused'
    : !started
      ? 'Preparing voice…'
      : kind === 'live'
        ? 'Live reply'
        : kind === 'replay'
          ? 'Reading aloud'
          : 'Speaking';
  $('#playerText').textContent = started ? text : 'Athena';
  $('#holdReply').hidden = !started;
  $('#holdReply').innerHTML = symbol;
  $('#holdReply').title = label + ' reply';
  $('#holdReply').setAttribute('aria-label', label + ' reply');
  $('#holdHome').innerHTML = symbol + label;
}
function toggleSpeech() {
  if (!speech?.started) return;
  speech.paused = !speech.paused;
  if (!speech.paused) audio.wake();
  audio.pauseSpeech(speech.paused);
  devices.stage(speech.paused ? 'idle' : 'speak');
  $('#hint').textContent = speech.paused ? 'Paused · Tap mic to stop' : 'Speaking · Tap to stop';
  drawSpeech();
}
$('#holdReply').onclick = $('#holdHome').onclick = toggleSpeech;
$('#stopReply').onclick = cancel;
async function speak(text, c, kind, reveal) {
  speech = { text, kind, paused: false, started: false };
  setMode('speak', 'Preparing voice…');
  drawSpeech();
  try {
    await audio.play(text, state.profile, request, () => {
      if (c !== cycle) return;
      speech.started = true;
      waitingReply = undefined;
      reveal?.();
      setMode('speak', 'Speaking · Tap to stop');
      drawSpeech();
    });
    if (c === cycle && !speech.started) reveal?.();
  } catch (error) {
    if (c !== cycle) return;
    reveal?.();
    notify(error.message);
  } finally {
    if (c === cycle) {
      speech = undefined;
      drawSpeech();
    }
  }
}
async function listenHere(text) {
  if (ticket || mode === 'wait') return notify('Finish your current request first.');
  if (!state || !$('#status').classList.contains('on')) return;
  cancel();
  const c = cycle;
  await speak(text, c, 'replay');
  if (c === cycle) setMode('idle', idleHint());
}

const message = $('#message');
function fitMessage() {
  message.style.height = 'auto';
  message.style.height = Math.min(message.scrollHeight, 108) + 'px';
}
function draft(text) {
  message.value = text;
  message.dispatchEvent(new Event('input'));
}
function editQuestion(text) {
  if (ticket) return notify('Answer the permission request first.');
  if (message.value.trim() && message.value !== text)
    return notify('Finish or clear your current draft first.');
  if (panel) close();
  if (mode !== 'idle') cancel();
  draft(text);
  message.focus();
  message.setSelectionRange(text.length, text.length);
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    notify('Reply copied');
  } catch {
    notify('Clipboard unavailable. Select the reply text to copy it.');
  }
}
function readTurn(value) {
  turn = value;
  open('reader');
}
$('#editPrompt').onclick = () => editQuestion($('#question').textContent);
$('#copyReply').onclick = () => copyText($('#reply').textContent);
$('#readReply').onclick = () =>
  readTurn({ user: $('#question').textContent, reply: $('#reply').textContent });

let muted = localStorage.muted === 'yes';
let reminderDraft, draftTimeout;
function suggestTime(title) {
  clearTimeout(draftTimeout);
  reminderDraft = title;
  $('#timeChoices').hidden = !title;
  if (title) draftTimeout = setTimeout(() => suggestTime(), 120000);
}
$('#timeChoices').onclick = (event) => {
  const button = event.target.closest('button');
  if (!button || !reminderDraft) return;
  const title = reminderDraft;
  cancel();
  if (button.id === 'pickWhen') {
    suggestTime();
    today.fromReply(title, 'reminder');
  } else {
    const text = button.dataset.answer;
    submit('ask', { text }, text);
  }
};
const awareness = monitor(ui);
const today = (ui.today = createToday(ui));
let modalOpen = false,
  remoteActive = false;
let remoteTimeout;
function playbackBlocked() {
  const note = $('#noteBox audio');
  return (
    modalOpen || panel === 'calibration' || !!$('#noteBox[data-recording]') || (note && !note.paused)
  );
}
const devices = (ui.connect = createConnect({
  request,
  open,
  close,
  notify,
  refresh,
  awareness,
  submit,
  state: () => state,
  muted: () => muted,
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
    if (speech?.kind === 'live' && (e.disconnected || (e.mode === 'wait' && e.question))) cancel();
    if (ticket || mode !== 'idle' || playbackBlocked()) {
      if (e.mode === 'reply') notify('Live reply · ' + e.reply.slice(0, 100));
      return;
    }
    if (e.mode === 'listen') say('I’m listening.');
    if (e.mode === 'idle' && $('#reply').textContent === 'I’m listening.') greet();
    if (e.mode === 'wait' && e.question) say('One moment…', e.question);
    if (e.mode === 'reply') {
      continuous = false;
      if (e.voice && !muted) present({ reply: e.reply }, ++cycle, e.question, 'live');
      else {
        say(e.reply, e.question, true);
        if (panel) notify('Live reply · ' + e.reply.slice(0, 100));
      }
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
    updateQuick?.();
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
function voiceTurn(text, fromWake, follow = false, speaker = null) {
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
    suggestTime();
    if (off) standby.stop(true);
    if (!follow) greet();
    notify(off ? 'Microphone off' : 'Conversation ended');
    return;
  }
  if (follow && /^(?:repeat that|say that again|could you repeat that)$/.test(phrase)) {
    return present({ reply: $('#reply').textContent }, ++cycle, $('#question').textContent);
  }
  if (
    follow &&
    /^(?:mm+|mm-?hm+|uh-?huh|ok(?:ay)?|yeah|yep|right|sure|alright|thanks|thank you)[.!]*$/i.test(phrase)
  ) {
    // Backchannels are continuation signals, not new questions.
    startListening(false, true);
    return;
  }
  return submit(
    'ask',
    { text, voice: true, wake: fromWake, ...(speaker?.name ? { speaker } : {}) },
    text
  );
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
    suggestTime();
    today.sync(null);
    trail.length = 0;
    turn = null;
    ticket = null;
    $('#approve').hidden = true;
    drafts.fill('');
    draft('');
    greet();
    continuous = false;
    cancel();
    awareness.stop();
    awareness.sync();
    $('#status').classList.remove('on');
    $('#status span').textContent = 'Locked';
    $('#status').setAttribute('aria-label', 'Locked');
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
  const wasOnline = $('#status').classList.contains('on');
  if (!on && state && wasOnline) {
    suggestTime();
    today.sync(null);
    if (panel) close();
    devices.stop();
    if (sendingDraft && !message.value) draft(sendingDraft);
    if (mode === 'wait') say('Connection lost. Check your history before resending.');
    $('#breakStatus').hidden = $('#wakeToggle').hidden = true;
    standby.stop();
    cancel();
    awareness.stop();
  }
  $('#status').classList.toggle('on', on);
  $('#status span').textContent = on ? 'Online' : 'Offline';
  $('#status').title = on ? 'Quick controls · Ctrl / ⌘ K' : 'Retry connection';
  $('#status').setAttribute('aria-label', on ? 'Online · Quick controls' : 'Offline · Retry connection');
  $('#status').classList.toggle('offline', !on);
  if (!on) {
    $('#hint').textContent = 'Offline · Tap the status light to retry';
    $('#send').disabled = true;
    $('#mic').disabled = true;
  } else if (!wasOnline) {
    $('#send').disabled = !message.value.trim() || !!ticket;
    $('#mic').disabled = !!ticket;
    if (mode === 'idle' && !ticket) $('#hint').textContent = idleHint();
    if (state) devices.start();
  }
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
    const character = document.querySelector('#character');
    if (character) character.dataset.mood = state.pallas?.mood || 'bright';
    $('#wakeToggle').hidden = !state.engines.wake || !state.engines.hearing;
    if (!$('#wakeToggle').hidden && standby.status() === 'off') standby.start();
    focusStatus(data.focus).catch((e) => notify(e.message));
  }
  if (previous && state && previous.solo !== state.solo && panel === 'today') close();
  today.sync(state, data.hostTime);
  if (data.same) return;
  const old = previous;
  if (old && old.solo !== state.solo) {
    if (panel === 'reader' || panel === 'history') close();
    ticket = null;
    $('#approve').hidden = true;
    cancel();
    // Keep each draft in this tab and out of the other conversation.
    drafts[Number(old.solo)] = message.value;
    draft(drafts[Number(state.solo)]);
    greet();
  }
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
    (panel === 'history' && JSON.stringify(old?.history) !== JSON.stringify(state.history)) ||
    panel === 'insights' ||
    (panel === 'memory' &&
      !$('#drawer input:focus') &&
      !$('#drawer [id^=update-]') &&
      !$('#f-text')?.value)
  )
    open(panel);
}
function greet() {
  suggestTime();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  $('#dialogue').classList.remove('talking');
  $('#reply').textContent = greeting + (state?.profile.name ? ', ' + state.profile.name : '') + '.';
  $('#hint').textContent = idleHint();
  $('#question').hidden = true;
  $('#question').textContent = '';
  $('#replyActions').hidden = true;
}
function say(text, question = '', complete = false) {
  if (complete) suggestTime();
  $('#replyActions').hidden = !complete;
  $('#editPrompt').hidden = !question;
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
  mic.disabled = Boolean(ticket) || !$('#status').classList.contains('on');
  $('#send').disabled = !message.value.trim() || !!ticket || !$('#status').classList.contains('on');
}
function cancel() {
  if (speech) {
    speech = undefined;
    drawSpeech();
  }
  sendingDraft = undefined;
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
async function present(data, c, question = '', kind = 'reply') {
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
    if (c !== cycle) return;
    say(data.reply, question, !ticket);
    suggestTime(data.reminderDraft);
  };
  const speakHere = !ticket && !muted && !data.remoteVoice && !playbackBlocked();
  if (!speakHere) reveal();
  if (ticket) {
    continuous = false;
    setMode('idle', 'Needs your permission');
    return;
  }
  if (speakHere) {
    waitingReply = reveal;
    await speak(data.reply, c, kind, reveal);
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
async function submit(op, body, question = '', typed = false) {
  if (!state || ticket) return;
  if (!$('#status').classList.contains('on')) return notify('Reconnect to your PC before sending.');
  if (speech) {
    speech = undefined;
    drawSpeech();
  }
  waitingReply = undefined;
  audio.wake();
  audio.silence();
  const c = ++cycle;
  sendingDraft = typed ? question : undefined;
  if (op === 'ask' && reminderDraft) body = { ...body, reminderDraft, solo: state.solo };
  suggestTime();
  say('One moment…', question);
  setMode('wait', 'Thinking · Tap to stop');
  try {
    const response = await request(op, body);
    if (c === cycle) {
      sendingDraft = undefined;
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
      if (typed && !message.value) draft(question);
      say(
        e instanceof TypeError ? 'Connection lost. Check your history before resending.' : e.message,
        question
      );
      if (op === 'ask' && question) $('#replyActions').hidden = $('#editPrompt').hidden = false;
    }
  }
}
async function startListening(fromWake = false, follow = false) {
  if (!state || ticket || !$('#status').classList.contains('on')) return;
  audio.wake();
  const c = ++cycle;
  setMode('wait', 'Opening microphone…', follow);
  if (nativeSpeechAvailable() && localStorage.onDeviceSpeech !== 'no') {
    try {
      const text = await nativeListen({
        maxMs: follow ? 9000 : 12000,
        onSpeech: () => {
          if (fromWake && !muted) audio.cue();
          setMode('listen', follow ? 'Listening · On-device' : 'On-device speech', follow);
        }
      });
      if (c !== cycle) return;
      await voiceTurn(text, fromWake, follow, null);
    } catch (e) {
      if (c !== cycle) return;
      cancel();
      say(e.message || 'On-device speech failed. Try the PC mic or check Settings.');
    }
    return;
  }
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
    const { text, speaker } = await request('listen', pcm);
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
    await voiceTurn(text, fromWake, follow, speaker);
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
function panelPosition() {
  const field = $('#findTurn') || $('#findControl');
  const current = document.activeElement;
  const index = [...$('#panel').querySelectorAll('button')].indexOf(current);
  return {
    name: panel,
    scroll: $('#drawer').scrollTop,
    query: field?.value,
    // Preserve only the editable profile values. Never retain API key or pairing fields.
    profile:
      panel === 'settings' && $('#preferences')
        ? Array.from($('#preferences').elements)
            .filter((el) => el.id && el.matches('select,input'))
            .map((el) => [
              el.id,
              el.type === 'checkbox' ? 'checked' : 'value',
              el.type === 'checkbox' ? el.checked : el.value
            ])
        : undefined,
    focus: field && field === current ? 'search' : index
  };
}
function goBack() {
  const last = trail.pop();
  if (last) open(last.name, last);
  else close();
}
function open(name, restore) {
  if (!state && !['pair', 'unlock'].includes(name)) return;
  if (state && !$('#status').classList.contains('on')) return retry();
  const wasOpen = $('#drawer').open;
  if (!state || !wasOpen || ['pair', 'unlock'].includes(panel)) trail.length = 0;
  else if (!restore) {
    if (name === panel) {
      if (name === 'history') restore = panelPosition();
    } else {
      const prior = trail.findIndex((pos) => pos.name === name);
      if (prior >= 0) restore = trail.splice(prior)[0];
      else trail.push(panelPosition());
    }
  }
  if (name !== 'reader') turn = null;
  $('#notice').hidden = true;
  panelController.abort();
  panelController = new AbortController();
  if (mode === 'listen' || !$('#endConversation').hidden || name === 'calibration') cancel();
  standby.suspend();
  continuous = false;
  dismissChoices();
  const changed = panel !== name;
  panel = name;
  $('#close').hidden = !state;
  $('#back').hidden = !trail.length;
  $('#drawer').dataset.page = name;
  updateQuick = undefined;
  const rendered = renderPanel(name, state, {
    ...ui,
    turn,
    awareness,
    login: async (key) => {
      auth = key;
      await refresh(true);
      close();
    }
  });
  if (name === 'quick') updateQuick = rendered;
  if (name === 'reader') drawSpeech();
  if (name === 'settings' && restore?.profile) {
    for (const [id, key, value] of restore.profile) {
      const el = document.getElementById(id);
      if (el) el[key] = value;
    }
  }
  if (!wasOpen) $('#drawer').showModal();
  const field = $('#findTurn') || $('#findControl');
  if (field && restore?.query) {
    field.value = restore.query;
    field.dispatchEvent(new Event('input'));
  }
  const focus =
    restore?.focus === 'search' ? field : $('#panel').querySelectorAll('button')[restore?.focus];
  if (focus) focus.focus({ preventScroll: true });
  else if (name === 'quick' && matchMedia('(pointer:fine)').matches)
    field.focus({ preventScroll: true });
  else if (changed && wasOpen)
    $('#back').hidden
      ? $('#close').focus({ preventScroll: true })
      : $('#back').focus({ preventScroll: true });
  if (changed || restore) $('#drawer').scrollTop = restore?.scroll || 0;
}
function close() {
  panelController.abort();
  if (!state) return;
  if (mode === 'speak' && panel === 'settings' && !speech) cancel();
  dismissChoices();
  $('#drawer').close();
  panel = null;
  trail.length = 0;
  turn = null;
  updateQuick = undefined;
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
message.oninput = () => {
  fitMessage();
  if (!$('#endConversation').hidden) cancel();
  continuous = false;
  $('#send').disabled = !message.value.trim() || !!ticket || !$('#status').classList.contains('on');
};
$('#composer').onsubmit = (e) => {
  e.preventDefault();
  const text = $('#message').value.trim();
  if (!text || ticket || !state || !$('#status').classList.contains('on')) return;
  draft('');
  continuous = false;
  submit('ask', { text }, text, true);
};
message.onkeydown = (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!e.repeat) $('#send').click();
  } else if (
    e.key === 'ArrowUp' &&
    !message.value &&
    !$('#editPrompt').hidden &&
    !$('#replyActions').hidden
  ) {
    e.preventDefault();
    editQuestion($('#question').textContent);
  }
};
window.addEventListener('resize', () => {
  if (message.value) fitMessage();
});
async function retry() {
  const button = $('#status');
  if (button.disabled) return;
  button.disabled = true;
  $('#status span').textContent = 'Connecting';
  try {
    await refresh(true);
    notify('Connected to your PC');
  } catch {
    if (!panel) {
      connection(false);
      notify('Open Athena on your PC and check the network.');
    }
  } finally {
    button.disabled = false;
  }
}
$('#status').onclick = () => (state && $('#status').classList.contains('on') ? open('quick') : retry());
$('#back').onclick = goBack;
// Keep Athena's voice out of recordings and avoid talking over a media preview.
$('#panel').addEventListener(
  'click',
  (e) => {
    if (e.target.closest('#recordNote') && mode === 'speak') cancel();
  },
  true
);
document.addEventListener(
  'play',
  (e) => {
    if (e.target.matches('#noteBox audio, #mediaBody audio, #mediaBody video') && mode === 'speak')
      cancel();
  },
  true
);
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
  goBack();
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
  if (e.defaultPrevented || e.isComposing) return;
  if (
    (e.metaKey || e.ctrlKey) &&
    e.shiftKey &&
    e.key.toLowerCase() === 'y' &&
    state &&
    !modalOpen &&
    !panel
  ) {
    e.preventDefault();
    open('today');
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !e.altKey && state && !modalOpen) {
    e.preventDefault();
    if (!panel) $('#status').click();
    else if (panel === 'quick') close();
    else if (panel === 'history') $('#findTurn').focus();
    return;
  }
  if (e.key === 'Escape' && panel && e.target.matches('input[type=search]') && e.target.value) {
    e.preventDefault();
    e.target.value = '';
    e.target.dispatchEvent(new Event('input'));
    return;
  }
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
  if (bootPanel && state && !panel) {
    const allowed = ['today', 'inbox', 'memory', 'devices', 'settings', 'quick'];
    if (allowed.includes(bootPanel)) {
      const clean = new URL(location.href);
      clean.searchParams.delete('panel');
      history.replaceState({}, '', clean.pathname + clean.search + clean.hash);
      open(bootPanel);
    }
  }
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

// Phone share bridge: Android share sheet and iOS "Open URL" shortcuts hand text to this hook.
window.__athenaShare = async (text) => {
  const value = String(text || '').trim().slice(0, 20000);
  if (!value) return false;
  const isLink = /^https?:\/\/\S+$/i.test(value);
  try {
    await request(
      'capture',
      isLink ? { action: 'add', kind: 'link', url: value } : { action: 'add', kind: 'note', text: value, source: 'share' }
    );
    open('inbox');
    notify('Saved to Inbox.');
    return true;
  } catch (e) {
    notify(e.message);
    return false;
  }
};

// Voice barge-in: speaking over a reply stops it and hands the turn to listening.
audio.onBargeIn(() => {
  if (mode === 'speak' && speech) {
    cancel();
    startListening(false, true);
  }
});
