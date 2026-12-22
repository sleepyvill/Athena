import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, firefox } from 'playwright';
import { handler } from '../src/server.js';
import { createHub } from '../src/hub.js';

const tmp = mkdtempSync(join(tmpdir(), 'athena-mobile-'));
const engine = { chromium, webkit, firefox }[process.env.TEST_BROWSER || 'chromium'];
const key = join(tmp, 'key.pem'),
  cert = join(tmp, 'cert.pem');
const landing = join(tmp, 'connect.html');
const bind = async (server) => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return 'https://127.0.0.1:' + server.address().port;
};
let browser, pc, phone;
try {
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      key,
      '-out',
      cert
    ],
    { stdio: 'ignore' }
  );
  execFileSync('python3', ['mobile/landing.py', landing]);
  const tls = { key: readFileSync(key), cert: readFileSync(cert) };
  pc = createServer(tls);
  phone = createServer(tls);
  const desktop = await bind(pc),
    origin = await bind(phone);
  const hub = createHub(tmp, origin);
  pc.on('request', handler(hub, { origin: desktop }));
  const remote = handler(hub, { origin, remote: true });
  let pairs = 0,
    reads = 0;
  phone.on('request', (req, res) => {
    if (req.url === '/api/pair') pairs++;
    if (req.url === '/api/state') reads++;
    if (req.url === '/setup') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(readFileSync(landing, 'utf8').replace('__ADDRESS__', '').replace('__FAILED__', 'no'));
    } else remote(req, res);
  });
  browser = await engine.launch();
  // Temporary, isolated test certificate only. No OS trust changes or real sensors.
  const page = () =>
    browser.newPage({
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce'
    });
  const owner = await page();
  await owner.goto(desktop + '/#' + hub.ownerKey);
  await owner.waitForSelector('#status.on');
  await owner.click('[data-panel=devices]');
  await owner.click('#sync');
  await owner.click('#pairCode');
  await owner.waitForSelector('#qr[src]');
  const code = await owner.textContent('#code');
  const data = await owner.getAttribute('#qr', 'src');
  const mobile = await page();
  mobile.on('pageerror', (err) => console.error(err.message));
  await mobile.goto(origin + '/setup');
  await mobile.fill('#host', 'http://example.org');
  await mobile.click('#connect');
  assert(await mobile.isVisible('#warning'));
  await mobile.setInputFiles('#photo', {
    name: 'pair.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data.split(',')[1], 'base64')
  });
  await mobile.waitForFunction(
    () => document.querySelector('#connect').textContent === 'Pair with this PC'
  );
  assert.equal(await mobile.inputValue('#host'), origin);
  await mobile.click('#connect');
  await mobile.waitForSelector('#status.on');
  assert.equal(mobile.url(), origin + '/');
  assert.equal(pairs, 1);
  assert.equal(reads, 0, 'pairing response already contains the initial phone state');
  const stored = await mobile.evaluate(() => localStorage.athenaKey);
  assert(stored && stored !== hub.ownerKey);
  await mobile.reload();
  await mobile.waitForSelector('#status.on');
  assert.equal(pairs, 1);
  const other = await page();
  await other.goto(origin + '/#pair=' + code);
  await other.waitForSelector('#login');
  assert.equal(other.url(), origin + '/');
  assert.equal((await hub.handle('owner', 'state', {})).phones.length, 1);
  await owner.waitForSelector('[data-revoke]');
  assert.equal(await owner.locator('#qr[src]').count(), 0);
  await owner.click('#pairCode');
  await owner.waitForSelector('#qr[src]');
  const second = await owner.textContent('#code');
  const camera = await page();
  await camera.goto(origin + '/#pair=' + second);
  await camera.waitForSelector('#status.on');
  assert.equal((await hub.handle('owner', 'state', {})).phones.length, 2);
  const response = await owner.request.get(origin + '/app.js');
  assert.equal(response.headers()['content-encoding'], 'gzip');
  const cached = await owner.request.get(origin + '/app.js', {
    headers: { 'If-None-Match': response.headers().etag }
  });
  assert.equal(cached.status(), 304);
  console.log(
    'QR decode, pairing, one-time use, reconnect, system-camera URL and conditional asset requests passed.'
  );
} finally {
  await browser?.close();
  for (const server of [phone, pc]) {
    server?.closeAllConnections();
    server?.close();
  }
  rmSync(tmp, { recursive: true, force: true });
}
