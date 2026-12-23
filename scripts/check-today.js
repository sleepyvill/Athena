import { chromium, firefox, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { handler } from '../src/server.js';
const tmp = mkdtempSync(join(tmpdir(), 'athena-today-'));
const hub = createHub(tmp, 'https://test.example');
const { key } = hub.pair((await hub.handle('owner', 'code', {})).code, 'Test');
const engine = process.env.TEST_BROWSER || 'chromium';
const browser = await { chromium, firefox, webkit }[engine].launch();
const servers = [],
  errors = [];
async function setup(remote) {
  const server = createServer();
  servers.push(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  server.on('request', handler(hub, { origin, remote }));
  const page = await browser.newPage({
    viewport: remote ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(9000);
  page.on('pageerror', (err) => {
    errors.push(err.message);
    console.log(err.message);
  });
  await page.addInitScript(() => (localStorage.muted = 'yes'));
  await page.route('**/api/speak', (route) =>
    route.fulfill({ path: 'examples/preview/athena.wav', contentType: 'audio/wav' })
  );
  await page.goto(origin + '/#' + (remote ? key : hub.ownerKey));
  await page.waitForSelector('#today');
  await page.evaluate(() => document.fonts.ready);
  return page;
}
async function snap(page, name) {
  if (process.env.CHECK_SHOTS) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: '.local/day-' + name + '.png' });
  }
}
async function ask(page, text) {
  await page.fill('#message', text);
  await page.click('#send');
  await page.waitForSelector('#replyActions');
}
try {
  const pc = await setup(false),
    phone = await setup(true);
  await pc.click('#today');
  await snap(pc, 'empty');
  await pc.fill('#planName', 'Review the design');
  await pc.click('#planSave');
  await pc.click('[data-do=star]');
  await pc.waitForSelector('[data-do=star][aria-pressed=true]');
  await ask(phone, 'Remind me tomorrow at 8 AM to pack my charger');
  await phone.click('#today');
  await phone.waitForSelector('.entry:has-text("pack my charger")');
  await phone.click('[data-kind=timer]');
  await phone.fill('#timerMinutes', '10');
  await phone.fill('#planName', 'Tea');
  await phone.click('#planSave');
  await phone.click('.entry [data-do=pause]');
  await phone.waitForSelector('.entry [data-do=resume]');
  await phone.click('[data-period="45"]');
  await phone.click('#session [data-do=focus]');
  await phone.waitForSelector('#session [data-do=pause]');
  await phone.waitForFunction(() =>
    document.querySelector('#focusDial b').textContent.startsWith('44:')
  );
  await snap(phone, 'phone');
  await pc.waitForSelector('#session [data-do=pause]');
  await pc.click('#session [data-do=pause]');
  await pc.waitForSelector('#session [data-do=resume]');
  await snap(pc, 'pc');
  await phone.fill('#planName', 'Draft stays');
  await phone.waitForSelector('#session [data-do=resume]');
  assert.equal(await phone.inputValue('#planName'), 'Draft stays');
  await phone.click('[data-kind=reminder]');
  await phone.click('[data-soon=tomorrow]');
  assert.match(await phone.inputValue('#planTime'), /T09:00$/);
  await phone.selectOption('#planRepeat', 'weekly');
  await snap(phone, 'reminder');
  await phone.click('#planSave');
  await phone.waitForSelector('.entry:has-text("weekly")');
  await phone.click('.entry:has-text("Review") [data-do=done]');
  await phone.click('#dayItems summary');
  await phone.click('[data-do=reopen]');
  await phone.waitForSelector('[data-do=star]');
  await phone.click('#readDay');
  await phone.waitForSelector('#briefing');
  assert.match(await phone.textContent('#briefing'), /Review/);
  await phone.click('#stopReply');
  for (const width of [320, 375, 430]) {
    await phone.setViewportSize({ width, height: 700 });
    assert(
      await phone.evaluate(
        () =>
          document.querySelector('#drawer').scrollWidth <= innerWidth &&
          document.body.scrollWidth <= innerWidth
      )
    );
  }
  await phone.click('#close');
  await phone.setViewportSize({ width: 390, height: 844 });
  await ask(phone, 'set a timer for two seconds called Pasta');
  await phone.waitForSelector('#dueCard');
  await snap(phone, 'alarm');
  await phone.click('#dueLater');
  await phone.waitForSelector('#dueCard', { state: 'hidden' });
  await phone.click('#readReply');
  await phone.click('#planReply');
  await phone.waitForSelector('#planName');
  assert.match(await phone.inputValue('#planName'), /Pasta/);
  assert.equal((await hub.handle('owner', 'state', {})).agenda.length, 6);
  await phone.click('#close');
  await ask(phone, 'Remind me to call Alex');
  await phone.waitForSelector('#timeChoices');
  await snap(phone, 'followup');
  await phone.click('[data-answer="In ten minutes"]');
  await phone.waitForSelector('#reply:has-text("I’ll remind you to call Alex")');
  await ask(phone, 'Remind me to check in');
  await phone.click('#pickWhen');
  assert.equal(await phone.inputValue('#planName'), 'check in');
  assert(await phone.isVisible('#planTime'));
  await phone.click('#close');
  await ask(phone, 'Remind me to water my plants');
  await phone.waitForSelector('#timeChoices');
  await ask(phone, 'Tomorrow at noon');
  await phone.waitForSelector('#reply:has-text("I’ll remind you to water my plants")');
  assert.equal((await hub.handle('owner', 'state', {})).agenda.length, 8);
  await ask(phone, 'Cancel my focus session');
  await ask(phone, 'Start focus on the report for two seconds');
  await phone.waitForSelector('#dueLater:has-text("5m break")');
  await phone.click('#dueLater');
  await phone.waitForSelector('#dueCard', { state: 'hidden' });
  await pc.waitForSelector('#session .focusInfo strong:has-text("Break")');
  assert.equal(hub.agenda.entries('owner').find((t) => t.kind === 'break').previous.title, 'the report');
  assert.deepEqual(errors, []);
  console.log(
    engine,
    'Today creation, reminders, pause/sync, restoration, briefing, snooze and task draft passed'
  );
} finally {
  await browser.close();
  servers.forEach((s) => {
    s.closeAllConnections();
    s.close();
  });
  rmSync(tmp, { recursive: true, force: true });
}
