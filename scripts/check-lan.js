import assert from 'node:assert/strict';
import { chromium, webkit, firefox } from 'playwright';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { handler } from '../src/server.js';
import { createHub } from '../src/hub.js';
import { localPhone, networks } from '../src/lan.js';

const temp = mkdtempSync(join(tmpdir(), 'athena-qr-'));
const hub = createHub(temp);
const network = networks()[0];
process.env.NO_PROXY = process.env.no_proxy = '127.0.0.1,localhost,' + network?.ip;
assert(network, 'This integration test requires a private IPv4 interface with port 47832 free.');
const lan = localPhone(temp, hub, (origin) => handler(hub, { remote: true, origin }));
const pc = createServer(handler(hub, { lan }));
let browser;
try {
  await new Promise((resolve) => pc.listen(0, '127.0.0.1', resolve));
  await assert.rejects(lan.enable('0.0.0.0'));
  browser = await { chromium, webkit, firefox }[process.env.TEST_BROWSER || 'chromium'].launch({
    proxy: { server: 'http://127.0.0.1:1', bypass: '127.0.0.1,' + network.ip }
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto('http://127.0.0.1:' + pc.address().port + '/#' + hub.ownerKey);
  await page.waitForSelector('#status.on');
  await page.click('[data-panel=devices]');
  await page.click('#sync');
  await page.click('#enableLan');
  await page.waitForSelector('#firewallPrompt[open], #qr[src]');
  if (await page.isVisible('#firewallPrompt')) await page.click('#skipRule');
  await page.waitForSelector('#qr[src]');
  const data = await page.getAttribute('#qr', 'src');
  const origin = 'https://' + network.ip + ':47832';
  const pin = new X509Certificate(readFileSync(join(temp, 'lan-cert.pem'))).fingerprint256
    .replaceAll(':', '')
    .toLowerCase();
  const landing = join(temp, 'connect.html');
  execFileSync('python3', ['mobile/landing.py', landing]);
  const phone = await browser.newPage({ ignoreHTTPSErrors: true });
  phone.setDefaultTimeout(18000);
  await phone.route(origin + '/setup', (route) =>
    route.fulfill({ path: landing, contentType: 'text/html' })
  );
  await phone.goto(origin + '/setup');
  await phone.setInputFiles('#photo', {
    name: 'code.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data.split(',')[1], 'base64')
  });
  await phone.waitForFunction(
    () => document.querySelector('#connect').textContent === 'Pair with this PC'
  );
  assert.equal(await phone.evaluate(() => scanned.hash.split('&pin=')[1]), pin);
  assert.equal(await phone.inputValue('#host'), origin);
  const response = await phone.request.post(origin + '/api/state', {
    headers: { Origin: origin, 'X-Athena': '1' },
    data: {}
  });
  assert.equal(response.status(), 401);
  await phone.click('#connect');
  await phone.waitForSelector('#status.on');
  assert.equal(phone.url(), origin + '/');
  await page.waitForSelector('[data-revoke]');
  const previous = Date.now;
  const { code } = await hub.handle('owner', 'code', {});
  try {
    Date.now = () => previous() + 121000;
    assert.throws(() => hub.pair(code, 'late'), /expired/);
  } finally {
    Date.now = previous;
  }
  await page.click('#disableLan');
  await page.waitForSelector('#enableLan');
  await assert.rejects(hub.handle('owner', 'code', {}), /HTTPS/);
  console.log(
    'LAN setup, certificate fingerprint, QR decoding, unpaired rejection, pairing, expiry and shutdown passed.'
  );
} finally {
  lan.stop();
  pc.closeAllConnections();
  pc.close();
  await browser?.close();
  rmSync(temp, { recursive: true, force: true });
}
