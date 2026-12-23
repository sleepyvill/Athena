import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { createRelay, maxMedia } from '../src/relay.js';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x01, 0xff, 0xd9]);
const fixture = () =>
  createRelay(
    () => [
      { id: 'a', name: 'First' },
      { id: 'b', name: 'Other' }
    ],
    () => false
  );

test('only the requesting phone receives the PC screenshot, once per approval', async () => {
  const relay = fixture();
  const ask = () => {
    throw Error('A screenshot request must not go to the model.');
  };
  await relay.turn(
    'a',
    { text: 'Can you take a screenshot of my PC and display it here on my phone?' },
    ask
  );
  const [event] = (await relay.poll('owner')).events;
  assert.equal(event.type, 'shot');
  assert.throws(() => relay.upload('b', 'a', jpeg, null, null, event.key));
  assert.throws(() => relay.upload('owner', 'b', jpeg, null, null, event.key));
  const meta = relay.upload('owner', 'a', jpeg, null, null, event.key);
  assert.throws(() => relay.upload('owner', 'a', jpeg, null, null, event.key));
  assert.deepEqual(relay.command('b', { action: 'list' }).files, []);
  assert.throws(() => relay.file('b', meta.key));
  assert.throws(() => relay.command('b', { action: 'delete', key: meta.key }));
  assert.deepEqual(relay.file('a', meta.key).data, jpeg);
  relay.revoke('a');
  assert.throws(() => relay.file('owner', meta.key));
});

test('rejection invalidates a screenshot ticket and transfers check size, signature and audience', async () => {
  const relay = fixture();
  await relay.turn('a', { text: 'Screenshot' });
  const [request] = (await relay.poll('owner')).events;
  relay.command('owner', { action: 'declineShot', key: request.key });
  assert.throws(() => relay.upload('owner', 'a', jpeg, null, null, request.key));
  assert.throws(() => relay.upload('a', 'owner', Buffer.from('<svg>'), 'image/png'));
  assert.throws(() => relay.upload('owner', 'a', Buffer.alloc(maxMedia + 1), 'image/jpeg'));
  const sent = relay.upload('a', 'b', jpeg, 'image/jpeg', 'foo.jpg');
  assert.equal(sent.to, 'owner');
  assert.throws(() => relay.file('b', sent.key));
  relay.command('a', { action: 'delete', key: sent.key });
  assert.throws(() => relay.file('owner', sent.key));
});

test('live consent is scoped to one phone and cannot transfer desktop observations', async () => {
  const relay = fixture();
  relay.command('a', { action: 'invite' });
  const [request] = (await relay.poll('owner')).events;
  assert.throws(() => relay.command('b', { action: 'accept', key: request.key }));
  relay.command('owner', { action: 'accept', key: request.key });
  assert.throws(() => relay.command('b', { action: 'speaker', speaker: 'b' }));
  assert.equal(relay.command('b', { action: 'list' }).link, null);
  await relay.turn('owner', { text: 'describe my screen' }, async () => ({
    reply: 'private image',
    privateReply: true
  }));
  assert(!JSON.stringify(await relay.poll('a')).includes('private image'));
  relay.command('a', { action: 'leave' });
  assert.equal(relay.command('owner', { action: 'list' }).link, null);
});

test('independent chats and notes survive reconnect without changing shared memory', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-solo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  const { key } = hub.pair((await hub.handle('owner', 'code', {})).code, 'Test');
  const phone = hub.authenticate(key, true);
  await hub.handle('owner', 'remember', { text: 'shared' });
  await hub.handle(phone, 'space', { solo: true });
  await hub.handle(phone, 'ask', { text: 'Remember that I like art' });
  await assert.rejects(hub.handle(phone, 'relay', { action: 'invite' }));
  const next = createHub(dir);
  assert.deepEqual(
    (await next.handle(phone, 'state', {})).memories.map((m) => m.text),
    ['I like art']
  );
  assert.deepEqual(
    (await next.handle('owner', 'state', {})).memories.map((m) => m.text),
    ['shared']
  );
  await next.handle(phone, 'space', { solo: false });
  assert.deepEqual(
    (await next.handle(phone, 'state', {})).memories.map((m) => m.text),
    ['shared']
  );
});
