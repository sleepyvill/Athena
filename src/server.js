import { localPhone } from './lan.js';
import { maxMedia } from './relay.js';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import https from 'node:https';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { data, root } from './paths.js';
import { createAssetIndex } from './assets.js';
import { createHub } from './hub.js';
import { check, InputError } from './devices.js';
import { transcribe, synthesize, closeVoice, detectWake } from './voice.js';
import { recognizeActivation } from './wake.js';
import { describe, stopVision } from './vision.js';
import { createScenes } from './scenes.js';
import { createAlways, supportsDesktopCapture } from './always.js';
import { openTarget, notifyBreak } from './desktop.js';

const types = {
  '.htm': 'text/html',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon'
};
const assets = createAssetIndex(join(root, 'public'), {
  '/': join(root, 'public', 'index.html'),
  '/sans.woff2': join(
    root,
    'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'
  ),
  '/serif.woff2': join(
    root,
    'node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2'
  )
});
const icons =
  'ellipsis calendar-days sunrise moon coffee check-check undo-2 focus bell alarm-clock calendar-plus circle-check circle arrow-right chevron-left sliders-horizontal search copy expand arrow-up-right paperclip image radio mic audio-lines keyboard arrow-up x settings history brain monitor tablet-smartphone volume-2 volume-x square plus play pause trash-2 check eye eye-off camera screen-share gamepad-2 circle-help chevron-down chevron-right cpu laptop lightbulb headphones mouse folder lock smartphone link power save refresh-cw book-open clock-3 computer sparkles timer shield-check minimize-2 maximize-2 circle-stop unplug plug pencil-line send-horizontal messages-square menu bot wifi cloud'.split(
    ' '
  );
function sprite() {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg">' +
    icons
      .map((name) => {
        const icon = readFileSync(join(root, 'node_modules/lucide-static/icons', name + '.svg'), 'utf8');
        return (
          '<symbol id="' +
          name +
          '" viewBox="0 0 24 24">' +
          icon.replace(/^[\s\S]*?<svg[^>]*>/, '').replace('</svg>', '') +
          '</symbol>'
        );
      })
      .join('') +
    '</svg>'
  );
}
const symbols = sprite();
// Cache only public assets. Keep API responses, credentials and codes out of caches.
const compressed = new Map();
function serveAsset(req, res, file, send) {
  const ext = extname(file);
  const meta = statSync(file);
  const tag = 'W/"' + meta.size + '-' + meta.mtimeMs + '"';
  res.setHeader('ETag', tag);
  res.setHeader(
    'Cache-Control',
    ['.png', '.woff2'].includes(ext) ? 'private, max-age=86400' : 'no-cache'
  );
  const compressible = meta.size > 1024 && ['.js', '.html', '.css', '.svg'].includes(ext);
  if (compressible) res.setHeader('Vary', 'Accept-Encoding');
  if (req.headers['if-none-match'] === tag) {
    res.writeHead(304);
    return res.end();
  }
  if (compressible && /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'] || '')) {
    let entry = compressed.get(file);
    if (entry?.tag !== tag) {
      entry = { tag, bytes: gzipSync(readFileSync(file), { level: 4 }) };
      compressed.set(file, entry);
    }
    res.setHeader('Content-Encoding', 'gzip');
    return send(entry.bytes, 200, types[ext]);
  }
  return send(readFileSync(file), 200, types[ext]);
}
const proof = (key, nonce) => createHmac('sha256', key).update(nonce).digest('hex');
const sameKey = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function readBody(req, max) {
  const parts = [];
  let size = 0;
  for await (const b of req) {
    size += b.length;
    check(size <= max, 'Request too large.');
    parts.push(b);
  }
  return Buffer.concat(parts);
}

export function handler(
  hub,
  { remote = false, origin, onQuit, lan, desktopCapture, analyze = describe } = {}
) {
  const scenes = createScenes(analyze);
  if (!remote)
    hub.breaks.setViews(() =>
      desktopCapture?.status().running ? desktopCapture.current() : scenes.latest('owner')
    );
  let jobs = 0,
    uploads = 0;
  const pairAttempts = new Map();
  const PAIR_WINDOW_MS = 5 * 60000;
  const PAIR_MAX_FAILURES = 10;
  const PAIR_LOCK_MS = 5 * 60000;
  return async (req, res) => {
    const address = origin || 'http://127.0.0.1:' + req.socket.localPort;
    const send = (value, status = 200, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type });
      res.end(type === 'application/json' ? JSON.stringify(value) : value);
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:"
    );
    res.setHeader(
      'Permissions-Policy',
      'microphone=(self), camera=(self), display-capture=(self), geolocation=()'
    );
    try {
      if (req.headers.host !== new URL(address).host) return send({}, 403);
      const url = new URL(req.url, address);
      const path = url.pathname;
      if (!remote && req.method === 'POST' && path === '/mcp') {
        const auth = req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
        if (!sameKey(auth, hub.mcpKey)) return send({ error: 'Unauthorized' }, 401);
        if (req.headers.origin && req.headers.origin !== address) return send({}, 403);
        if (!/^application\/json\b/i.test(req.headers['content-type'] || ''))
          return send({ error: 'Content-Type must be application/json' }, 415);
        let msg;
        try {
          msg = JSON.parse((await readBody(req, 65536)).toString('utf8'));
        } catch {
          return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
        }
        const out = await hub.mcp.handle(msg);
        if (out === null) {
          res.writeHead(202);
          return res.end();
        }
        return send(out);
      }
      if (req.method === 'GET') {
        if (path === '/icons.svg') return send(symbols, 200, types['.svg']);
        if (!remote && path === '/instance' && /^[a-f0-9]{32}$/.test(url.searchParams.get('nonce'))) {
          return send({ proof: proof(hub.ownerKey, url.searchParams.get('nonce')) });
        }
        if (!assets.has(path)) return send({}, 404);
        return serveAsset(req, res, assets.get(path), send);
      }
      const originHeader = req.headers.origin || '';
      const extensionOrigin = /^(?:chrome-extension:\/\/[a-p]{32}|moz-extension:\/\/[0-9a-f-]{36})$/i.test(
        originHeader
      );
      if (
        req.method !== 'POST' ||
        !path.startsWith('/api/') ||
        (req.headers.origin !== address && !extensionOrigin) ||
        req.headers['x-athena'] !== '1'
      )
        return send({}, 403);
      const op = path.slice(5);
      const id = hub.authenticate(
        req.headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1],
        remote
      );
      if (!id && !(remote && op === 'pair')) return send({ locked: true, phone: remote }, 401);
      if (op === 'upload') {
        check(
          id && uploads < 2 && Number(req.headers['content-length'] || 0) <= maxMedia,
          'Send one file at a time, up to 32 MB.'
        );
        uploads++;
        try {
          const payload = await readBody(req, maxMedia);
          return send(
            hub.relay.upload(
              id,
              url.searchParams.get('to'),
              payload,
              req.headers['content-type'],
              url.searchParams.get('name'),
              url.searchParams.get('shot')
            )
          );
        } finally {
          uploads--;
        }
      }
      const limit =
        op === 'listen'
          ? 960000
          : op === 'wake'
            ? 112000
            : op === 'vision'
              ? 420000
              : op === 'capture'
                ? 120000
                : op === 'speaker'
                  ? 480000
                  : 16384;
      const raw = await readBody(req, limit);
      const body = ['listen', 'vision', 'wake', 'speaker'].includes(op) ? {} : JSON.parse(raw);
      check(body && typeof body === 'object' && !Array.isArray(body));
      if (op === 'events') {
        const abort = new AbortController();
        res.once('close', () => abort.abort());
        const events = await hub.relay.poll(id, abort.signal);
        if (!res.destroyed) send(events);
        return;
      }
      if (op === 'media') {
        const file = hub.relay.file(id, body.key);
        return send(file.data, 200, file.meta.type);
      }
      if (op === 'desktopShot') {
        check(
          id === 'owner' && !remote && desktopCapture?.status().sources?.screen === 'on',
          'Start desktop sharing on your PC.'
        );
        const frame = await desktopCapture.snapshot();
        return send(hub.relay.upload(id, body.to, frame, 'image/jpeg', 'PC screenshot.jpg', body.shot));
      }
      if (op === 'firewall') {
        check(!remote && id === 'owner' && lan, 'Firewall settings are only available on the host PC.');
        return send(await lan.manageFirewall(body));
      }
      if (!remote && id === 'owner' && lan && op === 'lan') {
        if (body.enabled === false) {
          lan.stop();
          return send({});
        }
        check(body.enabled === true);
        await lan.enable(body.ip);
        return send({});
      }
      if (remote && op === 'pair') {
        const ip = req.socket.remoteAddress || 'remote';
        const nowMs = Date.now();
        const gate = pairAttempts.get(ip);
        if (gate && gate.blockedUntil > nowMs) {
          return send(
            {
              error:
                'Too many pairing attempts. Try again in ' +
                Math.ceil((gate.blockedUntil - nowMs) / 1000) +
                's.'
            },
            429
          );
        }
        try {
          const result = hub.pair(body.code, body.label);
          pairAttempts.delete(ip);
          return send(result);
        } catch (e) {
          const entry =
            gate && gate.resetAt > nowMs ? gate : { count: 0, resetAt: nowMs + PAIR_WINDOW_MS, blockedUntil: 0 };
          entry.count++;
          if (entry.count >= PAIR_MAX_FAILURES) {
            entry.blockedUntil = nowMs + PAIR_LOCK_MS;
            entry.count = 0;
          }
          pairAttempts.set(ip, entry);
          if (pairAttempts.size > 500) {
            for (const [key, item] of pairAttempts) {
              if (item.resetAt <= nowMs && item.blockedUntil <= nowMs) pairAttempts.delete(key);
            }
          }
          throw e;
        }
      }
      if (!remote && op === 'quit' && id === 'owner' && onQuit) {
        res.once('finish', onQuit);
        return send({ stopped: true });
      }
      if (jobs >= 8 && ['ask', 'speak', 'vision', 'listen', 'wake'].includes(op))
        return send({ error: 'Athena is busy. Try again in a moment.' }, 429);
      jobs++;
      try {
        if (op === 'speaker') {
          check(id === 'owner' && !remote, 'Voiceprints are managed on the host PC.');
          check(raw.length >= 12800 && raw.length % 2 === 0, 'Record at least a second of speech.');
          const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
          const action = url.searchParams.get('action') || 'list';
          if (action === 'enroll') return send(hub.speakers.enroll(url.searchParams.get('name') || '', pcm));
          if (action === 'identify') return send({ speaker: hub.speakers.identify(pcm) });
          return send(await hub.handle('owner', 'speakers', {}));
        }
        if (op === 'listen' || op === 'wake') {
          check(raw.length >= 4000 && raw.length % 2 === 0, 'I didn’t catch that. Try again.');
          const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
          if (op === 'wake') return send({ detected: await detectWake(pcm) });
          check(
            pcm.some((x) => Math.abs(x) > 170),
            'I heard only silence.'
          );
          const text = url.searchParams.has('activation')
            ? await recognizeActivation(pcm, transcribe)
            : await transcribe(pcm);
          const speaker =
            !url.searchParams.has('activation') && id === 'owner' && !remote
              ? hub.speakers.identify(pcm)
              : null;
          return send(speaker ? { text, speaker } : { text });
        }
        if (op === 'speak') {
          check(
            typeof body.text === 'string' && body.text.length <= 480 && /[\p{L}\p{N}]/u.test(body.text)
          );
          return send(await synthesize(body.text, body.voice, body.speed), 200, 'audio/wav');
        }
        const local = !remote && id === 'owner' ? desktopCapture : null;
        if (op === 'always') {
          check(
            local && typeof body.enabled === 'boolean',
            'Desktop sharing is only available on the host PC.'
          );
          if (body.enabled) {
            scenes.clear(id);
            hub.endObservation('camera');
            hub.endObservation('screen');
            local.start();
          } else local.stop();
          return send(local.status());
        }
        if (op === 'vision') {
          check(!local?.status().running, 'Desktop sharing is already active.');
          const source = url.searchParams.get('source');
          check(['screen', 'camera'].includes(source));
          const observe = id === 'owner' && !remote ? hub.observe(source) : null;
          const text = await scenes.sample(id, source, raw);
          if (text) {
            observe?.(text);
            if (id === 'owner' && !remote) hub.timeline(text, source);
          }
          const reaction =
            id === 'owner' && !remote && source === 'screen' && text ? hub.reactions.maybe(text) : null;
          return send({ text, reaction });
        }
        if (op === 'blind') {
          check(
            body.source === undefined || ['screen', 'camera', 'apps', 'games'].includes(body.source)
          );
          if (id === 'owner' && !remote) {
            for (const source of body.source ? [body.source] : ['camera', 'screen']) {
              if (!local?.status().running || ['apps', 'games'].includes(source))
                hub.endObservation(source);
            }
          }
          scenes.clear(id, body.source);
          return send({});
        }
        if (op === 'ask')
          body.observations = local?.status().running ? local.current() : scenes.latest(id);
        const result = await hub.handle(id, op, body);
        if (op === 'state') result.hostTime = hub.agenda.now();
        if (op === 'state' && !remote && id === 'owner') result.focus = hub.breaks.status();
        if (op === 'state' && !remote && id === 'owner' && lan && !result.same)
          result.networks = lan.networks();
        if (op === 'state' && local) result.desktopVision = local.status();
        return send(result);
      } finally {
        jobs--;
      }
    } catch (e) {
      if (e instanceof InputError) return send({ error: e.message }, 400);
      if (e instanceof SyntaxError || e instanceof TypeError)
        return send({ error: 'Invalid request or unavailable service.' }, 400);
      console.warn('Request failed:', e?.name, e?.code || '');
      send(
        {
          error: 'The local engine could not complete that request. Check the host and model settings.'
        },
        500
      );
    }
  };
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => server.once('error', reject).listen(port, host, resolve));
}
async function main() {
  if (existsSync(join(data, '.env'))) process.loadEnvFile(join(data, '.env'));
  const port = Number(process.env.ATHENA_PORT || 47831);
  const url = 'http://127.0.0.1:' + port;
  const phonePath = join(data, 'phone.json');
  const ts =
    !process.env.ATHENA_PHONE_URL && existsSync(phonePath)
      ? JSON.parse(readFileSync(phonePath, 'utf8'))
      : undefined;
  const phone = ts?.url || process.env.ATHENA_PHONE_URL;
  const bind = ts?.ip || process.env.ATHENA_BIND;
  const prefix = ts ? 'ts-' : '';
  const hub = createHub(data, phone);
  const desktopCapture = supportsDesktopCapture()
    ? createAlways({ observe: hub.observe, endObservation: hub.endObservation })
    : undefined;
  hub.configureAmbient({
    snapshot: async () => {
      const status = desktopCapture?.status();
      if (!status?.running || status.sources?.screen !== 'on') throw new Error('inactive');
      return desktopCapture.snapshot();
    },
    describe
  });
  const quit = () => {
    hub.agenda.stop();
    hub.breaks.stop();
    hub.calendar.stop();
    hub.stopAmbient?.();
    desktopCapture?.stop(true);
    closeVoice();
    stopVision();
    process.exit(0);
  };
  const lan = phone
    ? undefined
    : localPhone(data, hub, (origin) => handler(hub, { remote: true, origin }));
  const desktop = http.createServer(handler(hub, { onQuit: quit, desktopCapture, lan }));
  const launch = process.argv.includes('--open');
  try {
    await listen(desktop, port, '127.0.0.1');
  } catch (e) {
    if (!launch || e.code !== 'EADDRINUSE') throw e;
    const nonce = randomBytes(16).toString('hex');
    const r = await fetch(url + '/instance?nonce=' + nonce, {
      redirect: 'error',
      signal: AbortSignal.timeout(2500)
    });
    check((await r.json()).proof === proof(hub.ownerKey, nonce), 'Another app is using the port.');
  }
  if (desktop.listening) {
    await lan?.restore().catch(() => console.warn('Local phone access unavailable.'));
    desktopCapture?.start(true);
    hub.breaks.start((kind) => {
      notifyBreak(kind);
      hub.pushNotify({
        title: kind === 'agenda' ? 'Athena · Today' : 'Athena · Break time',
        body: kind === 'agenda' ? 'An item is due. Open Today in Athena.' : 'Time to stretch and rest your eyes.',
        tag: kind === 'agenda' ? 'agenda' : 'break'
      });
    });
    hub.agenda.start(() => {
      notifyBreak('agenda');
      hub.pushNotify({
        title: 'Athena · Today',
        body: 'An item is due. Open Today in Athena.',
        tag: 'agenda'
      });
    });
  }
  const link = url + '/#' + hub.ownerKey;
  if (desktop.listening && phone) {
    try {
      const u = new URL(phone);
      check(
        u.protocol === 'https:' && u.origin === phone && bind && !['0.0.0.0', '::'].includes(bind),
        'Set an HTTPS origin and a specific private interface.'
      );
      const tls = {
        cert: readFileSync(join(data, prefix + 'cert.pem')),
        key: readFileSync(join(data, prefix + 'key.pem')),
        minVersion: 'TLSv1.2'
      };
      await listen(
        https.createServer(tls, handler(hub, { remote: true, origin: phone })),
        Number(u.port || 443),
        bind
      );
      console.log('Phone pairing enabled on', phone);
    } catch (e) {
      hub.disablePhone();
      console.warn(
        'Phone access is unavailable. Check the private interface and certificate.',
        e.code || ''
      );
    }
  }
  if (launch) await openTarget(link);
  else console.log('Private desktop link. Keep it on this PC.\n' + link);
  if (!desktop.listening) return;
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, quit);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
