import { wake } from './audio.js';
import { react } from './stage.js';

const sources = ['screen', 'camera'];
const labels = { screen: 'Screen', camera: 'Camera' };
const messages = {
  waiting: 'Waiting for desktop access…',
  on: 'Analyzing…',
  unavailable: 'Unavailable',
  denied: 'Permission declined',
  ended: 'Sharing ended'
};
export function monitor({ $, request, notify, icon }) {
  const sessions = new Map();
  const rows = {};
  let desktop,
    pending = false;
  for (const kind of Object.keys(labels)) {
    const row = document.createElement('div');
    row.className = 'feed';
    row.dataset.source = kind;
    row.hidden = true;
    row.innerHTML =
      '<video muted playsinline autoplay hidden></video><div><strong>' +
      labels[kind] +
      '</strong><small></small></div><button aria-label="Stop ' +
      labels[kind].toLowerCase() +
      '">' +
      icon('x') +
      '</button>';
    $('#feeds').append(row);
    row.querySelector('button').onclick = () => stop(kind);
    rows[kind] = { row, video: row.querySelector('video'), caption: row.querySelector('small') };
  }
  function render() {
    const native = desktop?.running;
    $('#monitor').hidden = !native && !sessions.size;
    $('#live').textContent = native ? 'Desktop sharing' : 'Tab sharing';
    $('#stopWatch').textContent = native || sessions.size > 1 ? 'Stop all' : 'Stop';
    for (const [kind, { row, video, caption }] of Object.entries(rows)) {
      const local = native && sources.includes(kind);
      const state = desktop?.sources[kind];
      const session = sessions.get(kind);
      row.hidden = !session && !local;
      video.hidden = !session?.stream;
      row.querySelector('button').hidden = local || (!native && sessions.size === 1);
      if (local) caption.textContent = desktop.captions[kind] || messages[state] || '';
      if (sources.includes(kind)) {
        const active = local ? state === 'on' : !!session;
        const button = $('#' + kind);
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
        button.title = (local ? 'Manage sharing · ' : active ? 'Stop ' : 'Share ') + kind;
        button.setAttribute('aria-label', button.title);
      }
    }
  }
  function stop(kind) {
    if (!kind) {
      for (const key of [...sessions.keys()]) stop(key);
      return;
    }
    const session = sessions.get(kind);
    if (!session) return;
    sessions.delete(kind);
    clearTimeout(session.timeout);
    session.stream?.getTracks().forEach((t) => t.stop());
    rows[kind].video.srcObject = null;
    request('blind', { source: kind }).catch(() => {});
    render();
  }
  function sync(value) {
    if (pending) return;
    if (value?.error && value.error !== desktop?.error) notify(value.error);
    desktop = value;
    if (desktop?.running) {
      for (const source of sources) stop(source);
    }
    render();
  }
  async function always(enabled) {
    if (pending) return;
    pending = true;
    let result;
    try {
      if (enabled) for (const source of sources) stop(source);
      result = await request('always', { enabled });
    } finally {
      pending = false;
    }
    sync(result);
  }
  $('#stopWatch').onclick = async () => {
    stop();
    if (desktop?.running)
      try {
        await always(false);
      } catch (e) {
        notify(e.message);
      }
  };
  async function start(kind, profile) {
    wake();
    if (kind === 'both') {
      // The desktop picker needs an active user gesture. Ask for it first.
      await start('screen', profile);
      if (sessions.has('screen')) await start('camera', profile);
      return;
    }
    if (sessions.has(kind) || (desktop?.running && sources.includes(kind))) return;
    const session = {};
    sessions.set(kind, session);
    const live = () => sessions.get(kind) === session;
    const { video, caption } = rows[kind];

    caption.textContent = 'Starting…';
    render();
    if (sources.includes(kind)) {
      try {
        const device = navigator.mediaDevices;
        if (kind === 'screen' && !device?.getDisplayMedia)
          throw new Error('This browser cannot share a screen. Try a desktop browser.');
        if (kind === 'camera' && !device?.getUserMedia)
          throw new Error('Camera access requires a supported browser and secure connection.');
        const media =
          kind === 'screen'
            ? await device.getDisplayMedia({ video: true, audio: false })
            : await device.getUserMedia({ video: { width: { ideal: 960 } }, audio: false });
        if (!live()) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        session.stream = media;
        video.srcObject = media;
        media.getVideoTracks()[0].onended = () => {
          if (live()) stop(kind);
        };
        render();
      } catch (e) {
        if (!live()) return;
        stop(kind);
        throw e;
      }
    }
    const later = (ms) => {
      if (live()) session.timeout = setTimeout(sample, ms);
    };
    const sample = async () => {
      if (!live()) return;
      try {
        if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return later(500);
        const canvas = document.createElement('canvas');
        const scale = Math.min(
          1,
          (kind === 'camera' ? 768 : 512) / Math.max(video.videoWidth, video.videoHeight)
        );
        canvas.width = Math.max(1, video.videoWidth * scale);
        canvas.height = Math.max(1, video.videoHeight * scale);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        const encode = (quality) =>
          new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        let image = await encode(kind === 'camera' ? 0.86 : 0.78);
        if (image?.size > 420000) image = await encode(0.6);
        if (!live()) return;
        if (!image) throw new Error('Frame unavailable.');
        const { text, reaction } = await request('vision?source=' + kind, image);
        if (!live()) return;
        if (reaction) react(reaction);
        caption.textContent = text;
        later(15000);
      } catch (e) {
        if (!live()) return;
        caption.textContent = e.message + ' Retrying…';
        later(10000);
      }
    };
    sample();
  }
  async function snapshot(allowPicker, selected) {
    const active = selected || sessions.get('screen')?.stream;
    if (!active && (!allowPicker || !navigator.mediaDevices?.getDisplayMedia))
      throw new Error('Share a screen on the PC first.');
    const stream =
      active || (await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }));
    const video = document.createElement('video');
    try {
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement('canvas');
      const ratio = Math.min(1, 2560 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = video.videoWidth * ratio;
      canvas.height = video.videoHeight * ratio;
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      if (!image || !stream.active) throw new Error('Screen sharing stopped.');
      return image;
    } finally {
      video.srcObject = null;
      if (!active) stream.getTracks().forEach((t) => t.stop());
    }
  }
  return {
    snapshot,
    screenStream: () => sessions.get('screen')?.stream,
    start,
    stop,
    active: (kind) => sessions.has(kind),
    sync,
    always,
    desktop: () => desktop
  };
}
