import { chromium, firefox, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { handler } from '../src/server.js';

const temp = mkdtempSync(join(tmpdir(), 'athena-ux-'));
const hub = createHub(temp);
const server = createServer(handler(hub));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  const engine = process.env.TEST_BROWSER || 'chromium';
  browser = await { chromium, firefox, webkit }[engine].launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.setDefaultTimeout(6500);
  await page.addInitScript(() => {
    localStorage.muted = 'yes';
    window.playOffsets = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.playOffsets.push(args[1]);
      return start.apply(this, args);
    };
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => (window.copied = text) }
    });
  });
  let history = [
    {
      user: 'Can you help me plan a hike?',
      reply: 'Pack a rain jacket and a water bottle. Check the forecast before you leave.',
      at: Date.now()
    },
    {
      user: 'A good piano practice routine?',
      reply: 'Start with scales, then work through one difficult passage slowly.',
      at: Date.now() - 1000
    },
    {
      user: 'Which stars are visible tonight?',
      reply: 'Look for Orion and the bright star Sirius in the southeast.',
      at: Date.now() - 86400000
    }
  ];
  await page.route('**/api/state', async (route) => {
    const state = await hub.handle('owner', 'state', {});
    await route.fulfill({ json: { ...state, history } });
  });
  let calls = 0;
  const answer =
    'Start with one small change. Give it a few days before you add another.\n\n' +
    'Set aside ten minutes after breakfast. Put your notebook where you can see it and write one sentence.\n\n'.repeat(
      5
    ) +
    '<test> & done.';
  await page.route('**/api/ask', async (route) => {
    calls++;
    if (calls === 1) return route.abort();
    return route.fulfill({ json: { reply: answer } });
  });
  const snap = async (name) => {
    if (process.env.CHECK_SHOTS) {
      await page.waitForTimeout(320);
      await page.screenshot({ path: '.local/ux-' + name + '.png' });
    }
  };
  const checkWidth = async () =>
    assert(
      await page.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          document.querySelector('#drawer').scrollWidth <= innerWidth
      )
    );
  await page.goto('http://127.0.0.1:' + server.address().port + '/#' + hub.ownerKey);
  await page.waitForSelector('#status.on');
  await page.evaluate(() => document.fonts.ready);
  await page.click('#status');
  await page.waitForSelector('#findControl');
  await snap('quick');
  await checkWidth();
  await page.click('[data-jump=settings]');
  await page.fill('#f-name', 'Unfinished');
  await page.click('#modelPage');
  await page.click('#back');
  assert.equal(await page.inputValue('#f-name'), 'Unfinished');
  await page.click('#back');
  await page.click('#quickFollow');
  assert.equal(await page.getAttribute('#quickFollow', 'aria-pressed'), 'false');
  await page.fill('#findControl', 'qr');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#drawer[data-page=sync]');
  await page.click('#back');
  assert.equal(await page.inputValue('#findControl'), 'qr');
  await page.fill('#findControl', 'history');
  await page.click('[data-jump=history]');
  await snap('history');
  await page.fill('#findTurn', 'PAck hike');
  assert.equal(await page.locator('.readTurn').count(), 1);
  history = [...history, { user: 'An unrelated message', reply: 'Keep going', at: Date.now() }];
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() =>
    document.querySelector('#resultCount').textContent.includes('1 match')
  );
  await page.click('.readTurn');
  await page.waitForSelector('#readerCopy');
  const spoken = [];
  await page.route('**/api/speak', (route) => {
    spoken.push(route.request().postDataJSON().text);
    return route.fulfill({ path: 'examples/preview/athena.wav', contentType: 'audio/wav' });
  });
  await page.click('#readerListen');
  await page.waitForSelector('#holdReply');
  await page.waitForTimeout(180);
  await page.click('#holdReply');
  assert.equal(await page.textContent('#playerState'), 'Paused');
  assert.equal(await page.locator('#character.speaking').count(), 0);
  await snap('player');
  await checkWidth();
  const requests = spoken.length;
  assert.equal(spoken.join(' '), history[0].reply);
  await page.click('#holdReply');
  await page.waitForFunction(() => window.playOffsets.length >= 2);
  const offsets = await page.evaluate(() => window.playOffsets);
  assert(offsets[1] > offsets[0]);
  assert.equal(spoken.length, requests);
  await page.click('#holdReply');
  await page.click('#stopReply');
  await page.waitForSelector('#voicePlayer', { state: 'hidden' });
  assert.equal(await page.evaluate(() => localStorage.muted), 'yes');
  assert.equal(calls, 0);
  console.log(engine, 'reader playback, pause, resume from offset, stop and mute preference passed');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#findTurn');
  assert.equal(await page.inputValue('#findTurn'), 'PAck hike');
  await page.click('[data-edit-question]');
  assert.equal(await page.inputValue('#message'), history[0].user);
  assert.equal(calls, 0);
  await page.fill('#message', 'First line');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Second line');
  const original = await page.inputValue('#message');
  assert.equal(original, 'First line\nSecond line');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#editPrompt');
  assert.equal(await page.inputValue('#message'), original);
  await page.press('#message', 'Enter');
  await page.waitForFunction(() => document.querySelector('#reply').textContent.endsWith('done.'));
  await snap('answer');
  await page.click('#readReply');
  await snap('reader');
  assert.equal(await page.textContent('#fullReply'), answer);
  assert.equal(await page.locator('#fullReply test').count(), 0);
  await page.click('#readerCopy');
  assert.equal(await page.evaluate(() => window.copied), answer);
  await page.click('#close');
  await page.fill('#message', 'Unsent draft');
  await page.click('#editPrompt');
  assert.equal(await page.inputValue('#message'), 'Unsent draft');
  await page.fill('#message', '');
  await page.press('#message', 'ArrowUp');
  assert.equal(await page.inputValue('#message'), original);
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#findControl');
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [1440, 900]
  ]) {
    await page.setViewportSize({ width, height });
    await checkWidth();
    await snap('quick' + width);
    await page.click('#close');
    await checkWidth();
    await snap('answer' + width);
    await page.click('#status');
  }
  await page.click('#close');
  await page.route('**/api/state', (route) => route.abort(), { times: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForSelector('#status.offline');
  await page.press('#message', 'Enter');
  assert.equal(await page.inputValue('#message'), original);
  assert(await page.isDisabled('#send'));
  await page.click('#status');
  await page.waitForSelector('#status.on');
  assert.equal(await page.inputValue('#message'), original);
  assert(await page.isEnabled('#send'));
  assert.equal(calls, 2);
  assert.deepEqual(errors, []);
  console.log(
    engine,
    'quick controls, search, navigation, editing, recovery, clipboard and size checks passed'
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  rmSync(temp, { recursive: true, force: true });
}
