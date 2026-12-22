import { chromium } from 'playwright';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { handler } from '../src/server.js';
import { createHub } from '../src/hub.js';

const dir = mkdtempSync(join(tmpdir(), 'athena-fw-'));
const hub = createHub(dir);
const network = { ip: '192.168.7.19', name: 'Wi-Fi', cidr: '192.168.7.19/24' };
let managed = false,
  denied = true,
  changes = 0;
const lan = {
  networks: () => [network],
  enable: async () => hub.enableLan('https://' + network.ip + ':47832', 'a'.repeat(64)),
  manageFirewall: async (body) => {
    if (body.action === 'check')
      return {
        ...network,
        kind: 'Windows Firewall',
        subnet: '192.168.7.0/24',
        managed,
        sources: [],
        action: managed ? 'remove' : 'allow',
        canApply: true,
        manual: 'test only'
      };
    changes++;
    if (denied) return { failed: true };
    managed = body.action === 'allow';
    return { changed: true };
  }
};
const server = createServer(handler(hub, { lan }));
let browser;
try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:' + server.address().port;
  await page.goto(origin + '/#' + hub.ownerKey);
  await page.waitForSelector('#status.on');
  await page.click('[data-panel=devices]');
  await page.click('#sync');
  await page.click('#enableLan');
  await page.waitForSelector('#firewallPrompt[open]');
  assert.match(await page.innerText('#firewallPrompt'), /Private profile only/);
  assert.equal(changes, 0);
  assert.equal(await page.locator('#qr[src]').count(), 0);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#qr[src]');
  assert.equal(changes, 0);
  await page.click('#firewallSettings');
  await page.click('#approveRule');
  await page.waitForSelector('#manualRule:not([hidden])');
  assert(!managed);
  denied = false;
  await page.click('#approveRule');
  await page.getByText('Done', { exact: true }).click();
  assert(managed);
  await page.click('#firewallSettings');
  await page.getByText('Remove rule', { exact: true }).click();
  await page.getByText('Done', { exact: true }).click();
  assert(!managed);
  assert.equal(changes, 3);
  console.log(
    'Firewall prompt, skip, delayed QR, denial, retry and rule removal passed with simulated OS approval.'
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
