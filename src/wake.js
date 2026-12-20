import { hasWake, wakeFiles } from './paths.js';

let spotter;
export async function hasKeyword(pcm) {
  if (!hasWake()) throw new Error('Missing wake model.');
  if (!spotter) {
    const { default: sherpa } = await import('sherpa-onnx-node');
    const { tokens, keywordsFile, ...transducer } = wakeFiles;
    spotter = new sherpa.KeywordSpotter({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: { transducer, provider: 'cpu', numThreads: 1, tokens },
      keywordsFile,
      keywordsScore: 1.8,
      keywordsThreshold: 0.13,
      numTrailingBlanks: 1,
      maxActivePaths: 6
    });
  }
  // Align the onset inside the model's 320 ms windows. Short names can otherwise
  // disappear across a window boundary when browsers deliver different frame sizes.
  const onset = pcm.findIndex((v) => Math.abs(v) > 400);
  if (onset < 0) return false;
  const shift = 3320 - Math.min(onset, 4800);
  const offsets = pcm.length < 32000 ? [0, 2560, 960, 1600] : [0, 2560, 3200, 4480];
  if (pcm.length < 26000) offsets.push(2880, 3840);
  for (const offset of offsets) {
    const padding = shift + offset;
    const samples = new Float32Array(pcm.length + padding + 8000);
    for (let i = Math.max(0, -padding); i < pcm.length; i++) samples[i + padding] = pcm[i] / 32768;
    const stream = spotter.createStream();
    stream.acceptWaveform({ samples, sampleRate: 16000 });
    stream.inputFinished();
    while (spotter.isReady(stream)) {
      spotter.decode(stream);
      if (spotter.getResult(stream).keyword) return true;
    }
  }
  return false;
}

// Recover only a standalone clock question. Never guess at device commands,
// quoted words, or a wake name.
export function clarifySpeech(text) {
  return text.replace(
    /^((?:(?:hey[ ,]+)?athena[ ,]+)?)(?:but|the) time is it([?.!]*)$/i,
    (_, prefix) => prefix + 'What time is it?'
  );
}

// A second, independent check prevents a passing mention or a near-match
// from submitting ambient speech as a request.
export function wakeCommand(text) {
  if (/\b(\w+)(?:[\s,.!?]+\1\b){3}/i.test(text)) return null;
  const match = text
    .trim()
    .match(/^(?:(?:hey|hi|hello|ok(?:ay)?|yo)[\s,!.?-]+)?athena\b[\s,!.?:—-]*(.*)$/is);
  if (match) return match[1].trim();
  // The recognizer can misspell a single isolated name. Only offer a listening cue.
  if (/^(?:(?:hey|hello|hi)[\s,!.?-]+)?(?:isina|asina|athene|athina)[.?!,]*$/i.test(text.trim()))
    return '';
  return null;
}

// The browser waits for a pause to establish the end of an utterance. Remove
// excess quiet before decoding to limit repetitions on short clips.
export async function recognizeActivation(pcm, transcribe) {
  const first = pcm.findIndex((x) => Math.abs(x) > 350);
  if (first < 0) return null;
  const last = pcm.findLastIndex((x) => Math.abs(x) > 250);
  const from = Math.max(0, first - 1280);
  const audio = new Int16Array(last - first + 1 + 6080);
  audio.set(pcm.subarray(from, last + 1000), 2560 - (first - from));
  const text = wakeCommand(await transcribe(audio));
  if (text !== null || pcm.length > 80000) return text;
  return wakeCommand(await transcribe(pcm));
}
