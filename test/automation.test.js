import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { wakeCommand, clarifySpeech } from '../src/wake.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-break-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let now = Date.UTC(2026, 2, 11, 15);
  let reads = 0;
  const inputs = { app: 'Code.exe', views: {} };
  const hub = createHub(dir, 'https://phone.example', {
    clock: () => new Date(now),
    foreground: async () => {
      reads++;
      if (inputs.app === null) throw new Error('unsupported');
      return inputs.app;
    }
  });
  hub.breaks.setViews(() => inputs.views);
  const owner = (op, body = {}) => hub.handle('owner', op, body);
  const advance = async (count, seconds = 10) => {
    for (let i = 0; i < count; i++) {
      now += seconds * 1000;
      await hub.breaks.sample();
    }
  };
  return { hub, owner, dir, inputs, advance, reads: () => reads };
}

test('automatic PC reminders aggregate activity once, preserve opt-out and never relay app names to a phone', async (t) => {
  const { hub, owner, inputs, advance, reads, dir } = fixture(t);
  const { profile } = await owner('state');
  assert.equal(profile.breaks, true);
  await owner('profile', { ...profile, minutes: 1 });
  const phone = hub.authenticate(hub.pair((await owner('code')).code, 'phone').key, true);
  await advance(4);
  assert.match((await owner('ask', { text: 'What am I doing right now?' })).reply, /Programming/);
  assert.doesNotMatch(
    (await hub.handle(phone, 'ask', { text: 'What am I doing?' })).reply,
    /Programming/
  );
  inputs.app = 'MySecretApp.exe';
  await advance(3);
  const { due } = hub.breaks.status();
  assert.ok(due);
  await assert.rejects(hub.handle(phone, 'takeBreak', { id: due }), /host PC/);
  assert.match((await owner('takeBreak', { id: due })).reply, /1 minute/);
  assert.deepEqual(await owner('takeBreak', { id: due }), {});
  await owner('profile', { ...profile, breaks: false });
  const before = reads();
  await advance(7);
  assert.equal(reads(), before);
  assert.equal(hub.breaks.status().activity, '');
  assert.equal((await createHub(dir).handle('owner', 'state', {})).profile.breaks, false);
  assert(!readFileSync(join(dir, 'athena.json'), 'utf8').includes('MySecretApp'));
});
test('games-only mode uses screen fallback, skips sleep, expires old alerts and detects games without a custom list', async (t) => {
  const { hub, owner, inputs, advance } = fixture(t);
  const { profile } = await owner('state');
  await owner('profile', { ...profile, games: '', minutes: 1, gamesOnly: true });
  await advance(8);
  assert(!hub.breaks.status().due);
  inputs.app = null;
  inputs.views = { camera: 'A person is writing on paper.' };
  await advance(7);
  assert.equal(hub.breaks.status().activity, 'Writing');
  assert(!hub.breaks.status().due);
  inputs.views = { screen: 'Playing a video game.' };
  await advance(4);
  await advance(1, 360);
  await advance(3);
  assert(!hub.breaks.status().due);
  inputs.views = {};
  inputs.app = 'RocketLeague.exe';
  await advance(3);
  assert.match((await owner('takeBreak', { id: hub.breaks.status().due })).reply, /gaming/);
  await advance(6);
  const { due } = hub.breaks.status();
  assert.ok(due);
  await advance(1, 125);
  assert.deepEqual(await owner('takeBreak', { id: due }), {});
});
test('text-only providers only receive scene descriptions after opt-in, and changing model revokes it', async (t) => {
  const { owner, dir } = fixture(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(options.body);
    return Response.json({ choices: [{ message: { content: 'Example response.' } }] });
  });
  await owner('model', { provider: 'openai', model: 'sample', key: 'fixture' });
  const observations = { camera: 'A person is holding a green notebook beside a lamp.' };
  const ask = () => owner('ask', { text: 'Can you describe what is visible here?', observations });
  assert.equal(
    (await owner('ask', { text: 'Describe my camera in detail.', observations })).reply,
    observations.camera
  );
  assert.equal(calls.length, 0);
  await ask();
  assert(!calls.at(-1).includes('green notebook'));
  const state = await owner('state');
  await owner('shareScene', { ...state.config, enabled: true, rev: state.rev });
  await ask();
  assert(calls.at(-1).includes('green notebook'));
  assert(!readFileSync(join(dir, 'athena.json'), 'utf8').includes('green notebook'));
  await owner('model', { provider: 'openai', model: 'sample2', key: 'fixture' });
  assert.equal((await owner('state')).shareScene, false);
  await assert.rejects(owner('shareScene', { ...state.config, enabled: true, rev: state.rev }));
  await ask();
  assert(!calls.at(-1).includes('green notebook'));
});
test('wake routing requires a leading invocation and preserves the actual question', () => {
  for (const name of ['Athena.', 'Hey, Athena!', 'Okay Athena', 'Hi Athena?'])
    assert.equal(wakeCommand(name), '');
  assert.equal(wakeCommand('Hey, Athena. What time is it?'), 'What time is it?');
  assert.equal(wakeCommand('Athena, turn on my desk lamp.'), 'turn on my desk lamp.');
  for (const phrase of [
    'Who is Athena?',
    'Athenaeum',
    'I am Athena.',
    'Hey Tina',
    'Isina open an app',
    ''
  ])
    assert.equal(wakeCommand(phrase), null);
});

test('microphone filter attenuates steady noise by at least 20 dB and preserves a new tone', () => {
  for (const sampleRate of [44100, 48000])
    for (const calibration of [false, true]) {
      let Recorder;
      const frames = [],
        speech = [];
      vm.runInNewContext(readFileSync('public/capture.js', 'utf8'), {
        sampleRate,
        registerProcessor: (name, ctor) => (Recorder = ctor),
        AudioWorkletProcessor: class {
          port = {
            postMessage(data) {
              frames.push((data.filtered ?? data).slice());
              if (data.speech) speech.push(data.speech.slice());
            }
          };
        }
      });
      const w = new Recorder({ processorOptions: { calibration, command: !calibration } });
      // Simulate fan hum and hiss with a short swept tone in the speech band.
      let seed = 51;
      const signal = Float32Array.from({ length: sampleRate * 4 }, (_, i) => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        const t = i / sampleRate;
        if (t < 0.12) return 0; // Silent startup buffers from the browser.
        return (
          0.045 * Math.sin(2 * Math.PI * 180 * t) +
          0.024 * (seed / 2147483648 - 1) +
          (t > 2 && t < 2.6 ? 0.12 * Math.sin((620 + 45 * t) * 2 * Math.PI * t) : 0)
        );
      });
      for (let i = 0; i < signal.length; i += 128) w.process([[signal.subarray(i, i + 128)]]);
      const result = Float32Array.from(frames.flatMap((f) => [...f]));
      function rms(a, b, c) {
        const s = a.slice(b * sampleRate, c * sampleRate);
        return Math.sqrt(s.reduce((n, v) => n + v * v, 0) / s.length);
      }

      if (!calibration) {
        const words = Float32Array.from(speech.flatMap((f) => [...f]));
        assert.equal(words.length, result.length);
        // A sound present at startup should survive in the transcription mix.
        assert.ok(rms(words, 0.16, 0.21) > rms(signal, 0.16, 0.21) * 0.7);
        assert.ok(rms(words, 0.9, 1.7) < rms(signal, 0.9, 1.7) * 0.5);
      }
      assert.ok(rms(result, 0.9, 1.7) < rms(signal, 0.9, 1.7) * 0.1);
      assert.ok(Math.abs(rms(result, 2.1, 2.55) - 0.12 / Math.SQRT2) < 0.01);
    }
});

test('speech corrections are restricted to standalone time questions', () => {
  assert.equal(clarifySpeech('But time is it.'), 'What time is it?');
  assert.equal(clarifySpeech('Hey Athena, the time is it?'), 'Hey Athena, What time is it?');
  for (const other of [
    'I said but time is it.',
    'The time is it for us?',
    'Turn on the light',
    'He had been there.'
  ])
    assert.equal(clarifySpeech(other), other);
});
