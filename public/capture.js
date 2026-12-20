// Local spectral noise suppression after the browser's echo/noise processing.
// A sine window with 50% overlap reconstructs the stream without frame edges.
const size = 1024,
  hop = size / 2;
const windowFn = Float32Array.from({ length: size }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / size));
const cosine = Float32Array.from({ length: hop }, (_, i) => Math.cos((2 * Math.PI * i) / size));
const sine = Float32Array.from({ length: hop }, (_, i) => Math.sin((2 * Math.PI * i) / size));
const reversed = new Uint16Array(size);
for (let i = 1; i < size; i++) reversed[i] = (reversed[i >> 1] >> 1) | ((i & 1) * hop);

function transform(real, imag, inverse) {
  for (let i = 0; i < size; i++) {
    const j = reversed[i];
    if (j <= i) continue;
    const x = real[i],
      y = imag[i];
    real[i] = real[j];
    imag[i] = imag[j];
    real[j] = x;
    imag[j] = y;
  }
  for (let half = 1; half < size; half *= 2) {
    const step = hop / half;
    for (let base = 0; base < size; base += 2 * half) {
      for (let j = 0; j < half; j++) {
        const a = base + j,
          b = a + half;
        const c = cosine[j * step],
          s = (inverse ? 1 : -1) * sine[j * step];
        const x = c * real[b] - s * imag[b],
          y = c * imag[b] + s * real[b];
        real[b] = real[a] - x;
        imag[b] = imag[a] - y;
        real[a] += x;
        imag[a] += y;
      }
    }
  }
}

class Recorder extends AudioWorkletProcessor {
  input = new Float32Array(size);
  real = new Float32Array(size);
  imag = new Float32Array(size);
  overlap = new Float32Array(hop);
  power = new Float32Array(hop + 1);
  noise = new Float32Array(hop + 1);
  gain = new Float32Array(hop + 1);
  samples = new Float32Array(1024);
  offset = 0;
  cursor = hop;
  count = 0;
  constructor(options) {
    super();
    // The calibration screen explicitly asks for a room sample. In normal
    // use, take the quietest spectrum at startup so early speech is preserved.
    if (options.processorOptions?.command) this.command = new Float32Array(size);
    this.calibration = !!options.processorOptions?.calibration;
    this.warmup = Math.ceil((sampleRate * (this.calibration ? 0.64 : 0.22)) / hop);
    this.noise.fill(Infinity);
  }
  filter() {
    const { input, real, imag, overlap, power, noise, gain } = this;
    for (let i = 0; i < size; i++) real[i] = input[i] * windowFn[i];
    imag.fill(0);
    transform(real, imag, false);
    // Browsers can deliver silent buffers while the microphone starts. A zero
    // minimum would make steady fan noise look like speech for several seconds.
    if (this.count || input.some((x) => Math.abs(x) > 1e-7)) this.count++;
    for (let i = 0; i <= hop; i++) {
      const energy = real[i] * real[i] + imag[i] * imag[i];
      const smooth = (power[i] = 0.68 * power[i] + 0.32 * energy);
      if (this.count > 0 && this.count <= this.warmup) {
        if (this.calibration)
          noise[i] = this.count === 1 ? energy : noise[i] + (energy - noise[i]) / this.count;
        else if (this.count >= 3) noise[i] = Math.min(noise[i], smooth);
      } else if (this.count) {
        // Follow falling noise promptly, rising noise slowly. Limit the
        // influence of strong speech peaks on the background estimate.
        const floor = Math.max(noise[i], 0.000003);
        noise[i] = floor + (Math.min(smooth, 4 * floor) - floor) * (smooth < floor ? 0.025 : 0.009);
      }
      const hz = (i * sampleRate) / size;
      const ratio = smooth / Math.max(noise[i], 0.000003);
      const target = hz < 85 || hz > 7700 ? 0 : Math.max(0.035, 1 - 2.5 / Math.max(0.01, ratio));
      gain[i] += (target - gain[i]) * (target > gain[i] ? 0.85 : 0.5);
      const g = gain[i];
      real[i] *= g;
      imag[i] *= g;
      if (i > 0 && i < hop) {
        real[size - i] *= g;
        imag[size - i] *= g;
      }
    }
    transform(real, imag, true);
    for (let i = 0; i < hop; i++) {
      const clean = overlap[i] + (real[i] * windowFn[i]) / size;
      // Keep a gentler mix for dictation. The browser already suppresses noise.
      // During startup even the first syllable can become part of the noise estimate.
      if (this.command) {
        const keep = this.count <= this.warmup ? 0.8 : 0.32;
        this.command[this.offset] = clean + keep * (input[i] - clean);
      }
      this.samples[this.offset++] = clean;
      overlap[i] = (real[i + hop] * windowFn[i + hop]) / size;
    }
    if (this.offset === this.samples.length) {
      this.port.postMessage(
        this.command ? { filtered: this.samples, speech: this.command } : this.samples
      );
      this.offset = 0;
    }
    input.copyWithin(0, hop);
    this.cursor = hop;
  }
  process(inputs) {
    const mono = inputs[0][0];
    if (!mono) return true;
    for (let i = 0; i < mono.length; i++) {
      this.input[this.cursor++] = mono[i];
      if (this.cursor === size) this.filter();
    }
    return true;
  }
}
registerProcessor('recorder', Recorder);
