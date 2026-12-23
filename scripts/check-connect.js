import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { chromium, webkit, firefox } from 'playwright';
import { createHub } from '../src/hub.js';
import { handler } from '../src/server.js';
import { execFileSync } from 'node:child_process';
const dir = mkdtempSync(join(tmpdir(), 'athena-connect-'));
const hub = createHub(dir, 'https://phone.example');
const key = hub.pair((await hub.handle('owner', 'code', {})).code, 'Test phone').key;
const servers = [];
let browser, desktop;
async function setup(remote) {
  const server = createServer();
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  server.on('request', handler(hub, { origin, remote }));
  const page = await (remote ? browser : desktop).newPage({
    viewport: remote ? { width: 390, height: 844 } : { width: 1366, height: 800 }
  });
  page.on('pageerror', (err) => console.error(err.message));
  page.setDefaultTimeout(process.env.TEST_BROWSER === 'webkit' ? 30000 : 10000);
  await page.addInitScript(() => {
    localStorage.muted = 'yes';
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#5944cd';
      ctx.fillRect(0, 0, 640, 360);
      return canvas.captureStream(10);
    };
  });
  await page.goto(origin + '/#' + (remote ? key : hub.ownerKey));
  await page.waitForSelector('#status.on');
  return page;
}
async function send(page, text) {
  await page.fill('#message', text);
  await page.click('#send');
}
try {
  browser = await { chromium, webkit, firefox }[process.env.TEST_BROWSER || 'chromium'].launch();
  desktop =
    process.env.TEST_BROWSER === 'webkit'
      ? await chromium.launch({ executablePath: process.env.DESKTOP_BROWSER })
      : browser;
  const pc = await setup(false),
    phone = await setup(true);
  await send(phone, 'can you take a screenshot of my pc and display it here on my phone');
  await pc.waitForSelector('#incoming[open]');
  if (process.env.CONNECT_SHOTS) await pc.screenshot({ path: '.local/test-approval.png' });
  await pc.click('#incomingYes');
  await phone.waitForFunction(() => document.querySelector('#mediaBody img')?.naturalWidth === 640);
  await phone.click('#closeViewer');
  console.log('Phone request → PC approval → screenshot delivered');
  await phone.click('#connectDevices');
  await phone.setInputFiles('#mediaFile', 'public/icon-192.png');
  await phone.waitForFunction(() => document.querySelectorAll('.transfer').length === 2);
  await pc.click('#connectDevices');
  await pc.click('.transfer');
  await pc.waitForFunction(() => document.querySelector('#mediaBody img')?.naturalWidth === 192);
  await pc.click('#closeViewer');
  for (const [sender, receiver, kind] of [
    [pc, phone, 'audio'],
    [phone, pc, 'video']
  ]) {
    const path = join(dir, kind + (kind === 'audio' ? '.wav' : '.webm'));
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      kind === 'audio' ? 'sine=frequency=260:duration=1' : 'color=blue:size=160x120:duration=1',
      path
    ]);
    const count = await receiver.locator('.transfer').count();
    await sender.setInputFiles('#mediaFile', path);
    await receiver.waitForFunction((n) => document.querySelectorAll('.transfer').length > n, count);
    await receiver.click('.transfer');
    await receiver.waitForSelector('#mediaBody ' + kind);
    await receiver.waitForFunction(
      (k) => document.querySelector('#mediaBody ' + k)?.readyState >= 1,
      kind
    );
    await receiver.click('#closeViewer');
  }
  if (process.env.CONNECT_SHOTS) {
    await phone.screenshot({ path: '.local/test-connection.png' });
    await pc.screenshot({ path: '.local/test-pc-connect.png' });
  }
  console.log('Image, WAV, video and two-way inbox passed');
  if (!process.env.TEST_BROWSER) {
    await pc.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext();
        await ctx.resume();
        const dest = ctx.createMediaStreamDestination(),
          osc = ctx.createOscillator();
        osc.connect(dest);
        osc.start();
        return dest.stream;
      };
    });
    await pc.click('#recordNote');
    await pc.waitForSelector('#noteBox strong:text("Recording ·")');
    await pc.click('#noteBox .primary');
    await pc.waitForSelector('#noteBox audio');
    await pc.click('#noteBox .primary');
    await phone.waitForFunction(() =>
      document.querySelector('.transfer')?.textContent.includes('Voice note')
    );
    await phone.click('.transfer');
    await phone.waitForFunction(() => document.querySelector('#mediaBody audio')?.readyState >= 1);
    await phone.click('#closeViewer');
    console.log('Voice note recording, preview, send and playback passed');
  }
  await pc.click('#grantShot');
  await pc.waitForSelector('#grantShot:text("Stop screenshot access")');
  await pc.click('#close');
  await phone.click('#screenFile');
  await phone.waitForFunction(() => document.querySelector('#mediaBody img')?.naturalWidth === 640);
  assert.equal(await pc.locator('#incoming[open]').count(), 0);
  await phone.click('#closeViewer');
  await pc.click('#connectDevices');
  await pc.click('#grantShot');
  await pc.click('#close');
  const voices = [];
  const testPlayback = !process.env.TEST_BROWSER;
  if (testPlayback) {
    for (const [page, name] of [
      [pc, 'pc'],
      [phone, 'phone']
    ]) {
      await page.route('**/api/speak', (route) => {
        voices.push(name);
        return route.fulfill({ path: join(dir, 'audio.wav'), contentType: 'audio/wav' });
      });
      if (name === 'phone') await page.click('#sound');
    }
  }
  await phone.click('#connectDevices');
  await phone.click('#goLive');
  await pc.click('#incomingYes');
  await phone.waitForSelector('#linkBadge');
  if (testPlayback) {
    await pc.click('#linkBadge');
    await pc.click('#enableLiveVoice');
    assert.equal(await pc.evaluate(() => localStorage.muted), 'no');
    await pc.click('#close');
  }
  // Reading history on the chosen speaker must not lose the incoming reply.
  await pc.click('[data-panel=history]');
  await pc.fill('#findTurn', 'keep my search');
  await send(phone, 'Remember that I like blueberries');
  await pc.waitForFunction(() => document.querySelector('#reply').textContent.includes('saved'));
  if (testPlayback) {
    await phone.waitForSelector('body[data-remote=speak]');
    await pc.waitForSelector('#mic[data-mode=idle]');
    assert.deepEqual(voices, ['pc']);
  }
  assert.equal(await pc.inputValue('#findTurn'), 'keep my search');
  await pc.click('#close');
  await pc.click('#connectDevices');
  await pc.selectOption('#speaker', { label: 'Test phone' });
  await pc.click('#close');
  await send(pc, 'What do you remember?');
  await phone.waitForFunction(() =>
    document.querySelector('#reply').textContent.includes('blueberries')
  );
  if (testPlayback) {
    await pc.waitForSelector('body[data-remote=speak]');
    await phone.waitForSelector('#mic[data-mode=idle]');
    assert.deepEqual(voices, ['pc', 'phone']);
    await phone.click('#sound');
    console.log('Both voice routes, remote animation and single playback passed');
  }
  await phone.fill('#message', 'Shared draft');
  await phone.click('#connectDevices');
  await phone.click('#unlink');
  await phone.click('#switchSpace');
  await phone.waitForFunction(() =>
    document.querySelector('#switchSpace')?.textContent.includes('Return')
  );
  await phone.click('#close');
  assert.equal(await phone.inputValue('#message'), '');
  await send(phone, 'What do you remember?');
  await phone.waitForFunction(() => document.querySelector('#reply').textContent.includes("haven't"));
  await phone.fill('#message', 'Independent draft');
  await phone.click('#status');
  assert.equal(await phone.locator('[data-jump=sync]').count(), 0);
  await phone.click('[data-jump=connect]');
  await phone.click('#switchSpace');
  await phone.waitForFunction(() => document.querySelector('#message').value === 'Shared draft');
  await phone.click('#switchSpace');
  await phone.waitForFunction(() => document.querySelector('#message').value === 'Independent draft');
  console.log(
    'Live invite, both directions, speaker selection, phone controls, independent drafts and notes passed'
  );
} finally {
  if (desktop !== browser) await desktop?.close();
  await browser?.close();
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
  rmSync(dir, { recursive: true, force: true });
}
