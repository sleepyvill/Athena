import { level as drawLevel } from './stage.js';
let meter;
export function onMeter(fn) {
  meter = fn;
}
let bargeHandler,
  bargeStream,
  bargeSource,
  bargeRaf,
  bargeActive = false;
export function onBargeIn(fn) {
  bargeHandler = fn;
}
function stopBargeWatch() {
  bargeActive = false;
  cancelAnimationFrame(bargeRaf);
  bargeRaf = undefined;
  try {
    bargeSource?.disconnect();
  } catch {}
  bargeSource = undefined;
  bargeStream?.getTracks().forEach((t) => t.stop());
  bargeStream = undefined;
}
async function startBargeWatch() {
  if (!bargeHandler || bargeActive || !navigator.mediaDevices?.getUserMedia || localStorage.bargeIn === 'no')
    return;
  bargeActive = true;
  try {
    const stream = await microphone();
    if (!bargeActive) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    bargeStream = stream;
    const source = context.createMediaStreamSource(stream);
    bargeSource = source;
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let hits = 0;
    const started = Date.now();
    const watch = () => {
      if (!bargeActive) return;
      analyser.getFloatTimeDomainData(data);
      const value = rms(data);
      if (Date.now() - started > 380) {
        if (value > 0.085) hits++;
        else hits = Math.max(0, hits - 1);
        if (hits >= 5) {
          stopBargeWatch();
          bargeHandler?.();
          return;
        }
      }
      bargeRaf = requestAnimationFrame(watch);
    };
    watch();
  } catch {
    stopBargeWatch();
  }
}
function level(value = 0, voice = false) {
  drawLevel(value, voice);
  if (value > 0) meter?.(Math.min(1, value), voice);
}
let context,
  tracks,
  end,
  player,
  hold,
  version = 0;
export function wake() {
  context ??= new AudioContext();
  if (context.state !== 'running') return context.resume().catch(() => {});
}
export async function openAudio() {
  const ready = wake();
  if (ready) {
    // Firefox starts asynchronously. A blocked resume can stay pending until the next tap.
    await Promise.race([ready, new Promise((resolve) => setTimeout(resolve, 1500))]);
  }
  if (context.state !== 'running') throw new Error('Tap the mic or a voice preview to enable sound.');
  return context;
}
// Pause only the reply. Wake detection and microphone capture share this AudioContext.
export function pauseSpeech(paused) {
  if (paused && !hold) {
    let release;
    const ready = new Promise((resolve) => {
      release = resolve;
    });
    hold = { ready, release };
    player?.pause();
    level();
  } else if (!paused && hold) {
    hold.release();
    hold = null;
  }
}

export function silence() {
  version++;
  pauseSpeech(false);
  if (player) {
    player.stop();
    player = null;
  }
  if (end) end(false);
  tracks?.getTracks().forEach((t) => t.stop());
  level();
}
export function finish() {
  end?.(true);
}

export function microphone() {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: { ideal: localStorage.micId || 'default' },
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });
}
export function toPcm(input, rate) {
  const stride = rate / 16000;
  const pcm = new Int16Array(Math.floor((input.length * 1024) / stride));
  for (let i = 0; i < pcm.length; i++) {
    const start = Math.floor(i * stride),
      stop = Math.floor((i + 1) * stride);
    let sum = 0;
    for (let j = start; j < stop; j++) sum += input[j >> 10][j % 1024];
    pcm[i] = Math.round(Math.max(-1, Math.min(1, sum / (stop - start))) * 32767);
  }
  return pcm;
}
export function rms(frame) {
  let sum = 0;
  for (const v of frame) sum += v * v;
  return Math.sqrt(sum / frame.length);
}
export async function listen(onStart, standby, sensitivity = 0.014, followSeconds = 0, onSpeech) {
  if (!navigator.mediaDevices?.getUserMedia || !context.audioWorklet)
    throw new Error('Microphone capture needs a supported browser on localhost or HTTPS.');
  const current = version;
  const stream = standby?.active ? standby.clone() : await microphone();
  if (current !== version) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  tracks = stream;
  let node, source, timer;
  try {
    await context.audioWorklet.addModule('/capture.js');
    if (current !== version) return;
    const input = [],
      filtered = [];
    source = context.createMediaStreamSource(stream);
    node = new AudioWorkletNode(context, 'recorder', { processorOptions: { command: true } });
    source.connect(node);
    node.connect(context.destination);
    let speech = 0;
    const seconds = 1024 / context.sampleRate;
    const preRoll = Math.ceil(0.48 / seconds);
    let waiting = followSeconds > 0;
    let confidence = 0;
    const send = await new Promise((resolve) => {
      end = resolve;
      let duration = 0,
        silent = 0;
      const limit = () => setTimeout(() => resolve(true), 29000);
      timer = waiting ? setTimeout(() => resolve(false), followSeconds * 1000) : limit();
      node.port.onmessage = ({ data: { filtered: data, speech: waveform } }) => {
        if (!end || version !== current) return;
        const loud = rms(data);
        level(loud * 8);
        filtered.push(data);
        input.push(waveform);
        // Keep just the onset until sustained speech. A click must not
        // open a turn or send the entire pause to the recognizer.
        if (waiting) {
          if (input.length > preRoll) {
            input.shift();
            filtered.shift();
          }
          confidence = Math.max(0, confidence + (loud > sensitivity ? seconds : -seconds));
          if (confidence < 0.1) return;
          waiting = false;
          clearTimeout(timer);
          timer = limit();
          speech = confidence;
          duration = input.length * seconds;
          onSpeech?.();
          return;
        }
        duration += seconds;
        if (loud > sensitivity) {
          speech += seconds;
          silent = 0;
        } else silent += seconds;
        if (
          ((followSeconds || speech > 0.14) && silent > 0.95) ||
          duration >= 28 ||
          (speech === 0 && duration > 9)
        )
          resolve(true);
      };
      onStart();
    });
    if (!send || waiting) return;
    if (!speech) throw new Error('I heard only silence.');
    // Leave context before the first phoneme even if speech started on mic open.
    const words = toPcm(input, context.sampleRate);
    const pcm = new Int16Array(words.length + 3200);
    pcm.set(words, 3200);
    return { pcm, pattern: toPcm(filtered, context.sampleRate) };
  } finally {
    end = null;
    clearTimeout(timer);
    node?.disconnect();
    source?.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    tracks = null;
    level();
  }
}
// A short first clause can play while the next one is being synthesized.
function chunks(text) {
  const parts = [];
  let remaining = text.replace(/\s+/g, ' ').trim();
  while (remaining) {
    const limit = parts.length ? 185 : 96;
    const prefix = remaining.slice(0, limit);
    const sentence = prefix.match(/^.*?[.!?](?=\s|$)/)?.[0];
    const comma = prefix.match(/^.{32,}[,:](?=\s)/)?.[0];
    let length = remaining.length;
    if (!parts.length && sentence && sentence.length >= 12) length = sentence.length;
    else if (remaining.length > limit)
      length = comma?.length || sentence?.length || prefix.lastIndexOf(' ');
    if (length < 1) length = limit;
    const piece = remaining.slice(0, length);
    if (/[\p{L}\p{N}]/u.test(piece)) parts.push(piece);
    remaining = remaining.slice(length).trimStart();
  }
  return parts;
}
function startOffset(buffer) {
  const samples = buffer.getChannelData(0);
  const end = Math.min(samples.length, buffer.sampleRate * 0.45);
  let i = 0;
  while (i < end && Math.abs(samples[i]) < 0.002) i++;
  return i < end ? Math.max(0, i / buffer.sampleRate - 0.035) : 0;
}
export async function play(text, profile, request, onStart) {
  const current = version;
  await openAudio();
  if (current !== version) return;
  if (context.setSinkId && context.sinkId !== (localStorage.sinkId || '')) {
    try {
      await context.setSinkId(localStorage.sinkId || '');
    } catch {
      throw new Error('Selected output unavailable. Choose a connected speaker in Settings.');
    }
    if (current !== version) return;
  }
  const clean = text
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[^\p{L}\p{N}\s.,?!'’:\-%]/gu, ' ')
    .trim();
  const pieces = chunks(clean);
  const load = (chunk) =>
    request('speak', { text: chunk, voice: profile.voice, speed: profile.speed })
      .then((wav) => context.decodeAudioData(wav))
      .catch((e) => e);
  let next = pieces.length && load(pieces.shift());
  try {
    while (next && current === version) {
      const buffer = await next;
      if (current !== version) break;
      if (buffer instanceof Error) throw buffer;
      next = pieces.length && load(pieces.shift());
      let offset = startOffset(buffer);
      while (offset < buffer.duration && current === version) {
        while (hold && current === version) await hold.ready;
        if (current !== version) break;
        const source = context.createBufferSource();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        source.buffer = buffer;
        source.playbackRate.value = 0.965;
        source.connect(analyser).connect(context.destination);
        const data = new Float32Array(analyser.fftSize);
        const started = context.currentTime;
        let resumeFrom = buffer.duration;
        const playing = {
          stop: () => source.stop(),
          pause() {
            resumeFrom = offset + Math.max(0, context.currentTime - started) * source.playbackRate.value;
            player = null;
            source.stop();
          }
        };
        const update = () => {
          if (player !== playing) return;
          analyser.getFloatTimeDomainData(data);
          level(rms(data) * 7, true);
          requestAnimationFrame(update);
        };
        await new Promise((resolve) => {
          source.onended = resolve;
          source.start(0, offset);
          player = playing;
          update();
          startBargeWatch();
          onStart?.();
          onStart = undefined;
        });
        source.disconnect();
        analyser.disconnect();
        offset = resumeFrom;
        if (player === playing) {
          player = null;
          if (next) level(0, true);
        }
      }
    }
  } finally {
    stopBargeWatch();
    if (current === version) {
      pauseSpeech(false);
      level();
    }
  }
}

export function cue() {
  const tone = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;
  tone.frequency.setValueAtTime(620, now);
  tone.frequency.exponentialRampToValueAtTime(855, now + 0.12);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.045, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
  tone.connect(gain).connect(context.destination);
  tone.start(now);
  tone.stop(now + 0.16);
}

// A short, quiet pair of notes. Never start an audio context from a timer.
export function chime() {
  if (context?.state !== 'running') return;
  for (const [delay, hz] of [
    [0, 523.25],
    [0.15, 783.99]
  ]) {
    const tone = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + delay;
    tone.frequency.value = hz;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.055, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.52);
    tone.connect(gain).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.55);
  }
}
