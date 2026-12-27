import test from 'node:test';
import assert from 'node:assert/strict';
import { formatHouse, parseStatusReply } from '../src/house.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('house status formatting and status parsing', () => {
  assert.equal(parseStatusReply('Desk lamp', 'Desk lamp is on.'), 'on');
  assert.equal(parseStatusReply('Kettle', 'Kettle is unavailable.'), 'unavailable');
  assert.equal(parseStatusReply('X', 'weird'), '');
  assert.equal(formatHouse([]), 'No Home Assistant devices are configured.');
  assert.equal(
    formatHouse([{ name: 'Desk lamp', state: 'on' }, { name: 'Floor lamp', state: 'off' }]),
    'The house: Desk lamp is on; Floor lamp is off.'
  );
  assert.equal(formatHouse([{ name: 'Kettle', error: 'down' }]), 'The house: Kettle did not answer.');
  assert.equal(formatHouse([{ name: 'Lamp', state: '' }]), 'The house: Lamp has no state.');
  assert.match(formatHouse(Array.from({ length: 8 }, (_, i) => ({ name: 'L' + i, state: 'on' }))), /^The house: .*L4 is on\.$/);
});

test('house status through hub: mock HA fetch, bounded devices, owner only', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-house-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async (url) => {
    const u = String(url);
    if (u.includes('light.desk')) return Response.json({ state: 'on' });
    if (u.includes('switch.kettle')) return Response.json({ state: 'off' });
    return new Response('no', { status: 500 });
  });
  const hub = createHub(dir, 'https://phone.example');
  await hub.handle('owner', 'add', { name: 'Desk lamp', type: 'home', url: 'http://ha.local:8123', token: 't', entity: 'light.desk' });
  await hub.handle('owner', 'add', { name: 'Kettle', type: 'home', url: 'http://ha.local:8123', token: 't', entity: 'switch.kettle' });
  const reply = await hub.handle('owner', 'ask', { text: 'how is the house?' });
  assert.equal(reply.reply, 'The house: Desk lamp is on; Kettle is off.');
  const op = await hub.handle('owner', 'house', { action: 'status' });
  assert.match(op.text, /Desk lamp is on/);
  assert.equal(op.results.length, 2);
  // phone not allowed
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  // paired phone falls back to chat, so check direct guard via ask is not exposed in house op
  await assert.rejects(() => hub.handle(phone, 'house', { action: 'status' }), /host PC/);
});
