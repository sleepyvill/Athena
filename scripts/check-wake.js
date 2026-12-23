import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { chromium, firefox } from 'playwright';
import { createHub } from '../src/hub.js';
import { handler } from '../src/server.js';
import { synthesize, closeVoice } from '../src/voice.js';

const tmp = mkdtempSync(join(tmpdir(), 'athena-wake-'));
const hub = createHub(tmp, '', { foreground: async () => 'Code.exe' });
const server = createServer(handler(hub));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const gecko = process.env.TEST_BROWSER === 'firefox';
const browser = gecko
  ? await firefox.launch({
      firefoxUserPrefs: { 'media.volume_scale': '0.0', 'media.navigator.streams.fake': true }
    })
  : await chromium.launch({ args: ['--mute-audio', '--use-fake-device-for-media-stream'] });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(40000);
  const asked = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().endsWith('/api/ask')) asked.push(r.postDataJSON().text);
  });
  // Only locally synthesized WAVs enter this test graph. Never touch a physical mic.
  await page.addInitScript((noisy) => {
    window.streams = [];
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = (window.testAudio ??= new AudioContext());
      await ctx.resume();
      const dest = ctx.createMediaStreamDestination();
      // Keep the mic clock running through pauses, including Firefox's silent graph optimization.
      const ambient = ctx.createConstantSource();
      ambient.offset.value = 0.00001;
      ambient.connect(dest);
      ambient.start();
      if (noisy) {
        const fan = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const channel = fan.getChannelData(0);
        let seed = 51;
        for (let i = 0; i < channel.length; i++) {
          seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
          channel[i] =
            0.045 * Math.sin((2 * Math.PI * 180 * i) / ctx.sampleRate) + 0.024 * (seed / 2147483648 - 1);
        }
        const source = ctx.createBufferSource();
        source.buffer = fan;
        source.loop = true;
        source.connect(dest);
        source.start();
      }
      window.streams.push(dest);
      return dest.stream;
    };
    window.sayFixture = async (b64, speed = 1) => {
      const ctx = window.testAudio;
      const wav = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const source = ctx.createBufferSource();
      source.buffer = await ctx.decodeAudioData(wav.buffer);
      source.playbackRate.value = speed;
      for (const dest of window.streams) if (dest.stream.active) source.connect(dest);
      await new Promise((resolve) => {
        source.onended = resolve;
        source.start(ctx.currentTime + 0.15);
      });
    };
  }, process.argv.includes('--noise'));
  const calibration = process.argv.includes('--calibration');
  // Generate before starting the mic so model load time can't consume the recording window.
  const greeting = calibration && (await synthesize('Hey Athena!', 3));
  const play = async (phrase, voice = 3) => {
    const wav = greeting && phrase === 'Hey Athena!' ? greeting : await synthesize(phrase, voice);
    await page.evaluate((data) => window.sayFixture(data), wav.toString('base64'));
  };
  await page.goto('http://127.0.0.1:' + server.address().port + '/#' + hub.ownerKey);
  await page.waitForSelector('#status.on');
  assert.equal(await page.evaluate(() => window.streams.length), 0);
  if (process.argv.includes('--today')) {
    page.on('response', async (r) => {
      if (r.url().endsWith('/api/listen')) console.log('Synthetic transcript', await r.json());
    });
    await page.click('#mic');
    await page.waitForSelector('#mic[data-mode=listen]');
    await play('Remind me to water the plants.');
    await page.waitForSelector('#timeChoices');
    await page.waitForSelector('#followTimer:not([hidden])');
    await play('In ten minutes.');
    await page.waitForSelector('#timeChoices', { state: 'hidden' });
    await page.waitForSelector('#reply:has-text("I’ll remind you")');
    const [item] = hub.agenda.entries('owner');
    assert.equal(item.kind, 'reminder');
    assert.match(item.title, /water the plants/i);
    assert.equal(item.due - item.created, 600000);
    assert.equal(asked.length, 2);
    assert.deepEqual(errors, []);
    console.log('Voice reminder and hands-free scheduling follow-up passed.');
  } else if (process.argv.includes('--timeout')) {
    await page.click('[data-panel=settings]');
    assert.equal(await page.isChecked('#handsfree'), true);
    assert.equal(await page.inputValue('#followSeconds'), '20');
    await page.selectOption('#followSeconds', '8');
    await page.click('#close');
    await page.click('#sound');
    const wav = (await synthesize('What time is it?')).toString('base64');
    let listens = 0;
    await page.route('**/api/listen', (r) => {
      listens++;
      return r.fulfill({ json: { text: 'What time is it?' } });
    });
    const start = async () => {
      await page.click('#mic');
      await page.waitForSelector('#mic[data-mode=listen]');
      await page.evaluate((data) => window.sayFixture(data), wav);
      await page.waitForSelector('#followTimer:not([hidden])');
    };
    await start();
    const reply = await page.textContent('#reply');
    assert.match(reply, /It's/);
    await page.waitForSelector('#mic[data-mode=idle]', { timeout: 11000 });
    assert.equal(await page.textContent('#reply'), reply);
    assert.equal(listens, 1);
    assert.equal(await page.evaluate(() => window.streams.some((d) => d.stream.active)), false);
    await start();
    await page.click('#endConversation');
    assert.equal(await page.getAttribute('#mic', 'data-mode'), 'idle');
    await start();
    await page.fill('#message', 'I want to type');
    assert.equal(await page.getAttribute('#mic', 'data-mode'), 'idle');
    assert.equal(await page.evaluate(() => window.streams.some((d) => d.stream.active)), false);
    assert.equal(listens, 3);
    assert.deepEqual(errors, []);
    console.log('Settings, silence timeout, retained answer, manual end and typing passed.');
  } else if (process.argv.includes('--conversation')) {
    page.on('response', async (r) => {
      if (r.url().includes('/api/listen')) console.log('Synthetic transcript', await r.json());
    });
    // One real wake request, then multiple turns without using her name.
    const follow = () =>
      page.waitForSelector(
        '#dialogue:has(#endConversation:not([hidden])) + .controls #mic[data-mode=listen]'
      );
    const ask = async (phrase) => {
      const next = page.waitForRequest((r) => r.url().endsWith('/api/ask'));
      await play(phrase);
      await next;
      await follow();
    };
    await page.click('#wakeToggle');
    await page.waitForSelector('#wakeToggle[data-state=on]');
    await ask('Hey Athena, what time is it?');
    assert.match(await page.textContent('#reply'), /It's/);
    await ask('What day is it?');
    const answer = await page.textContent('#reply');
    assert.match(answer, /Today is/);
    await play('Repeat that.');
    await page.waitForSelector('#character.speaking');
    await follow();
    assert.equal(await page.textContent('#reply'), answer);
    await play("That's all.");
    await page.waitForSelector('#mic[data-mode=idle]');
    assert.equal(await page.getAttribute('#wakeToggle', 'data-state'), 'on');
    assert.equal(await page.textContent('#reply'), answer);
    assert.equal(asked.length, 2);
    await page.click('#mic');
    await page.waitForSelector('#mic[data-mode=listen]');
    await ask('What time is it?');
    await play('Stop listening.');
    await page.waitForSelector('#wakeToggle[data-state=off]');
    assert.equal(await page.evaluate(() => window.streams.some((d) => d.stream.active)), false);
    assert.equal(asked.length, 3);
    assert.deepEqual(errors, []);
    console.log('One wake, follow-up, repeat, standby, tap, and voice microphone shutdown passed.');
  } else if (process.argv.includes('--questions')) {
    await page.evaluate(() => (localStorage.handsfree = 'no'));
    // Exercise the actual microphone worklet and offline recognizer without
    // dispatching a question to chat or executing an action.
    await page.route('**/api/ask', (r) => r.fulfill({ json: { reply: 'Okay.' } }));
    await page.click('#sound');
    for (const [voice, phrase] of [
      [1, 'What time is it?'],
      [20, 'What day is it?'],
      [2, 'How do I change my microphone?'],
      [3, 'Can you tell me about the weather?']
    ]) {
      const wav = await synthesize(phrase, voice, voice === 1 ? 1.21 : 1);
      await page.waitForSelector('#mic[data-mode=idle]');
      const result = page.waitForResponse((r) => r.url().endsWith('/api/listen'));
      await page.click('#mic');
      await page.waitForSelector('#mic[data-mode=listen]');
      await page.evaluate((data) => window.sayFixture(data), wav.toString('base64'));
      const { text } = await (await result).json();
      const words = (s) =>
        s
          .toLowerCase()
          .replace(/[.?!,]/g, '')
          .trim();
      console.log(voice, text);
      assert.equal(words(text), words(phrase));
    }
    assert.deepEqual(errors, []);
  } else if (calibration) {
    let transmitted = 0;
    page.on('request', (r) => {
      if (/\/api\/(?:wake|listen)/.test(r.url())) transmitted++;
    });
    const setup = async () => {
      await page.click('[data-panel=settings]');
      await page.click('#calibrateVoice');
      await page.click('#recordVoice');
      await page.waitForSelector('#calPrompt:text-is("Say “Hey Athena”")');
    };
    await setup();
    await page.click('#calBack');
    assert.equal(await page.evaluate(() => window.streams.some((s) => s.stream.active)), false);
    await page.click('#close');
    await setup();
    for (let i = 1; i <= 3; i++) {
      await play('Hey Athena!');
      await page.waitForSelector('#calCount:text-is("' + i + ' of 3 samples")');
      if (i < 3) await page.waitForSelector('#calPrompt:text-is("Say “Hey Athena”")');
    }
    await page.waitForSelector('#calPrompt:text-is("Voice calibrated")');
    assert.equal(transmitted, 0);
    // Compare against an actual negative utterance and a slightly faster greeting.
    const negative = await synthesize('He had been there.', 3);
    assert.equal(await page.evaluate(() => window.streams.some((s) => s.stream.active)), false);
    await page.click('#recordVoice');
    await page.waitForSelector('#wakeToggle[data-state=on]');
    await page.route('**/api/wake', (r) => r.fulfill({ json: { detected: false } }));
    await page.route('**/api/listen*', (r) => r.fulfill({ json: { text: 'He had been there.' } }));
    const rejected = page.waitForResponse((r) => r.url().endsWith('/api/wake'));
    await page.evaluate((data) => window.sayFixture(data), negative.toString('base64'));
    await rejected;
    assert.equal(await page.getAttribute('#mic', 'data-mode'), 'idle');
    await page.evaluate((data) => window.sayFixture(data, 1.02), greeting.toString('base64'));
    await page.waitForSelector('#mic[data-mode=listen]');
    await page.keyboard.press('Escape');
    await page.click('#wakeToggle');
    assert.deepEqual(asked, []);
    await page.reload();
    await page.waitForSelector('#status.on');
    await page.click('#mic');
    await page.waitForSelector('#mic[data-mode=listen]');
    await play('Hey Athena!');
    await page.waitForSelector('#reply:text-is("I’m listening.")');
    await page.waitForTimeout(1500);
    assert.equal(await page.getAttribute('#mic', 'data-mode'), 'listen');
    assert.deepEqual(asked, []);
    await page.keyboard.press('Escape');
    await page.click('[data-panel=settings]');
    await page.click('#calibrateVoice');
    await page.click('#forgetVoice');
    assert.equal(await page.evaluate(() => localStorage.getItem('athenaVoicePattern1')), null);
    assert.deepEqual(errors, []);
    console.log('Calibration, cancellation, wake fallback, manual mic, reload and deletion passed.');
  } else {
    await page.click('#wakeToggle');
    await page.waitForSelector('#wakeToggle[data-state=on]');
    const detect = () =>
      page.waitForResponse((r) => r.url().endsWith('/api/wake')).then((r) => r.json());
    const reject = detect();
    await play('What do you think of that?');
    await reject;
    await page.waitForTimeout(700);
    assert.deepEqual(asked, []);
    let allow;
    const gate = new Promise((resolve) => (allow = resolve));
    await page.route(
      '**/api/speak',
      async (route) => {
        await gate;
        await route.continue();
      },
      { times: 1 }
    );
    const heard = detect();
    await play('Hey Athena, what time is it?');
    assert.equal((await heard).detected, true);
    await page.waitForSelector('#mic[data-mode=speak]');
    assert.match(asked[0], /what time is it/i);
    assert.doesNotMatch(asked[0], /athena/i);
    await page.waitForTimeout(400);
    assert.equal(await page.textContent('#reply'), 'One moment…');
    assert.equal(await page.locator('#character.speaking').count(), 0);
    allow();
    await page.waitForSelector('#character.speaking');
    assert.match(await page.textContent('#reply'), /It's/);
    await page.waitForSelector('#mic[data-mode=listen]');
    await page.click('#endConversation');
    await page.waitForSelector('#mic[data-mode=idle]');
    await page.waitForTimeout(600);
    const standalone = detect();
    await play('Athena.', 1);
    assert.equal((await standalone).detected, true);
    await page.waitForSelector('#mic[data-mode=listen]');
    await play('What day is it?');
    await page.waitForSelector('#character.speaking');
    assert.match(await page.textContent('#reply'), /Today is/);
    await page.click('#mic');
    await page.click('#wakeToggle');
    assert.equal(await page.evaluate(() => window.streams.some((d) => d.stream.active)), false);
    assert.equal(asked.length, 2);
    assert.deepEqual(errors, []);
    console.log(
      'Synthetic wake, inline request, name-only follow-up, delayed playback sync and microphone stop passed.'
    );
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  closeVoice();
  rmSync(tmp, { recursive: true, force: true });
}
