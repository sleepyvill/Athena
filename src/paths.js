import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { existsSync, statSync } from 'node:fs';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const data = join(root, '.local');
export const models = join(root, 'models');
export const parakeetName = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8';
const parakeet = join(models, parakeetName);
export const parakeetFiles = {
  encoder: join(parakeet, 'encoder.int8.onnx'),
  decoder: join(parakeet, 'decoder.int8.onnx'),
  joiner: join(parakeet, 'joiner.int8.onnx'),
  tokens: join(parakeet, 'tokens.txt')
};
// The encoder is extracted last. Do not load a partially installed network.
export const hasParakeet = () =>
  statSync(parakeetFiles.encoder, { throwIfNoEntry: false })?.size === 652282309 &&
  Object.values(parakeetFiles).every((file) => existsSync(file));
export const whisper = join(models, 'sherpa-onnx-whisper-base.en');
export const kokoro = join(models, 'kokoro-int8-multi-lang-v1_0');
export const chatFile = join(models, 'qwen3-4b.gguf');

export function available() {
  const present = (dir, ...files) => files.every((f) => existsSync(join(dir, f)));
  return {
    chat: existsSync(chatFile),
    hearing:
      hasParakeet() ||
      present(whisper, 'base.en-encoder.int8.onnx', 'base.en-decoder.int8.onnx', 'base.en-tokens.txt'),
    speech: present(kokoro, 'model.int8.onnx', 'voices.bin', 'tokens.txt', 'lexicon-us-en.txt')
  };
}

export const visionName = 'SmolVLM-500M-Instruct-Q8_0.gguf';
export const visionFile = join(models, visionName);
export const projector = join(models, 'mmproj-' + visionName);
export const serverBin = join(
  models,
  'llama-b8400',
  'llama-server' + (process.platform === 'win32' ? '.exe' : '')
);
export const hasVision = () => [visionFile, projector, serverBin].every((p) => existsSync(p));

export const wakeName = 'sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20';
const wakeDir = join(models, wakeName);
export const wakeFiles = {
  encoder: join(wakeDir, 'encoder-epoch-13-avg-2-chunk-16-left-64.int8.onnx'),
  decoder: join(wakeDir, 'decoder-epoch-13-avg-2-chunk-16-left-64.onnx'),
  joiner: join(wakeDir, 'joiner-epoch-13-avg-2-chunk-16-left-64.int8.onnx'),
  tokens: join(wakeDir, 'tokens.txt'),
  keywordsFile: join(root, 'src', 'athena-keywords.txt')
};
export const hasWake = () => Object.values(wakeFiles).every((file) => existsSync(file));
