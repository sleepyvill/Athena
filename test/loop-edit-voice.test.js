import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';

test('voice loop edit renames a single matching loop and stays owner-only', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-loop-edit-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example', { chat: async () => 'chat fallback' });
  await hub.handle('owner', 'loops', { action: 'add', text: 'email Sam about the invoice' });
  let res = await hub.handle('owner', 'ask', { text: 'change loop email sam about the invoice to pay Sam invoice today' });
  assert.match(res.reply, /Loop changed to “pay Sam invoice today”/);
  let items = (await hub.handle('owner', 'state', {})).loops.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].text, 'pay Sam invoice today');
  res = await hub.handle('owner', 'ask', { text: 'rename loop nonexistent thing to something else' });
  assert.match(res.reply, /No open loop matches that/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const pr = await hub.handle(phone, 'ask', { text: 'change loop pay sam invoice today to hacked' });
  assert.equal(/Loop changed/.test(pr.reply || ''), false);
  items = (await hub.handle('owner', 'state', {})).loops.items;
  assert.equal(items[0].text, 'pay Sam invoice today');
});
