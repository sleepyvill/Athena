import {
  mkdirSync,
  existsSync,
  renameSync,
  rmSync,
  createReadStream,
  readdirSync,
  cpSync
} from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  available,
  hasParakeet,
  parakeetName,
  models,
  chatFile,
  visionName,
  serverBin,
  hasVision,
  wakeName,
  hasWake
} from '../src/paths.js';

mkdirSync(models, { recursive: true });
const binaries = {
  'linux-x64': ['ubuntu-x64.tar.gz', 'e480a543bcbefb4ba8ad2e9fc732061a8b1ab4378e340b533d82f91f4209dd21'],
  'darwin-arm64': [
    'macos-arm64.tar.gz',
    'd62e6f44fffdb54c35d6ac0bf6d8123c44c590b31053c33f941f5d8d3c5c8420'
  ],
  'darwin-x64': ['macos-x64.tar.gz', '052700dad0168d301a1adc9d11e8976e29c0e3a272ab95a2726697665313781a'],
  'win32-x64': ['win-cpu-x64.zip', '52147e47694608f7641dfac9b9fdfb34468107e641e8dffaa35424c1118116cd'],
  'win32-arm64': [
    'win-cpu-arm64.zip',
    'fc244687fe30b293f111595f5bc6e9553b7474ab09062d79093f6c425d774247'
  ]
};
function run(bin, args) {
  const p = spawnSync(bin, args, { stdio: 'inherit' });
  if (p.error) throw p.error;
  if (p.status !== 0) throw new Error(bin + ' failed. Check your connection and retry npm run setup.');
}
async function verify(file, expected) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  if (digest.digest('hex') !== expected)
    throw new Error('Unexpected checksum for ' + file + '. Remove the partial file and retry.');
}
async function download(name, url, expected) {
  const dest = join(models, name);
  if (!existsSync(dest)) {
    console.log('Downloading', name);
    run('curl', [
      '-fL',
      '--retry',
      '3',
      '--connect-timeout',
      '25',
      '-C',
      '-',
      '--proto',
      '=https',
      '-o',
      dest + '.partial',
      url
    ]);
    await verify(dest + '.partial', expected);
    renameSync(dest + '.partial', dest);
  } else await verify(dest, expected);
  return dest;
}
async function speech(name, category, digest) {
  const archive = name + '.tar.bz2';
  const src = await download(
    archive,
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/' + category + '/' + archive,
    digest
  );
  run('tar', ['-xf', src, '-C', models]);
  rmSync(src);
}
if (!hasParakeet())
  await speech(
    parakeetName,
    'asr-models',
    '6fc4426b54aa549a0019b8a75b8dea59164e71790a37ac56a045ad57f915f714'
  );
if (!available().speech)
  await speech(
    'kokoro-int8-multi-lang-v1_0',
    'tts-models',
    '72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653'
  );
if (!hasWake())
  await speech(
    wakeName,
    'kws-models',
    '68447f4fbc67e70eee3a93961f36e81e98f47aef73ce7e7ca00885c6cd3616a6'
  );
const qwen = '85e4a5b7b8ef0e48af0e8658f5aaab9c2324c76c1641493f4d1e25fce54b18b9';
if (!existsSync(chatFile))
  await download(
    'qwen3-4b.gguf',
    'https://registry.ollama.ai/v2/library/qwen3/blobs/sha256:' + qwen,
    qwen
  );
if (!Object.values(available()).every(Boolean)) throw new Error('Missing local models.');
const build = binaries[process.platform + '-' + process.arch];
if (build && !process.argv.includes('--no-vision')) {
  if (!existsSync(serverBin)) {
    const file = 'llama-b8400-bin-' + build[0];
    const src = await download(
      file,
      'https://github.com/ggml-org/llama.cpp/releases/download/b8400/' + file,
      build[1]
    );
    const folder = join(models, 'llama-b8400');
    const temp = join(models, 'unpack');
    mkdirSync(temp, { recursive: true });
    run('tar', ['-xf', src, '-C', temp]);
    const dir = readdirSync(temp, { withFileTypes: true }).find(
      (p) => p.isDirectory() && p.name.includes('llama')
    );
    cpSync(dir ? join(temp, dir.name) : temp, folder, { recursive: true, verbatimSymlinks: true });
    rmSync(temp, { recursive: true, force: true });
    rmSync(src);
  }
  const base = 'https://modelscope.cn/models/ggml-org/SmolVLM-500M-Instruct-GGUF/resolve/master/';
  await download(
    visionName,
    base + visionName,
    '9d4612de6a42214499e301494a3ecc2be0abdd9de44e663bda63f1152fad1bf4'
  );
  await download(
    'mmproj-' + visionName,
    base + 'mmproj-' + visionName,
    'd1eb8b6b23979205fdf63703ed10f788131a3f812c7b1f72e0119d5d81295150'
  );
}
console.log('Installed models', { ...available(), wake: hasWake(), vision: hasVision() });
if (!hasVision()) console.log('Vision unavailable on this installation. Voice and text still work.');
