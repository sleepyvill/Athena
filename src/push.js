// language: JavaScript (Node ESM), file: src/push.js
// Web Push (RFC 8291 aes128gcm + VAPID ES256) and ntfy notification spine.
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  randomUUID,
  sign,
} from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CURVE = 'prime256v1';
const RECORD_SIZE = 4096;
const MAX_SUBSCRIPTIONS = 10;
const MAX_ENDPOINT = 1000;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;
const HKDF_NULL = Buffer.alloc(0);

function b64u(buf) {
  return Buffer.from(buf).toString('base64url');
}

function fromB64u(str) {
  return Buffer.from(String(str).replace(/=+$/, ''), 'base64url');
}

function rawPublic(point) {
  const der = point.export({ type: 'spki', format: 'der' });
  return Buffer.from(der.subarray(-65));
}

function publicKeyFromRaw(raw) {
  if (raw.length !== 65 || raw[0] !== 0x04) throw new Error('Invalid P-256 public key');
  return createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: raw.subarray(1, 33).toString('base64url'),
      y: raw.subarray(33, 65).toString('base64url'),
    },
    format: 'jwk',
  });
}

function privateKeyFromParts(publicRaw, privateRaw) {
  return createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: publicRaw.subarray(1, 33).toString('base64url'),
      y: publicRaw.subarray(33, 65).toString('base64url'),
      d: privateRaw.toString('base64url'),
    },
    format: 'jwk',
  });
}

function loadVapid(dir, clock) {
  const file = join(dir, 'vapid.json');
  mkdirSync(dir, { recursive: true });
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    const pub = fromB64u(saved.publicKey);
    const priv = fromB64u(saved.privateKey);
    if (
      typeof saved.publicKey === 'string' &&
      typeof saved.privateKey === 'string' &&
      pub.length === 65 &&
      pub[0] === 0x04 &&
      priv.length === 32
    ) {
      const privateKey = privateKeyFromParts(pub, priv);
      return { file, publicKey: saved.publicKey, publicRaw: pub, privateKey };
    }
  } catch {
    // missing or malformed — regenerate below
  }
  const pair = generateKeyPairSync('ec', { namedCurve: CURVE });
  const publicRaw = rawPublic(pair.publicKey);
  const privateRaw = Buffer.from(pair.privateKey.export({ format: 'jwk' }).d, 'base64url');
  const record = {
    publicKey: b64u(publicRaw),
    privateKey: b64u(privateRaw),
    created: new Date(clock()).toISOString(),
  };
  writeFileSync(file, JSON.stringify(record, null, 2), { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // windows has no POSIX modes
  }
  return { file, publicKey: record.publicKey, publicRaw, privateKey: pair.privateKey };
}

function hkdf(ikm, salt, info, length) {
  return Buffer.from(hkdfSync('sha256', ikm, salt, info, length));
}

function encryptPayload(payload, p256dh, auth) {
  const uaRaw = fromB64u(p256dh);
  const authSecret = fromB64u(auth);
  if (uaRaw.length !== 65 || uaRaw[0] !== 0x04) throw new Error('Invalid p256dh key');
  if (authSecret.length < 16 || authSecret.length > 32) throw new Error('Invalid auth secret');
  const uaPublic = publicKeyFromRaw(uaRaw);

  const ephemeral = generateKeyPairSync('ec', { namedCurve: CURVE });
  const asRaw = rawPublic(ephemeral.publicKey);
  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: uaPublic });

  const salt = randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaRaw, asRaw]);
  const prk = hkdf(shared, authSecret, keyInfo, 32);
  const cek = hkdf(prk, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(prk, salt, Buffer.from('Content-Encoding: nonce\0'), 12);

  const plaintext = Buffer.concat([Buffer.from(JSON.stringify(payload), 'utf8'), Buffer.from([0x02])]);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = 65;
  return Buffer.concat([header, asRaw, ciphertext]);
}

function vapidHeaders(vapid, endpoint, config, clock) {
  const nowMs = new Date(clock()).getTime();
  const header = { typ: 'JWT', alg: 'ES256' };
  const payload = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(nowMs / 1000) + 12 * 3600,
    sub: config?.subject || 'mailto:athena@localhost',
  };
  const input =
    Buffer.from(JSON.stringify(header)).toString('base64url') +
    '.' +
    Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = sign('sha256', Buffer.from(input), {
    key: vapid.privateKey,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  return `vapid t=${input}.${sig}, k=${vapid.publicKey}`;
}

function validateKeys(p256dh, auth) {
  if (typeof p256dh !== 'string' || !BASE64URL.test(p256dh) || p256dh.length < 80 || p256dh.length > 120)
    throw new Error('Invalid p256dh key');
  if (typeof auth !== 'string' || !BASE64URL.test(auth) || auth.length < 16 || auth.length > 32)
    throw new Error('Invalid auth secret');
}

export function createPush(options = {}) {
  const {
    db,
    save = () => {},
    dir = process.cwd(),
    fetchImpl = (...args) => fetch(...args),
    clock = () => new Date(),
    ntfy,
  } = options;
  if (!db || typeof db !== 'object') throw new Error('createPush requires a db object');
  if (!Array.isArray(db.pushSubscriptions)) db.pushSubscriptions = [];
  const vapid = loadVapid(dir, clock);

  const subs = () => db.pushSubscriptions;

  function vapidPublicKey() {
    return vapid.publicKey;
  }

  function subscribe({ endpoint, p256dh, auth, label } = {}) {
    if (typeof endpoint !== 'string' || !endpoint || endpoint.length > MAX_ENDPOINT)
      throw new Error('Invalid push endpoint');
    let parsed;
    try {
      parsed = new URL(endpoint);
    } catch {
      throw new Error('Invalid push endpoint');
    }
    if (parsed.protocol !== 'https:') throw new Error('Push endpoint must use https');
    validateKeys(p256dh, auth);

    const cleanLabel = String(label || '')
      .trim()
      .slice(0, 40);
    const existing = subs().find((s) => s.endpoint === endpoint);
    if (existing) {
      existing.p256dh = p256dh;
      existing.auth = auth;
      if (cleanLabel) existing.label = cleanLabel;
      save();
      return { id: existing.id, label: existing.label };
    }
    if (subs().length >= MAX_SUBSCRIPTIONS)
      throw new Error(`Push subscriptions are capped at ${MAX_SUBSCRIPTIONS}`);
    const entry = {
      id: randomUUID(),
      endpoint,
      p256dh,
      auth,
      label: cleanLabel || 'Device',
      created: new Date(clock()).toISOString(),
    };
    subs().push(entry);
    save();
    return { id: entry.id, label: entry.label };
  }

  function list() {
    return subs().map((s) => ({ id: s.id, label: s.label, created: s.created }));
  }

  function remove(id) {
    const before = subs().length;
    db.pushSubscriptions = subs().filter((s) => s.id !== id);
    const removed = db.pushSubscriptions.length !== before;
    if (removed) save();
    return removed;
  }

  function buildPayload({ title, body, tag, url }) {
    const payload = {
      title: title || 'Athena',
      body: body || '',
      url: url || '/',
    };
    if (tag) payload.tag = tag;
    return payload;
  }

  async function send({ title, body, tag, url } = {}) {
    let sent = 0;
    let pruned = 0;
    let failed = 0;
    const payload = buildPayload({ title, body, tag, url });
    const snapshot = subs().slice();
    const gone = new Set();

    for (const sub of snapshot) {
      try {
        const rawBody = encryptPayload(payload, sub.p256dh, sub.auth);
        const authorization = vapidHeaders(vapid, sub.endpoint, ntfy, clock);
        const response = await fetchImpl(sub.endpoint, {
          method: 'POST',
          headers: {
            TTL: '86400',
            Authorization: authorization,
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            Urgency: 'normal',
          },
          body: rawBody,
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        });
        const status = Number(response?.status || 0);
        const ok = status === 0 ? response?.ok === true : status >= 200 && status < 300;
        if (ok) {
          sent++;
        } else if (status === 404 || status === 410) {
          pruned++;
          gone.add(sub.id);
        } else {
          failed++;
        }
        try {
          response?.body?.cancel?.();
        } catch {
          // ignore body cleanup failures
        }
      } catch {
        failed++;
      }
    }

    if (gone.size) {
      db.pushSubscriptions = subs().filter((s) => !gone.has(s.id));
      save();
    }
    return { sent, pruned, failed };
  }

  function ntfyConfig() {
    return {
      url: ntfy?.url || process.env.NTFY_URL || 'https://ntfy.sh',
      topic: ntfy?.topic || process.env.NTFY_TOPIC || '',
      token: ntfy?.token || process.env.NTFY_TOKEN || '',
      subject: ntfy?.subject,
    };
  }

  async function notifyNtfy({ title, body, priority = 3 } = {}) {
    const cfg = ntfyConfig();
    if (!cfg.topic) return false;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
      const response = await fetchImpl(String(cfg.url).replace(/\/+$/, ''), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          topic: cfg.topic,
          title: title || 'Athena',
          message: body || '',
          priority,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const status = Number(response?.status || 0);
      return status === 0 ? response?.ok === true : status >= 200 && status < 300;
    } catch {
      return false;
    }
  }

  async function notify({ title, body, tag, url, ntfy: useNtfy = true } = {}) {
    let push = { sent: 0, pruned: 0, failed: 0 };
    let ntfySent = false;
    try {
      push = await send({ title, body, tag, url });
    } catch {
      push = { sent: 0, pruned: 0, failed: subs().length };
    }
    if (useNtfy) {
      try {
        ntfySent = await notifyNtfy({ title, body });
      } catch {
        ntfySent = false;
      }
    }
    return { ...push, ntfy: ntfySent };
  }

  async function test() {
    return notify({
      title: 'Athena test notification',
      body: 'Push notifications are working.',
      tag: 'athena-test',
      url: '/',
    });
  }

  return {
    vapidPublicKey,
    subscribe,
    list,
    remove,
    send,
    notifyNtfy,
    notify,
    test,
  };
}

export default createPush;
