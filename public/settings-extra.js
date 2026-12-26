// Settings helpers: voiceprint recording and Web Push subscription (owner PC).
function authHeaders(extra = {}) {
  return {
    'x-athena': '1',
    Origin: location.origin,
    Authorization: 'Bearer ' + localStorage.athenaKey,
    ...extra
  };
}

async function postRaw(op, bytes) {
  const r = await fetch(location.origin + '/api/' + op, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/octet-stream' }),
    body: bytes
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(data.error || 'Request failed (' + r.status + ')');
  return data;
}

function downsampleTo16k(buffer) {
  const data = buffer.getChannelData(0);
  const ratio = buffer.sampleRate / 16000;
  const length = Math.max(1, Math.floor(data.length / ratio));
  const out = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const idx = i * ratio;
    const i0 = Math.floor(idx);
    const i1 = Math.min(data.length - 1, i0 + 1);
    const frac = idx - i0;
    const value = data[i0] * (1 - frac) + data[i1] * frac;
    out[i] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
  }
  return out;
}

export async function recordSample(ms = 3000) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
    throw new Error('Microphone recording is not available in this browser.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
  });
  try {
    const chunks = [];
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => {
      if (e.data?.size) chunks.push(e.data);
    };
    await new Promise((resolve, reject) => {
      recorder.onerror = () => reject(new Error('Recording failed.'));
      recorder.onstop = resolve;
      recorder.start();
      setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, ms);
    });
    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    const decoded = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
    return downsampleTo16k(decoded);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export async function enrollSpeaker(name) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('Enter a speaker name first.');
  const pcm = await recordSample(3000);
  return postRaw('speaker?action=enroll&name=' + encodeURIComponent(clean), pcm.buffer);
}

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupport() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function pushStatus() {
  if (!pushSupport()) return 'unsupported';
  try {
    const registration = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('/sw.js'));
    const sub = await registration.pushManager.getSubscription();
    return sub ? 'on' : Notification.permission === 'denied' ? 'denied' : 'off';
  } catch {
    return 'off';
  }
}

export async function enablePush(request, pushKey) {
  if (!pushSupport()) throw new Error('Push notifications are not supported in this browser.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted.');
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(pushKey)
    });
  }
  const raw = subscription.toJSON();
  await request('push', {
    action: 'subscribe',
    endpoint: raw.endpoint,
    p256dh: raw.keys?.p256dh,
    auth: raw.keys?.auth,
    label: /Android/.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : 'Browser'
  });
  return 'on';
}

export async function disablePush(request) {
  if (!pushSupport()) return 'off';
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe().catch(() => {});
    await request('push', { action: 'unsubscribe', endpoint }).catch(() => {});
  }
  return 'off';
}
