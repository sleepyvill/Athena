import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pcmToSamples,
  extractVoiceprint,
  cosineSimilarity,
  identify,
  averageVoiceprints,
  createSpeakers
} from '../src/speaker.js';

const SR = 16000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function synth(formants, f0, seed, { seconds = 1.5, noise = 0.02, rate = SR } = {}) {
  const rand = rng(seed);
  const n = Math.floor(seconds * rate);
  const out = new Int16Array(n);
  const phases = formants.map(() => rand() * Math.PI * 2);
  const amps = formants.map((_, i) => 1 / (i + 1.4));
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.1 * t + 0.3);
    let v = 0.25 * Math.sin(2 * Math.PI * f0 * t);
    for (let k = 0; k < formants.length; k++) {
      v += 0.25 * amps[k] * Math.sin(2 * Math.PI * formants[k] * t + phases[k]);
    }
    v *= env;
    v += (rand() * 2 - 1) * noise;
    out[i] = Math.max(-32768, Math.min(32767, Math.round(v * 12000)));
  }
  return out;
}

function noise(seed, { seconds = 1.5, rate = SR } = {}) {
  const rand = rng(seed);
  const n = Math.floor(seconds * rate);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round((rand() * 2 - 1) * 8000);
  return out;
}

const VOICE_A = { formants: [500, 1500, 2500], f0: 120 };
const VOICE_B = { formants: [800, 2200, 3300], f0: 95 };
const VOICE_C = { formants: [350, 2600, 3800], f0: 180 };

const clipA = () => synth(VOICE_A.formants, VOICE_A.f0, 1);
const clipA2 = () => synth(VOICE_A.formants, VOICE_A.f0 + 2, 2);
const clipB = () => synth(VOICE_B.formants, VOICE_B.f0, 3);
const clipC = () => synth(VOICE_C.formants, VOICE_C.f0, 4);

test('pcmToSamples handles Int16Array and Buffer and normalizes to -1..1', () => {
  const ints = new Int16Array([0, 16384, -16384, 32767, -32768]);
  const fromInts = pcmToSamples(ints);
  assert.ok(fromInts instanceof Float32Array);
  assert.equal(fromInts.length, 5);
  assert.equal(fromInts[0], 0);
  assert.ok(Math.abs(fromInts[1] - 0.5) < 1e-4);
  assert.ok(Math.abs(fromInts[2] + 0.5) < 1e-4);
  assert.ok(Math.abs(fromInts[3] - 1) < 1e-3);
  assert.equal(fromInts[4], -1);

  const buf = Buffer.from(ints.buffer, ints.byteOffset, ints.byteLength);
  const fromBuf = pcmToSamples(buf);
  assert.equal(fromBuf.length, ints.length);
  for (let i = 0; i < ints.length; i++) assert.equal(fromBuf[i], fromInts[i]);

  // Byte offset into a larger Buffer is respected.
  const padded = Buffer.concat([Buffer.from([0, 0]), buf]);
  const offsetBuf = Buffer.from(padded.buffer, padded.byteOffset + 2, buf.length);
  const fromOffset = pcmToSamples(offsetBuf);
  for (let i = 0; i < ints.length; i++) assert.equal(fromOffset[i], fromInts[i]);

  assert.equal(pcmToSamples(null).length, 0);
});

test('extractVoiceprint returns a 24-dim near-unit-norm vector', () => {
  const vector = extractVoiceprint(clipA());
  assert.ok(vector instanceof Float32Array);
  assert.equal(vector.length, 24);
  let norm = 0;
  for (const v of vector) norm += v * v;
  norm = Math.sqrt(norm);
  assert.ok(Math.abs(norm - 1) < 1e-4, `norm was ${norm}`);
  const fromBuffer = extractVoiceprint(Buffer.from(clipA().buffer));
  assert.ok(cosineSimilarity(vector, fromBuffer) > 0.999);
});

test('same-source similarity beats different-source similarity', () => {
  const a1 = extractVoiceprint(clipA());
  const a2 = extractVoiceprint(clipA2());
  const b = extractVoiceprint(clipB());
  const c = extractVoiceprint(clipC());

  const same = cosineSimilarity(a1, a2);
  const ab = cosineSimilarity(a1, b);
  const ac = cosineSimilarity(a1, c);
  const bc = cosineSimilarity(b, c);

  assert.ok(same > 0.95, `same-source similarity too low: ${same}`);
  assert.ok(same > ab, `${same} <= ${ab}`);
  assert.ok(same > ac, `${same} <= ${ac}`);
  assert.ok(ab < 0.86, `different sources too close: ${ab}`);
  assert.ok(ac < 0.86, `different sources too close: ${ac}`);
  assert.ok(bc < 0.86, `different sources too close: ${bc}`);
  assert.equal(cosineSimilarity(a1, a1), 1);
  assert.equal(cosineSimilarity(a1, null), 0);
  assert.equal(cosineSimilarity(a1, [1, 2]), 0);
});

test('silence and short input return null', () => {
  assert.equal(extractVoiceprint(new Int16Array(SR * 1.5)), null);
  assert.equal(extractVoiceprint(new Float32Array(SR * 1.5)), null);
  assert.equal(extractVoiceprint(Buffer.alloc(SR * 2)), null);
  assert.equal(extractVoiceprint(new Int16Array(SR * 0.2)), null);
  assert.equal(extractVoiceprint(new Int16Array(0)), null);
  assert.equal(extractVoiceprint(null), null);
  // Just under 0.4s at 16k.
  assert.equal(extractVoiceprint(clipA().subarray(0, Math.floor(SR * 0.39))), null);
});

test('identify picks the right enrolled speaker and rejects unknown noise', () => {
  const enrolled = [
    { id: 'a', name: 'Alice', vector: extractVoiceprint(clipA()) },
    { id: 'b', name: 'Bob', vector: extractVoiceprint(clipB()) },
    { id: 'c', name: 'Cleo', vector: extractVoiceprint(clipC()) }
  ];
  const probeA = extractVoiceprint(clipA2());
  const hit = identify(probeA, enrolled);
  assert.ok(hit);
  assert.equal(hit.id, 'a');
  assert.equal(hit.name, 'Alice');
  assert.ok(hit.score > 0.86);

  const unknown = extractVoiceprint(noise(7));
  assert.equal(identify(unknown, enrolled), null);
  assert.equal(identify(unknown, enrolled, { threshold: 0.86 }), null);
  assert.equal(identify(null, enrolled), null);
  assert.equal(identify(probeA, []), null);
  // Very low threshold still returns best match for noise, proving rejection is threshold-driven.
  const loose = identify(unknown, enrolled, { threshold: 0.1 });
  assert.ok(loose && loose.score < 0.86);
});

test('averageVoiceprints returns normalized mean and tolerates empties', () => {
  const a1 = extractVoiceprint(clipA());
  const a2 = extractVoiceprint(clipA2());
  const mean = averageVoiceprints([a1, a2]);
  assert.ok(mean instanceof Float32Array);
  assert.equal(mean.length, 24);
  let norm = 0;
  for (const v of mean) norm += v * v;
  assert.ok(Math.abs(Math.sqrt(norm) - 1) < 1e-4);
  assert.ok(cosineSimilarity(mean, a1) > cosineSimilarity(a1, extractVoiceprint(clipB())));
  assert.equal(averageVoiceprints([]), null);
  assert.equal(averageVoiceprints([null, undefined]), null);
});

test('createSpeakers enrolls, identifies, lists and persists in a plain db object', () => {
  const db = {};
  let saves = 0;
  let tick = 0;
  const clock = () => new Date(Date.UTC(2026, 0, 1, 12, 0, tick++));
  const speakers = createSpeakers({ db, save: () => saves++, clock });

  assert.deepEqual(speakers.list(), []);
  assert.equal(speakers.identify(clipA()), null);
  assert.deepEqual(speakers.gate(clipA()), { allowed: true, speaker: null });
  assert.equal(saves, 0);

  const alice = speakers.enroll('  Alice  ', clipA());
  assert.equal(alice.name, 'Alice');
  assert.equal(alice.samples, 1);
  assert.ok(alice.id);
  assert.equal(saves, 1);

  const bob = speakers.enroll('Bob', clipB());
  assert.equal(bob.samples, 1);
  assert.notEqual(bob.id, alice.id);

  // Updating an existing name averages embeddings and increments samples.
  const aliceAgain = speakers.enroll('alice', clipA2());
  assert.equal(aliceAgain.id, alice.id);
  assert.equal(aliceAgain.name, 'Alice');
  assert.equal(aliceAgain.samples, 2);
  assert.equal(speakers.list().length, 2);

  assert.equal(db.speakers.list.length, 2);
  assert.equal(typeof db.speakers.threshold, 'number');
  assert.equal(db.speakers.threshold, 0.86);
  const stored = db.speakers.list.find((s) => s.id === alice.id);
  assert.ok(Array.isArray(stored.vector));
  assert.equal(stored.vector.length, 24);
  for (const v of stored.vector) {
    assert.equal(typeof v, 'number');
    assert.equal(Math.round(v * 1e4) / 1e4, v, `not rounded to 4 decimals: ${v}`);
  }
  assert.ok(typeof stored.created === 'number');
  assert.deepEqual(Object.keys(stored).sort(), ['created', 'id', 'name', 'samples', 'vector']);
  // No raw audio is persisted, only the voiceprint and metadata.
  assert.ok(!('audio' in stored) && !('pcm' in stored));

  const listed = speakers.list();
  assert.equal(listed.length, 2);
  for (const item of listed) {
    assert.deepEqual(Object.keys(item).sort(), ['created', 'id', 'name', 'samples']);
    assert.ok(!('vector' in item));
  }

  const hit = speakers.identify(clipA2());
  assert.equal(hit.id, alice.id);
  assert.equal(hit.name, 'Alice');
  assert.ok(hit.score >= db.speakers.threshold);
  assert.equal(speakers.identify(clipB()).name, 'Bob');
  assert.equal(speakers.identify(noise(11)), null);
  assert.equal(speakers.identify(new Int16Array(SR * 1.5)), null);

  // Gate requires a match once anyone is enrolled.
  const gateHit = speakers.gate(clipB());
  assert.equal(gateHit.allowed, true);
  assert.equal(gateHit.speaker.name, 'Bob');
  const gateMiss = speakers.gate(noise(12));
  assert.equal(gateMiss.allowed, false);
  assert.equal(gateMiss.speaker, null);

  // A fresh instance over the same plain db sees the persisted state.
  const reloaded = createSpeakers({ db, save: () => {}, clock });
  assert.equal(reloaded.list().length, 2);
  assert.equal(reloaded.identify(clipA2()).name, 'Alice');

  // Threshold updates persist and are validated.
  assert.equal(speakers.setThreshold(0.9), 0.9);
  assert.equal(db.speakers.threshold, 0.9);
  assert.throws(() => speakers.setThreshold(0.49), RangeError);
  assert.throws(() => speakers.setThreshold(0.991), RangeError);
  assert.throws(() => speakers.setThreshold('high'), RangeError);
  assert.equal(db.speakers.threshold, 0.9);

  const beforeRemove = saves;
  assert.equal(speakers.remove(bob.id), true);
  assert.equal(speakers.remove('missing'), false);
  assert.equal(saves, beforeRemove + 1);
  assert.deepEqual(
    speakers.list().map((s) => s.name),
    ['Alice']
  );
  assert.equal(db.speakers.list.length, 1);
});

test('createSpeakers validates names, audio, speaker limit and open-household gate', () => {
  const db = {};
  const speakers = createSpeakers({ db, save: () => {} });
  assert.throws(() => speakers.enroll('', clipA()));
  assert.throws(() => speakers.enroll('   ', clipA()));
  assert.throws(() => speakers.enroll('x'.repeat(41), clipA()));
  assert.throws(() => speakers.enroll(42, clipA()));
  assert.throws(() => speakers.enroll('Ghost', new Int16Array(SR * 1.5)));
  assert.throws(() => speakers.enroll('Ghost', new Int16Array(100)));
  assert.equal(speakers.list().length, 0);

  // Max 8 speakers; the 9th new speaker is refused.
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  for (let i = 0; i < names.length; i++) {
    speakers.enroll(names[i], noise(100 + i));
  }
  assert.equal(speakers.list().length, 8);
  assert.throws(() => speakers.enroll('Ninth', noise(200)));
  assert.equal(speakers.list().length, 8);
  // Updating an existing name at the cap is still allowed.
  const updated = speakers.enroll('A', noise(201));
  assert.equal(updated.samples, 2);
  assert.equal(speakers.list().length, 8);

  // Removing one frees a slot.
  assert.equal(speakers.remove(speakers.list()[0].id), true);
  const ninth = speakers.enroll('Ninth', noise(202));
  assert.equal(ninth.name, 'Ninth');
  assert.equal(speakers.list().length, 8);
});
