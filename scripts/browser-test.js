import { chromium, firefox } from 'playwright';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { strict as assert } from 'node:assert';
import { handler } from '../src/server.js';
import { createHub } from '../src/hub.js';
import { data, root } from '../src/paths.js';
import { closeVoice } from '../src/voice.js';

const temp = mkdtempSync(join(tmpdir(), 'athena-e2e-'));
mkdirSync(data, { recursive: true, mode: 0o700 });
let now = new Date(2026, 5, 1, 18);
const hub = createHub(temp, '', { clock: () => new Date(now), foreground: async () => 'Code.exe' });
// Stand-in for a Linux portal session. The browser tests never open PC sensors.
let running = false;
const desktopCapture = {
  start() {
    running = true;
  },
  stop() {
    running = false;
  },
  current: () => (running ? { camera: 'Test camera', screen: 'Test display' } : {}),
  status() {
    return { running, sources: running ? { camera: 'on', screen: 'on' } : {}, captions: this.current() };
  }
};
const server = createServer(handler(hub, { desktopCapture }));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--mute-audio'];
if (process.env.TEST_AUDIO)
  args.push('--use-file-for-fake-audio-capture=' + join(data, 'voice.wav') + '%noloop');
const gecko = process.env.TEST_BROWSER === 'firefox';
const browser = gecko
  ? await firefox.launch({
      firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.volume_scale': '0.0' }
    })
  : await chromium.launch({ args });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 120));
  });
  page.setDefaultTimeout(6000);
  await page.addInitScript(() => {
    window.draws = { sky: 0, wave: 0 };
    if (window.WebGL2RenderingContext) {
      const draw = WebGL2RenderingContext.prototype.drawArraysInstanced;
      WebGL2RenderingContext.prototype.drawArraysInstanced = function (...args) {
        if (this.canvas.id === 'wave') window.draws.wave++;
        return draw.apply(this, args);
      };
    }
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (Object.hasOwn(window.draws, this.canvas.id)) window.draws[this.canvas.id]++;
      return clear.apply(this, args);
    };
    // Display capture fixture uses a tab-local canvas, never the actual desktop.
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'navy';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = 'gold';
      ctx.fillRect(160, 90, 320, 180);
      return canvas.captureStream(1);
    };
  });
  await page.goto(base + '/#' + hub.ownerKey);
  await page.waitForSelector('#status.on');
  await page.evaluate(() => document.fonts.ready);
  const snap = async (name) =>
    page.screenshot({ path: join(data, (gecko ? 'firefox-' : '') + name + '.png') });
  await snap('desktop');
  await page.waitForFunction(() => window.draws.wave >= 2);
  assert(
    await page.evaluate(
      () =>
        document.querySelector('#wave').height < document.querySelector('#sky').height / 2 &&
        window.draws.sky === 0
    )
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(250);
  const still = await page.evaluate(() => window.draws.wave);
  await page.waitForTimeout(460);
  assert.equal(await page.evaluate(() => window.draws.wave), still);
  // The mic only moves the wave. One speaking pose holds across pauses and peaks.
  const poses = await page.evaluate(async () => {
    const { level } = await import('/stage.js');
    const mouth = document.querySelector('#mouth');
    const opacity = () => getComputedStyle(mouth).opacity;
    level(1);
    const samples = [opacity()];
    for (const volume of [0.2, 1, 0, 0.05]) {
      level(volume, true);
      await new Promise(requestAnimationFrame);
      samples.push(opacity());
    }
    level();
    return [...samples, opacity()];
  });
  assert.deepEqual(poses, ['0', '1', '1', '1', '1', '0']);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // Preview as the first sound on a fresh page, before any mic or chat has primed the audio context.
  await page.route(
    '**/api/speak',
    (route) =>
      route.fulfill({ path: join(root, 'examples/preview/athena.wav'), contentType: 'audio/wav' }),
    { times: 1 }
  );
  await page.click('[data-panel=settings]');
  await page.click('#preview');
  await page.waitForSelector('#character.speaking #mouth', { state: 'attached' });
  await page.click('#close');
  await page.waitForSelector('#character.speaking', { state: 'detached' });
  await page.click('#sound');
  const ask = async (text) => {
    await page.fill('#message', text);
    await page.click('#send');
  };
  const expect = async (text) => page.getByText(text, { exact: false }).first().waitFor();
  await ask('Remember that I like mint');
  await expect("I've saved");
  await page.click('[data-panel=memory]');
  await expect('I like mint');
  await page.click('[data-forget]');
  await expect('Saved memories · 0');
  await page.click('#close');
  await ask('open calculator');
  await page.waitForSelector('#deny');
  await page.click('#deny');
  await expect('Cancelled.');
  const dropdown = async (selector) => {
    const item = page.locator(selector).first();
    await item.click();
    await page.waitForSelector('#choices');
    await page.keyboard.press('Enter');
    await page.locator('#choices').waitFor({ state: 'detached' });
    // Browser select popups and keyboard activation can emit a click at (0,0).
    await item.evaluate((el) => el.click());
    assert(await page.locator('#drawer').isVisible(), selector + ' closed its drawer');
  };
  await page.click('[data-panel=devices]');
  await dropdown('[data-access]');
  await page.click('#add');
  await dropdown('#type');
  await page.fill('[name=name]', 'Test lamp');
  await page.fill('[name=token]', 'test');
  await page.click('#saveDevice');
  await expect('Test lamp');
  await page.click('[data-on]');
  await page.click('#deny');
  await expect('Cancelled.');
  await page.click('#model');
  await dropdown('#provider');
  const initial = await page.inputValue('#provider');
  await page.locator('#provider').press('ArrowDown');
  assert.notEqual(await page.inputValue('#provider'), initial);
  await page.click('#provider');
  await snap('provider-menu');
  const option = page.locator('#choices option[value=anthropic]');
  const box = await option.boundingBox();
  await page.mouse.click(box.x + 15, box.y + box.height / 2);
  await page.locator('#choices').waitFor({ state: 'detached' });
  await page.waitForSelector('[name=key]');
  assert.equal(await page.inputValue('#provider'), 'anthropic');
  await page.mouse.click(45, 320);
  await page.locator('#drawer').waitFor({ state: 'hidden' });
  await page.click('#model');
  await page.click('#provider');
  const paused = await page.evaluate(() => window.draws.wave);
  await page.waitForResponse((r) => r.url().endsWith('/api/state'), { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.draws.wave), paused);
  assert(await page.locator('#choices').isVisible());
  await page.keyboard.press('Escape');
  await page.locator('#choices').waitFor({ state: 'detached' });
  assert(await page.locator('#drawer').isVisible());
  await page.keyboard.press('Escape');
  await page.locator('#drawer').waitFor({ state: 'hidden' });
  await page.click('[data-panel=settings]');
  await page.click('#audioDevices');
  await page.waitForSelector('#micId');
  for (const menu of ['#micId', '#voice', '#speed']) await dropdown(menu);
  await page.fill('[name=name]', 'Alex');
  await page.click('#save');
  await expect('Alex.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await page.locator('#notice').waitFor({ state: 'hidden' });
  await snap('phone');
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.click('[data-panel=devices]');
  await page.waitForTimeout(300);
  await snap('devices');
  await page.click('#close');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(200);
  await snap('laptop');
  await page.click('[data-panel=settings]');
  await page.click('#sharingPage');
  await snap('sharing');
  await page.click('#alwaysWatch');
  await expect('Desktop sharing');
  assert.equal(running, true);
  await page.reload();
  await expect('Test camera');
  await expect('Test display');
  await ask('What is on my screen?');
  await page.locator('#reply').filter({ hasText: 'Test display' }).waitFor();
  await page.click('#stopWatch');
  await page.locator('#monitor').waitFor({ state: 'hidden' });
  assert.equal(running, false);
  if (process.env.TEST_AUDIO && !gecko) {
    const result = page.waitForResponse((r) => r.url().endsWith('/api/listen'), { timeout: 35000 });
    await page.click('#mic');
    const heard = await (await result).json();
    console.log('Microphone transcription:', heard);
    assert.match(heard.text, /one step|help you/i);
    await page.waitForSelector('#endConversation:not([hidden])', { timeout: 90000 });
    await page.click('#endConversation');
    console.log('Reply:', await page.textContent('#reply'));
    await page.click('#sound');
    await ask('What time is it?');
    await page.waitForSelector('#mic[data-mode=speak]', { timeout: 20000 });
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('#mouth')).opacity === '1',
      null,
      { timeout: 20000 }
    );
    await page.click('#mic');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#mouth')).opacity === '0');
    await page.click('#screen');
    await page.click('#bothWatch');
    const caption = (kind) =>
      page.waitForFunction(
        (kind) => {
          const row = document.querySelector('[data-source=' + kind + ']');
          return (
            !row.hidden &&
            row.querySelector('video').srcObject?.active &&
            !/Starting|Retrying/.test(row.querySelector('small').textContent)
          );
        },
        kind,
        { timeout: 45000 }
      );
    await Promise.all([caption('screen'), caption('camera')]);
    await snap('dual');
    await page.click('#sound');
    await ask('What do you see?');
    await expect('My best guess');
    const reply = await page.textContent('#reply');
    assert.match(reply, /Screen —/);
    assert.match(reply, /Camera —/);
    await page.click('[data-source=camera] button');
    await caption('screen');
    assert(!(await page.locator('[data-source=camera]').isVisible()));
    await page.click('#camera');
    await page.click('#startWatch');
    await caption('camera');
    await page.evaluate(() =>
      document
        .querySelector('[data-source=screen] video')
        .srcObject.getTracks()[0]
        .dispatchEvent(new Event('ended'))
    );
    await caption('camera');
    assert(!(await page.locator('[data-source=screen]').isVisible()));
    await page.click('#stopWatch');
    assert(!(await page.locator('#monitor').isVisible()));
    await page.waitForTimeout(200);
    await ask('What do you see?');
    await expect('Share your screen or camera');
  }
  // Exercise the complete provider flow with a test subscription and no network traffic.
  let limited = false,
    sent = 0;
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (new URL(url).hostname !== 'opencode.ai') return savedFetch(url, options);
    if (url.endsWith('/usage')) return Response.json({ usage: { monthly: { status: 'ok' } } });
    if (url.endsWith('/models'))
      return Response.json({ data: [{ id: 'test-model', name: 'Fixture', type: 'chat' }] });
    sent++;
    return limited
      ? Response.json({}, { status: 429 })
      : Response.json({ choices: [{ message: { content: 'Go fixture response' } }] });
  };
  try {
    await page.click('#model');
    await page.selectOption('#provider', 'opencode-go');
    await dropdown('#goModel');
    await snap('opencode-go');
    await page.fill('#f-key', 'fake-go-test-key');
    await page.click('#goCheck');
    await expect('Go subscription verified');
    await page.click('#goRefresh');
    await page.locator('#goModel option[value=test-model]').waitFor({ state: 'attached' });
    await page.selectOption('#goModel', '');
    await page.fill('#manualModel input', 'opencode-go/kimi-k3');
    if (await page.locator('#goFallback').count()) await page.check('#goFallback');
    await page.click('#apply');
    await page.locator('#model span').filter({ hasText: 'kimi-k3' }).waitFor();
    await page.click('#model');
    assert.equal(await page.inputValue('#goModel'), 'kimi-k3');
    assert.equal(await page.inputValue('#f-key'), '');
    await page.click('#close');
    await ask('Explain a queue in one sentence.');
    await expect('Go fixture response');
    assert.equal(sent, 1);
    if (process.env.TEST_AUDIO && !gecko) {
      limited = true;
      await ask('What is a stack in programming?');
      await page.waitForSelector('#mic[data-mode=idle]', { timeout: 90000 });
      await expect('Qwen answered on this PC');
      assert.equal(sent, 2);
      assert.equal((await hub.handle('owner', 'state', {})).history.length, 1);
    }
    limited = false;
    await page.click('[data-panel=memory]');
    await page.click('#show-learning');
    await page.check('#learn-enabled');
    await page.click('#applyLearning');
    await expect('Pause');
    await page.click('#close');
    await ask('I prefer short answers.');
    await expect('Saved 1 automatic note');
    await page.click('[data-panel=memory]');
    await page.waitForSelector('[data-edit]');
    await page.click('[data-edit]');
    await page.fill('[aria-label="Edit note"]', 'I prefer concise answers');
    await page.getByText('Save edit').click();
    await expect('I prefer concise answers');
    await page.click('#close');
    for (let day = 1; day <= 4; day++) {
      now = new Date(2026, 5, day, 18);
      const messages = [
        'What time is it?',
        'How do I tune a guitar?',
        'I am learning Japanese.',
        'My favorite color is violet.'
      ];
      for (const text of messages.slice(0, day % 2 === 0 ? 3 : 4))
        await hub.handle('owner', 'ask', { text });
      for (let i = 0; i <= 24 + day * 8; i++) {
        hub.observe('screen')('Programming in a code editor.');
        now = new Date(+now + 15000);
      }
    }
    await page.reload();
    await page.waitForSelector('#status.on');
    await page.click('#insights');
    await page.waitForSelector('.forecast');
    await page.click('#week');
    await expect('Programming');
    await page.waitForTimeout(340);
    await snap('insights');
    const count = sent;
    await page.locator('[data-suggest]').first().click();
    assert(await page.inputValue('#message'));
    assert.equal(sent, count);
    await page.fill('#message', '');
    await page.click('#insights');
    await page.click('#appsWatch');
    assert(await page.isChecked('#autoBreaks'));
    await page.click('#close');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('[data-panel=memory]');
    await page.waitForSelector('[data-edit]');
    await page.waitForTimeout(300);
    await snap('learned');
    assert(await page.evaluate(() => document.querySelector('dialog').scrollWidth <= innerWidth));
    await page.locator('[data-remove-note]').first().click();
    await expect('Learned on this PC · 2');
    await page.click('#toggleLearn');
    await expect('Paused');
    await page.click('#show-learning');
    page.once('dialog', (dialog) => dialog.accept());
    await page.click('#eraseLearning');
    await expect('Learned on this PC · 0');
    assert.equal((await hub.handle('owner', 'state', {})).learning.enabled, false);
  } finally {
    globalThis.fetch = savedFetch;
  }
  assert.deepEqual(errors, []);
  console.log('Browser tests passed');
} finally {
  closeVoice();
  await browser.close();
  server.closeAllConnections();
  server.close();
  rmSync(temp, { recursive: true, force: true });
  const { stopVision } = await import('../src/vision.js');
  stopVision();
  const { disposeChat } = await import('../src/chat.js');
  await disposeChat();
}
