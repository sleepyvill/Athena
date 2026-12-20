// Package mono samples in short frames without retaining them in the audio thread.
class Recorder extends AudioWorkletProcessor {
  samples = new Float32Array(1024);
  offset = 0;
  process(inputs) {
    const mono = inputs[0][0];
    if (!mono) return true;
    for (const sample of mono) {
      this.samples[this.offset++] = sample;
      if (this.offset === this.samples.length) {
        this.port.postMessage(this.samples);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('recorder', Recorder);
