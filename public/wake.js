import { microphone, openAudio, rms, toPcm } from './audio.js';

// Buffer a little before the first voiced frame to avoid clipping the initial "A".
// Check only the opening seconds for a keyword. Only a hit can request transcription.
export function detector(rate, request, trigger, failed) {
  const seconds = 1024 / rate;
  const before = Math.ceil(0.22 / seconds);
  let pre = [],
    frames = [],
    duration = 0,
    quiet = 0,
    voiced = 0;
  let sensitivity = voiceProfile()?.sensitivity ?? 0.009;
  let probe,
    checking,
    floor = 0.002;
  function reset() {
    probe?.abort();
    probe = undefined;
    checking = false;
    pre = [];
    frames = [];
    duration = quiet = voiced = 0;
  }
  function recording(channel) {
    return toPcm(
      frames.map((f) => f[channel]),
      rate
    );
  }
  function check() {
    const controller = new AbortController();
    probe = controller;
    const clean = recording('frame');
    // A short name has little context. Try a second mix if strong suppression
    // obscured the consonants. Both keyword and transcript must still agree.
    let name;
    if (clean.length < 32000) {
      const words = recording('words');
      name = Int16Array.from(clean, (sample, i) => (3 * sample + words[i]) / 4);
    }
    const lookup = request('wake', clean, controller.signal).then((result) => ({ ...result, name }));
    // Settle failure immediately even when speech continues for several seconds.
    lookup.then(
      ({ detected }) => {
        if (probe === controller && !detected) reset();
      },
      (error) => {
        if (probe === controller) failed(error);
      }
    );
    return lookup;
  }
  async function finish(candidate, controller) {
    checking = true;
    try {
      const { detected, name } = await candidate;
      if (controller !== probe || !detected) return;
      let { text } = await request('listen?activation=1', name ?? recording('words'), controller.signal);
      if (name && text === null && controller === probe)
        ({ text } = await request('listen?activation=1', recording('words'), controller.signal));
      if (controller === probe && typeof text === 'string') trigger(text);
    } catch (error) {
      if (controller === probe) failed(error);
    } finally {
      if (controller === probe) reset();
    }
  }
  let candidate;
  function push(frame, words = frame) {
    if (checking) return;
    const volume = rms(frame);
    const speech = volume > Math.max(sensitivity, Math.min(0.045, floor * 3));
    if (!frames.length && !speech) {
      floor = floor * 0.97 + volume * 0.03;
      if (pre.length >= before) pre.shift();
      pre.push({ frame, words });
      return;
    }
    if (!frames.length) {
      frames = pre;
      pre = [];
    }
    frames.push({ frame, words });
    duration += seconds;
    if (speech) {
      quiet = 0;
      voiced += seconds;
    } else quiet += seconds;
    const done = quiet > 0.64 || duration >= 24;
    if (voiced < 0.12 && (done || duration > 1.25)) {
      reset();
      return;
    }
    // A calibrated standalone call opens a fresh listening turn only.
    // Never submit these samples as a command.
    if (done && !probe && voiceProfile() && personalMatch(recording('frame'))) {
      reset();
      trigger('');
      return;
    }
    if (!probe && (done || duration >= 2.7)) candidate = check();
    if (done) finish(candidate, probe);
  }
  return {
    push,
    reset,
    refresh() {
      sensitivity = voiceProfile()?.sensitivity ?? 0.009;
      reset();
    }
  };
}

// Only one page in this browser may hold the standby microphone.
export function wakeListener({ request, trigger, allowed, render, notify }) {
  let active,
    status = 'off',
    cooldown = 0;
  function show(value) {
    status = value;
    render(value);
  }
  function stop(forget = false) {
    if (forget) localStorage.removeItem('wakeWord');
    const old = active;
    active = undefined;
    old?.close.abort();
    old?.detector?.reset();
    old?.stream?.getTracks().forEach((t) => t.stop());
    old?.node?.disconnect();
    old?.source?.disconnect();
    old?.release?.();
    show('off');
  }
  function suspend() {
    active?.detector?.reset();
    cooldown = performance.now() + 450;
  }
  function start(manual = false) {
    if (active || (!manual && localStorage.wakeWord !== 'yes')) return;
    const session = { close: new AbortController() };
    active = session;
    show('starting');
    function fail(error) {
      if (active !== session) return;
      stop(error.name === 'NotAllowedError');
      show('paused');
      notify(
        error.name === 'NotAllowedError'
          ? 'Microphone permission is needed for “Hey Athena”.'
          : error.message
      );
    }
    async function run(lock) {
      if (active !== session) return;
      if (!lock) {
        show('elsewhere');
        return;
      }
      const context = await openAudio();
      if (active !== session) return;
      if (!navigator.mediaDevices?.getUserMedia || !context.audioWorklet)
        throw new Error('Wake word needs a microphone on localhost or HTTPS.');
      await context.audioWorklet.addModule('/capture.js');
      if (active !== session) return;
      const stream = await microphone();
      if (active !== session) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      session.stream = stream;
      stream.getAudioTracks()[0].onended = () =>
        fail(new Error('Microphone disconnected. Tap to resume.'));
      const node = (session.node = new AudioWorkletNode(context, 'recorder', {
        processorOptions: { command: true }
      }));
      session.source = context.createMediaStreamSource(stream);
      session.detector = detector(
        context.sampleRate,
        request,
        (text) => {
          if (active === session && allowed()) trigger(text);
        },
        fail
      );
      node.port.onmessage = ({ data }) => {
        if (active !== session || !allowed() || performance.now() < cooldown) return;
        session.detector.push(data.filtered, data.speech);
      };
      context.addEventListener(
        'statechange',
        () => {
          if (context.state !== 'running') fail(new Error('Audio paused. Tap to resume “Hey Athena”.'));
        },
        { signal: session.close.signal }
      );
      session.source.connect(node);
      node.connect(context.destination);
      localStorage.wakeWord = 'yes';
      show('on');
      await new Promise((resolve) => (session.release = resolve));
    }
    const job = navigator.locks
      ? navigator.locks.request('athena-standby', { ifAvailable: true }, run)
      : run(true);
    job.catch(fail);
  }
  return {
    start,
    stop,
    suspend,
    refresh: () => active?.detector?.refresh(),
    status: () => status,
    stream: () => active?.stream
  };
}
// A microphone-specific template of the wake phrase. Only quantized spectral
// envelopes survive calibration. Raw samples never leave this browser.
const bands = Array.from(
  { length: 48 },
  (_, i) => 2 * Math.cos((2 * Math.PI * 180 * Math.pow(30, i / 47)) / 16000)
);
const windowing = Array.from({ length: 400 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 399));
export function fingerprint(pcm) {
  const energy = [];
  for (let i = 0; i + 400 <= pcm.length; i += 240) energy.push(rms(pcm.subarray(i, i + 400)));
  const peak = Math.max(0, ...energy);
  if (peak < 140) return null;
  const threshold = Math.max(peak * 0.065, 80);
  const first = energy.findIndex((x) => x >= threshold);
  let last = energy.length - 1;
  while (last > first && energy[last] < threshold) last--;
  if (last - first < 22 || last - first > 135 || energy.filter((x) => x > threshold).length < 18)
    return null;
  const frames = [];
  const block = new Float32Array(400);
  for (let i = first; i <= last; i++) {
    for (let k = 0; k < 400; k++) block[k] = pcm[i * 240 + k] * windowing[k];
    const power = new Float64Array(16);
    for (const [j, coefficient] of bands.entries()) {
      let a = 0,
        b = 0;
      for (let k = 0; k < 400; k++) {
        const v = block[k] + coefficient * a - b;
        b = a;
        a = v;
      }
      power[Math.floor(j / 3)] += a * a + b * b - coefficient * a * b;
    }
    const logs = power.map((p) => Math.log(1 + p / (peak * peak)));
    const mean = logs.reduce((s, x) => s + x, 0) / logs.length;
    const scale = Math.max(1, rms(logs.map((v) => v - mean)));
    frames.push(Array.from(logs, (v) => Math.round(((v - mean) * 12) / scale)));
  }
  return frames;
}

// Time-warp within a narrow band so an invocation can be faster or slower.
export function distance(a, b) {
  if (!a || !b || Math.min(a.length, b.length) < 0.63 * Math.max(a.length, b.length)) return Infinity;
  let prev = new Float64Array(b.length + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= a.length; i++) {
    const row = new Float64Array(b.length + 1).fill(Infinity);
    for (let j = 1; j <= b.length; j++) {
      if (Math.abs(i / a.length - j / b.length) > 0.23) continue;
      let cost = 0;
      for (let k = 0; k < 16; k++) cost += (a[i - 1][k] - b[j - 1][k]) ** 2;
      row[j] = cost / (16 * 144) + Math.min(prev[j - 1], prev[j] + 0.04, row[j - 1] + 0.04);
    }
    prev = row;
  }
  return prev[b.length] / Math.max(a.length, b.length);
}

const profileKey = 'athenaVoicePattern1';
export function voiceProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(profileKey));
    if (p?.mic === (localStorage.micId || '') && p.samples?.length === 3) return p;
  } catch {}
}
export function forgetVoice() {
  localStorage.removeItem(profileKey);
}
export function personalMatch(pcm) {
  const p = voiceProfile();
  if (!p) return false;
  const sample = fingerprint(pcm);
  if (!sample) return false;
  const scores = p.samples.map((t) => distance(t, sample)).sort((a, b) => a - b);
  return scores[0] < p.limit && scores[1] < p.limit * 1.2;
}

export async function calibrate(signal, standby, show) {
  const ctx = await openAudio();
  if (signal.aborted) return;
  const stream = standby?.active ? standby.clone() : await microphone();
  let source, node, timeout;
  const stop = () => {
    clearTimeout(timeout);
    stream.getTracks().forEach((t) => t.stop());
    source?.disconnect();
    node?.disconnect();
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    if (signal.aborted) return;
    await ctx.audioWorklet.addModule('/capture.js');
    if (signal.aborted) return;
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'recorder', { processorOptions: { calibration: true } });
    source.connect(node);
    node.connect(ctx.destination);
    const dt = 1024 / ctx.sampleRate,
      samples = [],
      noise = [];
    let elapsed = 0,
      threshold,
      frames = [],
      pre = [],
      quiet = 0,
      delay = 0,
      levels = [];
    show('Filtering background noise…', 0, 0);
    await new Promise((resolve, reject) => {
      const fail = (message) => reject(new Error(message));
      signal.addEventListener('abort', resolve, { once: true });
      stream.getAudioTracks()[0].onended = () =>
        fail('Microphone disconnected. Check the input and retry.');
      timeout = setTimeout(
        () => fail('No clear greeting detected. Move closer to the mic and try again.'),
        45000
      );
      node.port.onmessage = ({ data }) => {
        if (signal.aborted || samples.length === 3) return;
        const volume = rms(data);
        if (threshold === undefined) {
          elapsed += dt;
          if (elapsed < 0.7) return;
          noise.push(volume);
          if (elapsed < 1.2) return;
          noise.sort((a, b) => a - b);
          threshold = Math.max(0.003, noise[Math.floor(noise.length * 0.75)] * 1.9);
        }
        if (delay > 0) {
          delay -= dt;
          return;
        }
        show(frames.length ? 'Listening… pause when done' : 'Say “Hey Athena”', samples.length, volume);
        if (!frames.length && volume < threshold) {
          pre.push(data);
          if (pre.length * dt > 0.2) pre.shift();
          return;
        }
        if (!frames.length) {
          frames = pre;
          pre = [];
        }
        frames.push(data);
        quiet = volume < threshold ? quiet + dt : 0;
        if (quiet < 0.65 && frames.length * dt < 3.2) return;
        const pcm = toPcm(frames, ctx.sampleRate);
        const sample = fingerprint(pcm);
        frames = [];
        quiet = 0;
        delay = 0.8;
        if (!sample || pcm.filter((x) => Math.abs(x) > 32750).length > pcm.length * 0.02) {
          show('Try again with just “Hey Athena”', samples.length, 0);
          return;
        }
        if (samples.some((t) => distance(sample, t) > 0.36)) {
          show('That sounded different. Repeat at your usual pace.', samples.length, 0);
          return;
        }
        samples.push(sample);
        levels.push(pcm.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0) / 32768);
        show('Got it', samples.length, 0);
        if (samples.length === 3) resolve();
      };
    });
    if (signal.aborted) return;
    const [a, b, c] = samples;
    const spread = (distance(a, b) + distance(b, c) + distance(a, c)) / 3;
    const limit = Math.min(0.285, Math.max(0.215, spread * 1.32 + 0.035));
    const sensitivity = Math.max(0.003, Math.min(0.018, Math.min(...levels) * 0.045, threshold * 1.5));
    localStorage.setItem(
      profileKey,
      JSON.stringify({ mic: localStorage.micId || '', samples, limit, sensitivity })
    );
    return true;
  } finally {
    if (node) node.port.onmessage = null;
    signal.removeEventListener('abort', stop);
    stop();
  }
}
