// Dependency-free voiceprint / lightweight speaker identification over 16 kHz mono s16le PCM.
// Pipeline: pre-emphasis 0.97 -> 25 ms Hamming frames (10 ms hop) -> 512-point FFT ->
// power spectrum -> 26 triangular mel bands (60-7600 Hz) -> log -> DCT-II -> 13 MFCCs ->
// drop c0 -> mean + std over voiced frames -> 24-dim L2-normalized embedding.

const FRAME_SIZE = 400;
const HOP_SIZE = 160;
const FFT_SIZE = 512;
const MEL_BANDS = 26;
const MFCC_COUNT = 13;
const EMBEDDING_SIZE = (MFCC_COUNT - 1) * 2;
const MIN_SECONDS = 0.4;
const DEFAULT_THRESHOLD = 0.86;
const MAX_SPEAKERS = 8;
const MAX_NAME_LENGTH = 40;
const MAX_ABS_COSINE = 1;

const HAMMING = (() => {
  const w = new Float64Array(FRAME_SIZE);
  for (let n = 0; n < FRAME_SIZE; n++) {
    w[n] = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (FRAME_SIZE - 1));
  }
  return w;
})();

// DCT-II basis for coefficients 1..12 (c0 discarded).
const DCT = (() => {
  const rows = [];
  for (let k = 1; k < MFCC_COUNT; k++) {
    const row = new Float64Array(MEL_BANDS);
    for (let n = 0; n < MEL_BANDS; n++) {
      row[n] = Math.cos((Math.PI * k * (n + 0.5)) / MEL_BANDS);
    }
    rows.push(row);
  }
  return rows;
})();

const fftPlans = new Map();
const melPlans = new Map();

function getFftPlan(n) {
  let plan = fftPlans.get(n);
  if (plan) return plan;
  const bits = Math.log2(n);
  const rev = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r = (r << 1) | ((i >> b) & 1);
    rev[i] = r;
  }
  const cos = new Float64Array(n >> 1);
  const sin = new Float64Array(n >> 1);
  for (let i = 0; i < n >> 1; i++) {
    const angle = (2 * Math.PI * i) / n;
    cos[i] = Math.cos(angle);
    sin[i] = -Math.sin(angle);
  }
  plan = { rev, cos, sin };
  fftPlans.set(n, plan);
  return plan;
}

// In-place iterative radix-2 Cooley-Tukey FFT. O(n log n).
function fft(re, im) {
  const n = re.length;
  const { rev, cos, sin } = getFftPlan(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const idx = k * step;
        const wr = cos[idx];
        const wi = sin[idx];
        const a = start + k;
        const b = a + half;
        const br = re[b];
        const bi = im[b];
        const tr = br * wr - bi * wi;
        const ti = br * wi + bi * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

function hzToMel(hz) {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel) {
  return 700 * (10 ** (mel / 2595) - 1);
}

function getMelPlan(sampleRate) {
  const key = Math.round(sampleRate);
  let plan = melPlans.get(key);
  if (plan) return plan;
  const nyquist = sampleRate / 2;
  const fMin = 60;
  const fMax = Math.min(7600, nyquist * 0.999);
  const melMin = hzToMel(fMin);
  const melMax = hzToMel(Math.max(fMax, fMin + 1));
  const points = new Float64Array(MEL_BANDS + 2);
  for (let i = 0; i < MEL_BANDS + 2; i++) {
    const mel = melMin + ((melMax - melMin) * i) / (MEL_BANDS + 1);
    points[i] = (melToHz(mel) * FFT_SIZE) / sampleRate;
  }
  const bands = [];
  for (let m = 0; m < MEL_BANDS; m++) {
    const left = points[m];
    const center = points[m + 1];
    const right = points[m + 2];
    const start = Math.max(0, Math.floor(left));
    const end = Math.min((FFT_SIZE >> 1) + 1, Math.ceil(right));
    const weights = new Float64Array(Math.max(0, end - start));
    for (let bin = start; bin < end; bin++) {
      let w = 0;
      if (bin >= left && bin <= center) {
        w = center > left ? (bin - left) / (center - left) : 0;
      } else if (bin > center && bin <= right) {
        w = right > center ? (right - bin) / (right - center) : 0;
      }
      weights[bin - start] = w;
    }
    bands.push({ start, weights });
  }
  plan = { bands };
  melPlans.set(key, plan);
  return plan;
}

export function pcmToSamples(buffer) {
  if (!buffer) return new Float32Array(0);
  if (buffer instanceof Float32Array) return buffer;
  if (buffer instanceof Int16Array) {
    const out = new Float32Array(buffer.length);
    const scale = 1 / 32768;
    for (let i = 0; i < buffer.length; i++) out[i] = buffer[i] * scale;
    return out;
  }
  let bytes;
  if (Buffer.isBuffer(buffer)) bytes = buffer;
  else if (buffer instanceof ArrayBuffer) bytes = Buffer.from(buffer);
  else if (ArrayBuffer.isView(buffer)) {
    bytes = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  } else return new Float32Array(0);
  const length = bytes.length >> 1;
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = bytes.readInt16LE(i * 2) / 32768;
  }
  return out;
}

export function extractVoiceprint(input, sampleRate = 16000) {
  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 16000;
  const samples = input instanceof Float32Array ? input : pcmToSamples(input);
  if (!samples || samples.length < Math.ceil(sr * MIN_SECONDS)) return null;

  const frameCount = Math.floor((samples.length - FRAME_SIZE) / HOP_SIZE) + 1;
  if (frameCount < 1) return null;

  // Frame energies over the raw signal; silence bails early.
  const energies = new Float64Array(frameCount);
  let maxEnergy = 0;
  for (let f = 0; f < frameCount; f++) {
    const offset = f * HOP_SIZE;
    let sum = 0;
    for (let n = 0; n < FRAME_SIZE; n++) {
      const x = samples[offset + n];
      if (Number.isFinite(x)) sum += x * x;
    }
    const energy = sum / FRAME_SIZE;
    energies[f] = energy;
    if (energy > maxEnergy) maxEnergy = energy;
  }
  if (maxEnergy <= 1e-8) return null;
  const voicedThreshold = Math.max(maxEnergy * 0.1, 1e-9);
  let voicedCount = 0;
  for (let f = 0; f < frameCount; f++) {
    if (energies[f] >= voicedThreshold) voicedCount++;
  }
  if (voicedCount === 0) return null;

  // Pre-emphasis once over the whole signal.
  const pre = new Float64Array(samples.length);
  const first = samples[0];
  pre[0] = Number.isFinite(first) ? first : 0;
  for (let i = 1; i < samples.length; i++) {
    const x = samples[i];
    const prev = samples[i - 1];
    pre[i] = (Number.isFinite(x) ? x : 0) - 0.97 * (Number.isFinite(prev) ? prev : 0);
  }

  const { bands } = getMelPlan(sr);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const power = new Float64Array((FFT_SIZE >> 1) + 1);
  const logMel = new Float64Array(MEL_BANDS);
  const meanSum = new Float64Array(MFCC_COUNT);
  const squareSum = new Float64Array(MFCC_COUNT);

  for (let f = 0; f < frameCount; f++) {
    if (energies[f] < voicedThreshold) continue;
    const offset = f * HOP_SIZE;
    re.fill(0);
    im.fill(0);
    for (let n = 0; n < FRAME_SIZE; n++) {
      re[n] = pre[offset + n] * HAMMING[n];
    }
    fft(re, im);
    for (let bin = 0; bin < power.length; bin++) {
      power[bin] = re[bin] * re[bin] + im[bin] * im[bin];
    }
    for (let m = 0; m < MEL_BANDS; m++) {
      const band = bands[m];
      let acc = 0;
      const start = band.start;
      const weights = band.weights;
      for (let w = 0; w < weights.length; w++) {
        acc += weights[w] * power[start + w];
      }
      logMel[m] = Math.log(Math.max(acc, 1e-10));
    }
    for (let k = 0; k < DCT.length; k++) {
      const row = DCT[k];
      let c = 0;
      for (let m = 0; m < MEL_BANDS; m++) c += logMel[m] * row[m];
      meanSum[k + 1] += c;
      squareSum[k + 1] += c * c;
    }
  }

  const vector = new Float32Array(EMBEDDING_SIZE);
  for (let k = 1; k < MFCC_COUNT; k++) {
    const mean = meanSum[k] / voicedCount;
    const variance = Math.max(0, squareSum[k] / voicedCount - mean * mean);
    vector[k - 1] = mean;
    vector[MEL_BANDS - 1 + k] = Math.sqrt(variance);
  }

  let norm = 0;
  for (let i = 0; i < vector.length; i++) norm += vector[i] * vector[i];
  norm = Math.sqrt(norm);
  if (!Number.isFinite(norm) || norm < 1e-12) return null;
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  const score = dot / Math.sqrt(normA * normB);
  if (!Number.isFinite(score)) return 0;
  return Math.max(-MAX_ABS_COSINE, Math.min(MAX_ABS_COSINE, score));
}

export function identify(vector, enrolled, { threshold = DEFAULT_THRESHOLD } = {}) {
  if (!vector || !Array.isArray(enrolled) || enrolled.length === 0) return null;
  let best = null;
  for (const entry of enrolled) {
    if (!entry || !entry.vector || entry.vector.length !== vector.length) continue;
    const score = cosineSimilarity(vector, entry.vector);
    if (!best || score > best.score) {
      best = { id: entry.id, name: entry.name, score };
    }
  }
  if (!best || best.score < threshold) return null;
  return best;
}

export function averageVoiceprints(vectors) {
  if (!Array.isArray(vectors) || vectors.length === 0) return null;
  let dim = 0;
  for (const vector of vectors) {
    if (vector && vector.length > 0) {
      dim = vector.length;
      break;
    }
  }
  if (dim === 0) return null;
  const sum = new Float64Array(dim);
  let count = 0;
  for (const vector of vectors) {
    if (!vector || vector.length !== dim) continue;
    let valid = true;
    for (let i = 0; i < dim; i++) {
      const x = vector[i];
      if (!Number.isFinite(x)) {
        valid = false;
        break;
      }
      sum[i] += x;
    }
    if (valid) count++;
  }
  if (count === 0) return null;
  let norm = 0;
  for (let i = 0; i < dim; i++) {
    sum[i] /= count;
    norm += sum[i] * sum[i];
  }
  norm = Math.sqrt(norm);
  if (!Number.isFinite(norm) || norm < 1e-12) return null;
  const out = new Float32Array(dim);
  for (let i = 0; i < dim; i++) out[i] = sum[i] / norm;
  return out;
}

function round4(value) {
  return Math.round(value * 1e4) / 1e4;
}

function toStoredVector(vector) {
  const out = new Array(vector.length);
  for (let i = 0; i < vector.length; i++) out[i] = round4(vector[i]);
  return out;
}

function mergeVectors(oldVector, oldCount, newVector) {
  const sum = new Float64Array(newVector.length);
  const total = oldCount + 1;
  for (let i = 0; i < sum.length; i++) {
    const previous = Number.isFinite(oldVector[i]) ? oldVector[i] : 0;
    sum[i] = previous * oldCount + newVector[i];
  }
  let norm = 0;
  for (let i = 0; i < sum.length; i++) {
    sum[i] /= total;
    norm += sum[i] * sum[i];
  }
  norm = Math.sqrt(norm);
  const out = new Float32Array(sum.length);
  if (!Number.isFinite(norm) || norm < 1e-12) return newVector;
  for (let i = 0; i < sum.length; i++) out[i] = sum[i] / norm;
  return out;
}

export function createSpeakers({ db, save, clock = () => new Date() } = {}) {
  if (!db || typeof db !== 'object') throw new Error('db object is required');
  const data = (db.speakers ??= { list: [] });
  if (!Array.isArray(data.list)) data.list = [];
  if (!Number.isFinite(data.threshold)) data.threshold = DEFAULT_THRESHOLD;
  const persist = () => save?.();
  const matchEnrolled = identify;

  function enroll(name, pcmInput, sampleRate = 16000) {
    if (typeof name !== 'string') throw new Error('Speaker name must be 1-40 characters');
    const clean = name.trim();
    if (clean.length < 1 || clean.length > MAX_NAME_LENGTH) {
      throw new Error('Speaker name must be 1-40 characters');
    }
    const existing = data.list.find(
      (s) => typeof s?.name === 'string' && s.name.toLowerCase() === clean.toLowerCase()
    );
    if (!existing && data.list.length >= MAX_SPEAKERS) {
      throw new Error(`Speaker limit reached (${MAX_SPEAKERS})`);
    }
    const vector = extractVoiceprint(pcmInput, sampleRate);
    if (!vector) throw new Error('Could not extract a voiceprint from the audio');
    const now = clock();
    const created = now instanceof Date ? now.getTime() : Number(now) || Date.now();

    if (existing) {
      const oldCount = Math.max(1, Math.trunc(Number(existing.samples) || 1));
      const oldVector =
        Array.isArray(existing.vector) && existing.vector.length === EMBEDDING_SIZE
          ? existing.vector
          : vector;
      const merged = mergeVectors(oldVector, oldCount, vector);
      existing.vector = toStoredVector(merged);
      existing.samples = oldCount + 1;
      persist();
      return { id: existing.id, name: existing.name, samples: existing.samples };
    }

    const base = `spk_${created.toString(36)}`;
    let id = base;
    let suffix = 0;
    while (data.list.some((s) => s?.id === id)) {
      suffix++;
      id = `${base}_${suffix}`;
    }
    const entry = {
      id,
      name: clean,
      vector: toStoredVector(vector),
      samples: 1,
      created
    };
    data.list.push(entry);
    persist();
    return { id: entry.id, name: entry.name, samples: entry.samples };
  }

  function identifySpeaker(pcmInput, sampleRate = 16000) {
    if (!data.list.length) return null;
    const vector = extractVoiceprint(pcmInput, sampleRate);
    if (!vector) return null;
    return matchEnrolled(vector, data.list, { threshold: data.threshold });
  }

  function list() {
    return data.list.map(({ id, name, samples, created }) => ({ id, name, samples, created }));
  }

  function remove(id) {
    const index = data.list.findIndex((s) => s?.id === id);
    if (index === -1) return false;
    data.list.splice(index, 1);
    persist();
    return true;
  }

  function setThreshold(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0.5 || n > 0.99) {
      throw new RangeError('Threshold must be between 0.5 and 0.99');
    }
    data.threshold = n;
    persist();
    return n;
  }

  function gate(pcmInput, sampleRate = 16000) {
    if (!data.list.length) return { allowed: true, speaker: null };
    const speaker = identifySpeaker(pcmInput, sampleRate);
    return { allowed: Boolean(speaker), speaker };
  }

  return {
    enroll,
    identify: identifySpeaker,
    list,
    remove,
    setThreshold,
    gate
  };
}
