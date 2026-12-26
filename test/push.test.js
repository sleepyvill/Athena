// language: JavaScript (Node ESM), file: test/push.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDecipheriv,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  verify,
} from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { createPush } from '../src/push.js';

const ENV_KEYS = ['NTFY_URL', 'NTFY_TOPIC', 'NTFY_TOKEN'];

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-push-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function clearNtfyEnv(t) {
  const previous = {};
  for (const key of ENV_KEYS) {
    previous[key] = process.env[key];
    delete process.env[key];
  }
  t.after(() => {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
}

function makeKeys(path = 'default') {
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = Buffer.from(pair.publicKey.export({ type: 'spki', format: 'der' }).subarray(-65));
  const auth = randomBytes(16);
  return {
    pair,
    pub,
    auth,
    endpoint: `https://push.example/${path}`,
    p256dh: pub.toString('base64url'),
    authStr: auth.toString('base64url'),
  };
}

test('VAPID keys persist across instances and expose an 87-char base64url public key', (t) => {
  const dir = tempDir(t);
  const first = createPush({ db: { pushSubscriptions: [] }, save() {}, dir });
  const key = first.vapidPublicKey();
  assert.equal(typeof key, 'string');
  assert.equal(key.length, 87);
  assert.match(key, /^[A-Za-z0-9_-]{87}$/);

  const file = join(dir, 'vapid.json');
  assert.ok(existsSync(file));
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(stored.publicKey, key);
  assert.equal(typeof stored.privateKey, 'string');
  assert.ok(stored.created);
  assert.ok(Buffer.from(stored.privateKey, 'base64url').length === 32);

  const second = createPush({ db: { pushSubscriptions: [] }, save() {}, dir });
  assert.equal(second.vapidPublicKey(), key);
});

test('subscribe validates input, dedupes endpoints, caps at 10 and list hides keys', (t) => {
  const dir = tempDir(t);
  const db = { pushSubscriptions: [] };
  let saves = 0;
  const push = createPush({ db, save: () => saves++, dir });
  const k = makeKeys('alpha');

  assert.throws(() => push.subscribe({ endpoint: 'http://push.example/a', p256dh: k.p256dh, auth: k.authStr }), /https/);
  assert.throws(() => push.subscribe({ endpoint: 'ftp://push.example/a', p256dh: k.p256dh, auth: k.authStr }), /https/);
  assert.throws(() => push.subscribe({ endpoint: 'not a url', p256dh: k.p256dh, auth: k.authStr }), /endpoint/i);
  assert.throws(() => push.subscribe({ endpoint: 'https://push.example/' + 'a'.repeat(1000), p256dh: k.p256dh, auth: k.authStr }), /endpoint/i);
  assert.throws(() => push.subscribe({ endpoint: k.endpoint, p256dh: 'short', auth: k.authStr }), /p256dh/);
  assert.throws(() => push.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: 'tiny' }), /auth/);
  assert.throws(() => push.subscribe({ endpoint: k.endpoint, p256dh: '!'.repeat(87), auth: k.authStr }), /p256dh/);
  assert.equal(db.pushSubscriptions.length, 0);

  const added = push.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: k.authStr, label: 'L'.repeat(80) });
  assert.match(added.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(added.label.length, 40);

  const dup = push.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: k.authStr });
  assert.equal(dup.id, added.id);
  assert.equal(db.pushSubscriptions.length, 1);

  const listed = push.list();
  assert.equal(listed.length, 1);
  assert.deepEqual(Object.keys(listed[0]).sort(), ['created', 'id', 'label']);
  assert.ok(!JSON.stringify(listed).includes(k.p256dh));
  assert.ok(!JSON.stringify(listed).includes(k.authStr));
  assert.ok(!JSON.stringify(listed).includes('endpoint'));

  assert.equal(push.remove(added.id), true);
  assert.equal(push.remove(added.id), false);
  assert.equal(db.pushSubscriptions.length, 0);

  for (let i = 0; i < 10; i++) {
    const keys = makeKeys(`device-${i}`);
    push.subscribe({ endpoint: keys.endpoint, p256dh: keys.p256dh, auth: keys.authStr, label: `device ${i}` });
  }
  assert.equal(db.pushSubscriptions.length, 10);
  assert.ok(saves > 0);
  const overflow = makeKeys('overflow');
  assert.throws(() => push.subscribe({ endpoint: overflow.endpoint, p256dh: overflow.p256dh, auth: overflow.authStr }), /10/);

  // Updating an existing endpoint at the cap is still allowed.
  const update = push.subscribe({ endpoint: db.pushSubscriptions[0].endpoint, p256dh: overflow.p256dh, auth: overflow.authStr, label: 'updated' });
  assert.equal(update.label, 'updated');
  assert.equal(db.pushSubscriptions.length, 10);
});

test('send encrypts per RFC 8291 and signs a valid VAPID ES256 JWT', async (t) => {
  const dir = tempDir(t);
  clearNtfyEnv(t);
  const db = { pushSubscriptions: [] };
  const calls = [];
  const fixedNow = new Date('2026-12-27T12:00:00.000Z');
  const push = createPush({
    db,
    save() {},
    dir,
    clock: () => fixedNow,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { status: 201, ok: true };
    },
  });
  const k = makeKeys('encrypt');
  push.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: k.authStr, label: 'phone' });

  const result = await push.send({ title: 'Hello', body: 'World', tag: 't1', url: '/inbox' });
  assert.deepEqual(result, { sent: 1, pruned: 0, failed: 0 });
  assert.equal(calls.length, 1);

  const { url, options } = calls[0];
  assert.equal(url, k.endpoint);
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.TTL, '86400');
  assert.equal(options.headers.Urgency, 'normal');
  assert.equal(options.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(options.headers['Content-Type'], 'application/octet-stream');
  assert.ok(options.signal instanceof AbortSignal);

  // VAPID Authorization header and JWT.
  const authHeader = options.headers.Authorization;
  assert.match(authHeader, /^vapid t=[^,]+, k=[A-Za-z0-9_-]{87}$/);
  const jwt = authHeader.match(/^vapid t=([^,]+), k=(.+)$/)[1];
  assert.equal(authHeader.match(/^vapid t=([^,]+), k=(.+)$/)[2], push.vapidPublicKey());
  const parts = jwt.split('.');
  assert.equal(parts.length, 3);
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.deepEqual(header, { typ: 'JWT', alg: 'ES256' });
  assert.equal(claims.aud, 'https://push.example');
  assert.ok(claims.exp > Math.floor(fixedNow.getTime() / 1000));
  assert.equal(claims.exp, Math.floor(fixedNow.getTime() / 1000) + 12 * 3600);
  assert.equal(claims.sub, 'mailto:athena@localhost');

  const vapidRaw = Buffer.from(push.vapidPublicKey(), 'base64url');
  assert.equal(vapidRaw.length, 65);
  assert.equal(vapidRaw[0], 0x04);
  const vapidPub = createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: vapidRaw.subarray(1, 33).toString('base64url'),
      y: vapidRaw.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  });
  const signatureOk = verify(
    'sha256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    { key: vapidPub, dsaEncoding: 'ieee-p1363' },
    Buffer.from(parts[2], 'base64url'),
  );
  assert.equal(signatureOk, true);

  // aes128gcm body framing.
  const body = options.body;
  assert.ok(Buffer.isBuffer(body));
  const salt = body.subarray(0, 16);
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(body[20], 65);
  const asPub = body.subarray(21, 86);
  assert.equal(asPub[0], 0x04);
  const ciphertext = body.subarray(86);
  const payloadJson = JSON.stringify({ title: 'Hello', body: 'World', url: '/inbox', tag: 't1' });
  assert.ok(ciphertext.length > Buffer.byteLength(payloadJson));
  assert.ok(ciphertext.length >= Buffer.byteLength(payloadJson) + 17);
  assert.equal(body.length, 86 + ciphertext.length);

  // Decrypt as the subscriber to prove the RFC 8291 key schedule.
  const asPublicKey = createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: asPub.subarray(1, 33).toString('base64url'),
      y: asPub.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  });
  const shared = diffieHellman({ privateKey: k.pair.privateKey, publicKey: asPublicKey });
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), k.pub, asPub]);
  const prk = Buffer.from(hkdfSync('sha256', shared, k.auth, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', prk, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const tag = ciphertext.subarray(ciphertext.length - 16);
  const enc = ciphertext.subarray(0, ciphertext.length - 16);
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(enc), decipher.final()]);
  assert.equal(plain[plain.length - 1], 0x02);
  assert.deepEqual(JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8')), {
    title: 'Hello',
    body: 'World',
    url: '/inbox',
    tag: 't1',
  });

  // Custom subject from ntfy config flows into sub.
  const customSubPush = createPush({
    db: { pushSubscriptions: [] },
    save() {},
    dir,
    clock: () => fixedNow,
    ntfy: { url: 'https://ntfy.example', topic: 'athena', subject: 'mailto:ops@example.test' },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { status: 201, ok: true };
    },
  });
  customSubPush.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: k.authStr, label: 'phone' });
  await customSubPush.send({ title: 'a', body: 'b' });
  const jwt2 = calls[1].options.headers.Authorization.match(/^vapid t=([^,]+), k=/)[1];
  const claims2 = JSON.parse(Buffer.from(jwt2.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(claims2.sub, 'mailto:ops@example.test');
});

test('send counts 201, prunes 410/404 subscriptions and counts 500 as failed', async (t) => {
  const dir = tempDir(t);
  clearNtfyEnv(t);
  const db = { pushSubscriptions: [] };
  const statuses = new Map();
  let saves = 0;
  const push = createPush({
    db,
    save: () => saves++,
    dir,
    fetchImpl: async (url) => ({ status: statuses.get(url), ok: statuses.get(url) >= 200 && statuses.get(url) < 300 }),
  });

  const a = makeKeys('a');
  const b = makeKeys('b');
  const c = makeKeys('c');
  const d = makeKeys('d');
  for (const k of [a, b, c, d]) push.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: k.authStr });
  statuses.set(a.endpoint, 201);
  statuses.set(b.endpoint, 410);
  statuses.set(c.endpoint, 500);
  statuses.set(d.endpoint, 404);

  const result = await push.send({ title: 'Statuses', body: 'check', tag: 'st', url: '/' });
  assert.deepEqual(result, { sent: 1, pruned: 2, failed: 1 });
  const remaining = db.pushSubscriptions.map((s) => s.endpoint).sort();
  assert.deepEqual(remaining, [a.endpoint, c.endpoint].sort());
  assert.equal(push.list().length, 2);
  assert.ok(saves >= 1);

  // 204 and 202 also count as sent.
  statuses.set(a.endpoint, 204);
  statuses.set(c.endpoint, 202);
  assert.deepEqual(await push.send({ title: 'Again', body: 'ok' }), { sent: 2, pruned: 0, failed: 0 });
});

test('send never throws when fetchImpl rejects', async (t) => {
  const dir = tempDir(t);
  clearNtfyEnv(t);
  const db = { pushSubscriptions: [] };
  const push = createPush({
    db,
    save() {},
    dir,
    fetchImpl: async () => {
      throw new Error('network down');
    },
  });
  const k = makeKeys('offline');
  push.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: k.authStr });
  const result = await push.send({ title: 'Nope', body: 'Nope' });
  assert.deepEqual(result, { sent: 0, pruned: 0, failed: 1 });
  assert.equal(db.pushSubscriptions.length, 1);
});

test('send marks malformed stored subscription keys as failed without throwing', async (t) => {
  const dir = tempDir(t);
  clearNtfyEnv(t);
  const db = {
    pushSubscriptions: [
      {
        id: 'bad-1',
        endpoint: 'https://push.example/bad',
        p256dh: 'A'.repeat(80),
        auth: 'B'.repeat(22),
        label: 'bad',
        created: new Date().toISOString(),
      },
    ],
  };
  const push = createPush({ db, save() {}, dir, fetchImpl: async () => ({ status: 201, ok: true }) });
  assert.deepEqual(await push.send({ title: 'X', body: 'Y' }), { sent: 0, pruned: 0, failed: 1 });
});

test('notifyNtfy posts the expected JSON with bearer token; missing topic returns false', async (t) => {
  const dir = tempDir(t);
  clearNtfyEnv(t);
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return { status: 200, ok: true };
  };

  const configured = createPush({
    db: { pushSubscriptions: [] },
    save() {},
    dir,
    fetchImpl,
    ntfy: { url: 'https://ntfy.example', topic: 'athena-test', token: 'tok-123' },
  });
  assert.equal(await configured.notifyNtfy({ title: 'Alert', body: 'Door opened', priority: 4 }), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://ntfy.example');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok-123');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    topic: 'athena-test',
    title: 'Alert',
    message: 'Door opened',
    priority: 4,
  });

  // No token → no Authorization header.
  const untokened = createPush({
    db: { pushSubscriptions: [] },
    save() {},
    dir,
    fetchImpl,
    ntfy: { url: 'https://ntfy.example', topic: 'athena-test' },
  });
  assert.equal(await untokened.notifyNtfy({ title: 'NoTok', body: 'Body' }), true);
  assert.equal(calls[1].options.headers.Authorization, undefined);
  assert.equal(JSON.parse(calls[1].options.body).priority, 3);

  // Missing topic → false, nothing sent.
  delete process.env.NTFY_URL;
  delete process.env.NTFY_TOPIC;
  delete process.env.NTFY_TOKEN;
  const missing = createPush({ db: { pushSubscriptions: [] }, save() {}, dir, fetchImpl });
  const before = calls.length;
  assert.equal(await missing.notifyNtfy({ title: 'None', body: 'None' }), false);
  assert.equal(calls.length, before);

  // Environment configuration fallback.
  process.env.NTFY_URL = 'https://ntfy.env.example';
  process.env.NTFY_TOPIC = 'env-topic';
  process.env.NTFY_TOKEN = 'env-token';
  const fromEnv = createPush({ db: { pushSubscriptions: [] }, save() {}, dir, fetchImpl });
  assert.equal(await fromEnv.notifyNtfy({ title: 'Env', body: 'From env' }), true);
  assert.equal(calls[2].url, 'https://ntfy.env.example');
  assert.equal(calls[2].options.headers.Authorization, 'Bearer env-token');
  assert.equal(JSON.parse(calls[2].options.body).topic, 'env-topic');
  assert.equal(calls.length, 3);

  // Ntfy failure → false, never throws.
  const failing = createPush({
    db: { pushSubscriptions: [] },
    save() {},
    dir,
    fetchImpl: async () => {
      throw new Error('ntfy unreachable');
    },
    ntfy: { url: 'https://ntfy.example', topic: 'athena-test' },
  });
  assert.equal(await failing.notifyNtfy({ title: 'Down', body: 'Down' }), false);
  const failingStatus = createPush({
    db: { pushSubscriptions: [] },
    save() {},
    dir,
    fetchImpl: async () => ({ status: 503, ok: false }),
    ntfy: { url: 'https://ntfy.example', topic: 'athena-test' },
  });
  assert.equal(await failingStatus.notifyNtfy({ title: 'Down', body: 'Down' }), false);
});

test('notify combines web push and ntfy results without throwing', async (t) => {
  const dir = tempDir(t);
  clearNtfyEnv(t);
  const pushDir = join(dir, 'push');
  const ntfyDir = join(dir, 'ntfy');
  const ntfyUrl = 'https://ntfy.example';

  const okKeys = makeKeys('ok');
  const prunedKeys = makeKeys('gone');
  const seen = [];
  const db = { pushSubscriptions: [] };
  const push = createPush({
    db,
    save() {},
    dir: pushDir,
    fetchImpl: async (url, options) => {
      seen.push(url);
      if (url === okKeys.endpoint) return { status: 201, ok: true };
      if (url === prunedKeys.endpoint) return { status: 410, ok: false };
      if (url === ntfyUrl) return { status: 200, ok: true };
      return { status: 500, ok: false };
    },
    ntfy: { url: ntfyUrl, topic: 'athena' },
  });
  push.subscribe({ endpoint: okKeys.endpoint, p256dh: okKeys.p256dh, auth: okKeys.authStr });
  push.subscribe({ endpoint: prunedKeys.endpoint, p256dh: prunedKeys.p256dh, auth: prunedKeys.authStr });

  const combined = await push.notify({ title: 'Combo', body: 'Both channels', tag: 'combo', url: '/today' });
  assert.deepEqual(combined, { sent: 1, pruned: 1, failed: 0, ntfy: true });
  assert.equal(push.list().length, 1);
  assert.ok(seen.includes(ntfyUrl));

  // Everything rejects → counts failures, returns false for ntfy, never throws.
  const downDb = { pushSubscriptions: [] };
  const down = createPush({
    db: downDb,
    save() {},
    dir: ntfyDir,
    fetchImpl: async () => {
      throw new Error('offline');
    },
    ntfy: { url: ntfyUrl, topic: 'athena' },
  });
  const k = makeKeys('down');
  down.subscribe({ endpoint: k.endpoint, p256dh: k.p256dh, auth: k.authStr });
  const failed = await down.notify({ title: 'Down', body: 'Nowhere to go', url: '/' });
  assert.deepEqual(failed, { sent: 0, pruned: 0, failed: 1, ntfy: false });
  assert.equal(downDb.pushSubscriptions.length, 1);

  // useNtfy false skips ntfy.
  let ntfyHits = 0;
  const noNtfy = createPush({
    db: { pushSubscriptions: [] },
    save() {},
    dir,
    fetchImpl: async (url) => {
      if (url === ntfyUrl) ntfyHits++;
      return { status: 200, ok: true };
    },
    ntfy: { url: ntfyUrl, topic: 'athena' },
  });
  const quiet = await noNtfy.notify({ title: 'Quiet', body: 'Push only', ntfy: false });
  assert.deepEqual(quiet, { sent: 0, pruned: 0, failed: 0, ntfy: false });
  assert.equal(ntfyHits, 0);

  // test() reaches both channels.
  const testKeys = makeKeys('test');
  const testDb = { pushSubscriptions: [] };
  const testPush = createPush({
    db: testDb,
    save() {},
    dir: join(dir, 'test'),
    fetchImpl: async () => ({ status: 201, ok: true }),
    ntfy: { url: ntfyUrl, topic: 'athena' },
  });
  testPush.subscribe({ endpoint: testKeys.endpoint, p256dh: testKeys.p256dh, auth: testKeys.authStr });
  const testResult = await testPush.test();
  assert.deepEqual(testResult, { sent: 1, pruned: 0, failed: 0, ntfy: true });
});

test('service worker displays pushes, routes clicks and tolerates missing fields', async () => {
  const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  const listeners = {};
  const shown = [];
  const focused = [];
  const navigated = [];
  const opened = [];
  let matches = [{ url: 'https://athena.local/', focus: async () => focused.push(true), navigate: async (u) => navigated.push(u) }];
  const sandbox = {
    self: {
      addEventListener: (type, fn) => {
        listeners[type] = fn;
      },
      registration: {
        showNotification: async (title, options) => shown.push({ title, options }),
      },
    },
    clients: {
      matchAll: async () => matches,
      openWindow: async (u) => opened.push(u),
    },
    console,
  };
  vm.runInNewContext(source, sandbox, { filename: 'public/sw.js' });
  assert.equal(typeof listeners.push, 'function');
  assert.equal(typeof listeners.notificationclick, 'function');
  assert.equal(typeof listeners.pushsubscriptionchange, 'function');

  let waited;
  listeners.push({
    data: { json: () => ({ title: 'Hi', body: 'There', tag: 'x', url: '/inbox' }) },
    waitUntil: (p) => {
      waited = p;
    },
  });
  await waited;
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, 'Hi');
  assert.equal(shown[0].options.body, 'There');
  assert.equal(shown[0].options.icon, '/icon-192.png');
  assert.equal(shown[0].options.badge, '/icon-192.png');
  assert.equal(shown[0].options.tag, 'x');
  assert.equal(shown[0].options.data.url, '/inbox');

  // Malformed payload falls back to defaults.
  listeners.push({
    data: { json: () => { throw new Error('bad payload'); } },
    waitUntil: (p) => {
      waited = p;
    },
  });
  await waited;
  assert.equal(shown[1].title, 'Athena');
  assert.equal(shown[1].options.body, '');
  assert.equal(shown[1].options.tag, undefined);
  assert.equal(shown[1].options.data.url, '/');

  const closed = [];
  listeners.notificationclick({
    notification: { close: () => closed.push(true), data: { url: '/inbox' } },
    waitUntil: (p) => {
      waited = p;
    },
  });
  await waited;
  assert.equal(closed.length, 1);
  assert.deepEqual(navigated, ['/inbox']);
  assert.equal(focused.length, 1);

  // No open window → openWindow fallback.
  matches = [];
  listeners.notificationclick({
    notification: { close: () => closed.push(true), data: {} },
    waitUntil: (p) => {
      waited = p;
    },
  });
  await waited;
  assert.deepEqual(opened, ['/']);
  assert.equal(closed.length, 2);

  listeners.pushsubscriptionchange({
    waitUntil: (p) => {
      waited = p;
    },
  });
  await waited;
});
