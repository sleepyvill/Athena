import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { settings } from '../src/providers.js';

function seedHub(t, { clipboardHistory = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-clipvoice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'athena.json'),
    JSON.stringify({
      devices: [],
      phones: [],
      permissions: {},
      memories: [],
      history: [],
      config: settings({ provider: 'local' }),
      profile: { name: '', voice: 3, speed: 1, minutes: 60, games: '', clipboardHistory },
      clipboard: {
        items: [
          { text: 'first copied note', at: Date.now() },
          { text: 'second copied note', at: Date.now() - 1000 },
          { text: 'third copied note', at: Date.now() - 2000 },
          { text: 'fourth copied note', at: Date.now() - 3000 }
        ]
      }
    })
  );
  return dir;
}

test('clipboard voice commands are owner-only and list last three copies', async (t) => {
  const dir = seedHub(t);
  const hub = createHub(dir, 'https://phone.example', { clipboardReader: async () => 'live copied text' });
  const ownerAsk = await hub.handle('owner', 'ask', { text: "what's in my clipboard history?" });
  assert.match(ownerAsk.reply, /first copied note/);
  assert.match(ownerAsk.reply, /second copied note/);
  assert.match(ownerAsk.reply, /third copied note/);
  assert.equal(ownerAsk.reply.includes('fourth copied note'), false);
  const alt = await hub.handle('owner', 'ask', { text: 'what did I copy earlier' });
  assert.match(alt.reply, /first copied note/);
  const read = await hub.handle('owner', 'ask', { text: 'read what I copied' });
  assert.match(read.reply, /live copied text/);
  const saved = await hub.handle('owner', 'ask', { text: 'save what I copied' });
  assert.match(saved.reply, /Saved the clipboard to your inbox/);

  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const phoneList = await hub.handle(phone, 'ask', { text: 'what is on my clipboard' });
  assert.match(phoneList.reply, /only available on the host PC/);
  const phoneClear = await hub.handle(phone, 'ask', { text: 'clear clipboard history' });
  assert.match(phoneClear.reply, /only available on the host PC/);
  const phoneRead = await hub.handle(phone, 'ask', { text: 'read my clipboard' });
  assert.match(phoneRead.reply, /only available on the host PC/);
  const phoneSave = await hub.handle(phone, 'ask', { text: 'save what I copied' });
  assert.match(phoneSave.reply, /only available on the host PC/);

  const cleared = await hub.handle('owner', 'ask', { text: 'clear clipboard history' });
  assert.match(cleared.reply, /cleared/);
  const after = await hub.handle('owner', 'ask', { text: 'clipboard history' });
  assert.match(after.reply, /No recent copies yet/);
});

test('clipboard history voice says when the feature is off', async (t) => {
  const hub = createHub(seedHub(t, { clipboardHistory: false }));
  const res = await hub.handle('owner', 'ask', { text: 'show my clipboard history' });
  assert.match(res.reply, /turned off in Settings/);
});
