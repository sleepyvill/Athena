import { readFileSync } from 'node:fs';
import { pronounce } from './pronounce.js';
import { hasKeyword, clarifySpeech } from './wake.js';
import { join } from 'node:path';
import { kokoro, whisper, available, hasParakeet, parakeetFiles } from './paths.js';

// Keep one engine per direction. Do not run two decodes on the same native handle.
let synthesizer, recognizer, dictionary;
function serialize(operation) {
  let tail = Promise.resolve();
  return (...args) => {
    const next = tail.then(() => operation(...args));
    tail = next.catch(() => {});
    return next;
  };
}

export const transcribe = serialize(async (pcm, sampleRate = 16000) => {
  if (!available().hearing)
    throw new Error('Speech recognition is missing. Run npm run setup on the host.');
  const { default: sherpa } = await import('sherpa-onnx-node');
  const { tokens, ...transducer } = parakeetFiles;
  recognizer ??= await sherpa.OfflineRecognizer.createAsync(
    hasParakeet()
      ? {
          featConfig: { sampleRate: 16000, featureDim: 128 },
          modelConfig: { transducer, tokens, numThreads: 4, provider: 'cpu' }
        }
      : {
          featConfig: { sampleRate: 16000, featureDim: 80 },
          modelConfig: {
            whisper: {
              encoder: join(whisper, 'base.en-encoder.int8.onnx'),
              decoder: join(whisper, 'base.en-decoder.int8.onnx'),
              language: 'en',
              task: 'transcribe'
            },
            tokens: join(whisper, 'base.en-tokens.txt'),
            numThreads: 4,
            provider: 'cpu'
          }
        }
  );
  const stream = recognizer.createStream();
  const samples = Float32Array.from(pcm, (x) => x / 32768);
  stream.acceptWaveform({ samples, sampleRate });
  const result = await recognizer.decodeAsync(stream);
  return clarifySpeech(
    result.text
      .replace(/\s*\/\/+\s*$/, '')
      .trim()
      .replace(/^\[.*\]$/, '')
  );
});

export const synthesize = serialize(async (text, voice = 3, speed = 1) => {
  if (!available().speech) throw new Error('Kokoro is missing. Run npm run setup on the host.');
  const { default: sherpa } = await import('sherpa-onnx-node');
  synthesizer ??= await sherpa.OfflineTts.createAsync({
    model: {
      kokoro: {
        model: join(kokoro, 'model.int8.onnx'),
        tokens: join(kokoro, 'tokens.txt'),
        voices: join(kokoro, 'voices.bin'),
        lexicon: join(kokoro, 'lexicon-us-en.txt')
      },
      numThreads: 4,
      provider: 'cpu'
    },
    maxNumSentences: 1,
    silenceScale: 0.65
  });
  dictionary ??= new Set(
    readFileSync(join(kokoro, 'lexicon-us-en.txt'), 'utf8')
      .split('\n')
      .map((row) => row.split(' ', 1)[0])
  );
  text = text.replaceAll('’', "'");
  const words = text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || [];
  const native =
    voice !== 20 && /^[a-zA-Z\s.,?!'-]+$/.test(text) && words.every((w) => dictionary.has(w));
  const generationConfig = new sherpa.GenerationConfig({
    sid: [1, 2, 3, 20].includes(voice) ? voice : 3,
    speed: Number.isFinite(speed) ? Math.max(0.8, Math.min(1.25, speed)) : 1,
    silenceScale: 0.7,
    ...(native ? {} : { phonemeCodepoints: await pronounce(text, voice === 20) })
  });
  const result = await synthesizer.generateAsync({ text, generationConfig });
  if (!result.samples?.length) throw new Error('No speech generated.');
  return toWav(result.samples, result.sampleRate);
});

function toWav(samples, rate) {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + 2 * i);
  }
  return wav;
}

process.on('message', async ({ id, operation, args }) => {
  try {
    const value = await (
      operation === 'wake' ? hasKeyword : operation === 'listen' ? transcribe : synthesize
    )(...args);
    process.send({ id, value });
  } catch (err) {
    process.send({ id, error: err.message });
  }
});
process.on('disconnect', () => process.exit(0));
