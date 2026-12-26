// On-device iPhone speech: records a short utterance in the WebView and asks the
// native SFSpeechRecognizer bridge to transcribe it locally with Apple's model.
export function nativeSpeechAvailable() {
  return Boolean(
    typeof window !== 'undefined' &&
      window.webkit?.messageHandlers?.athenaSpeech &&
      typeof MediaRecorder !== 'undefined'
  );
}

let sequence = 0;
const pending = new Map();
const decode64 = (value) => {
  try {
    const raw = atob(value || '');
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
};
window.__athenaNativeSpeechResult = (id, text64, err64) => {
  const job = pending.get(String(id));
  if (!job) return;
  pending.delete(String(id));
  clearTimeout(job.timer);
  const error = decode64(err64);
  if (error) job.reject(new Error(error));
  else job.resolve(decode64(text64));
};

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk)
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export async function nativeListen({ maxMs = 12000, silenceMs = 850, onSpeech } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
  });
  let recorder;
  let context;
  let timer;
  let watch;
  try {
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(
      (type) => !MediaRecorder.isTypeSupported || MediaRecorder.isTypeSupported(type)
    );
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data?.size) chunks.push(e.data);
    };
    const stopped = new Promise((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mime || 'audio/mp4' }));
      recorder.onerror = () => reject(new Error('Recorder failed.'));
    });
    context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    const started = Date.now();
    let speech = false;
    let silentSince = 0;
    let called = false;
    const finish = () => {
      if (recorder.state !== 'inactive') recorder.stop();
      clearInterval(watch);
    };
    watch = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const rms = Math.sqrt(sum / data.length);
      const now = Date.now();
      if (rms > 0.02) {
        speech = true;
        silentSince = 0;
        if (!called) {
          called = true;
          onSpeech?.();
        }
      } else if (speech) {
        if (!silentSince) silentSince = now;
        if (now - silentSince >= silenceMs) return finish();
      }
      if (now - started >= maxMs) finish();
    }, 60);
    timer = setTimeout(finish, maxMs + 1500);
    recorder.start();
    const blob = await stopped;
    const buffer = await blob.arrayBuffer();
    if (buffer.byteLength < 600) throw new Error('I didn’t catch that. Tap the mic and try again.');
    const id = String(++sequence);
    const audio = arrayBufferToBase64(buffer);
    const text = await new Promise((resolve, reject) => {
      const job = {
        resolve,
        reject,
        timer: setTimeout(() => {
          pending.delete(id);
          reject(new Error('On-device speech timed out.'));
        }, 20000)
      };
      pending.set(id, job);
      window.webkit.messageHandlers.athenaSpeech.postMessage({ id, audio });
    });
    if (!text.trim()) throw new Error('I didn’t catch that. Tap the mic and try again.');
    return text.trim();
  } finally {
    clearInterval(watch);
    clearTimeout(timer);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
    context?.close?.().catch(() => {});
  }
}
