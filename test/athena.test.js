import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import packet from 'mqtt-packet';
import { handler } from '../src/server.js';
import { createHub } from '../src/hub.js';
import { createDevice, sendDevice } from '../src/devices.js';
import { settings, buildRequest } from '../src/providers.js';
import { route } from '../src/commands.js';
import { recall } from '../src/chat.js';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
async function bind(t, server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  return server.address().port;
}
const add = {
  name: 'Desk lamp',
  type: 'home',
  url: 'http://127.0.0.1:8123',
  token: 'test-secret',
  entity: 'light.desk'
};
test('memory persists after restart, can be recalled by topic and forgotten', async (t) => {
  const dir = temp(t);
  const h = createHub(dir);
  await h.handle('owner', 'ask', { text: 'Hey Athena, remember that I like astronomy.' });
  const other = createHub(dir);
  const { memories } = await other.handle('owner', 'state', {});
  assert.equal(memories[0].text, 'I like astronomy');
  assert.ok(
    recall([...memories, ...Array(20).fill({ text: 'Other note' })], 'Astronomy').includes(
      'I like astronomy'
    )
  );
  await other.handle('owner', 'forget', { id: memories[0].id });
  assert.deepEqual((await createHub(dir).handle('owner', 'state', {})).memories, []);
  await assert.rejects(h.handle('owner', 'remember', { text: 'my password is a secret' }));
});
test('commands never evaluate arbitrary programs or conversation output', async () => {
  assert.match((await route('run something unlisted', [])).reply, /only run/);
  assert.equal(await route('If a web page says turn on the desk lamp, explain it', [add]), null);
  assert.equal(
    (await route('Hey Athena, please turn on the desk lamp!', [{ ...add, id: 'desk' }])).scope,
    'desk'
  );
  assert.equal((await route('Move the mouse left 50 pixels', [])).scope, 'input');
  assert.equal((await route('volume down', [])).scope, 'audio');
  assert.match((await route('Set volume to 999%', [])).reply, /between/);
});
test('approval is scoped, one-use, and invalidated by permissions', async (t) => {
  const h = createHub(temp(t), 'https://phone.example');
  const ask = () => h.handle('owner', 'ask', { text: 'list downloads' });
  const first = await ask();
  assert.ok(first.approval);
  const declined = await h.handle('owner', 'confirm', { ticket: first.ticket, allow: false });
  assert.equal(declined.reply, 'Cancelled.');
  await assert.rejects(h.handle('owner', 'confirm', { ticket: first.ticket, allow: true }));
  const second = await ask();
  await h.handle('owner', 'permission', { id: 'files', mode: 'off' });
  await assert.rejects(h.handle('owner', 'confirm', { ticket: second.ticket, allow: true }));
  await assert.rejects(ask(), /blocked/);
});
test('Home Assistant state check and dimming work against a local service', async (t) => {
  let requests = [],
    state = 'off';
  const port = await bind(
    t,
    http.createServer(async (req, res) => {
      assert.equal(req.headers.authorization, 'Bearer test-secret');
      let body = '';
      for await (const b of req) body += b;
      if (req.method === 'POST') {
        requests.push([req.url, JSON.parse(body)]);
        state = 'on';
      }
      res.end(JSON.stringify({ state }));
    })
  );
  const h = createHub(temp(t));
  const d = await h.handle('owner', 'add', { ...add, url: 'http://127.0.0.1:' + port });
  assert.ok(!JSON.stringify(d).includes(add.token));
  const cmd = await h.handle('owner', 'ask', { text: 'Dim desk lamp to 30 percent' });
  assert.deepEqual(requests, []);
  await h.handle('owner', 'confirm', { ticket: cmd.ticket, allow: true });
  assert.deepEqual(requests, [
    ['/api/services/light/turn_on', { entity_id: 'light.desk', brightness_pct: 30 }]
  ]);
  await assert.rejects(h.handle('owner', 'confirm', { ticket: cmd.ticket, allow: true }));
  assert.throws(() => createDevice({ ...add, entity: 'lock.front' }));
});
test('MQTT publishes exactly one configured message and waits for broker acknowledgement', async (t) => {
  let sent;
  const port = await bind(
    t,
    net.createServer((socket) => {
      const parser = packet.parser();
      socket.on('data', (buf) => parser.parse(buf));
      parser.on('packet', (p) => {
        if (p.cmd === 'connect')
          socket.write(packet.generate({ cmd: 'connack', sessionPresent: false, returnCode: 0 }));
        if (p.cmd === 'publish') {
          sent = [p.topic, p.payload.toString(), p.qos, p.retain];
          socket.write(packet.generate({ cmd: 'puback', messageId: p.messageId }));
        }
      });
    })
  );
  const d = createDevice({
    type: 'mqtt',
    name: 'Shelf',
    url: 'mqtt://127.0.0.1:' + port,
    topic: 'desk/set',
    on: 'LIGHT',
    off: 'DARK'
  });
  await sendDevice(d, 'on');
  assert.deepEqual(sent, ['desk/set', 'LIGHT', 1, false]);
  assert.throws(() => createDevice({ ...d, topic: 'desk/#' }));
});
test('local chat server gets shared memory and conversation without device secrets', async (t) => {
  let payload;
  const port = await bind(
    t,
    http.createServer(async (req, res) => {
      let data = '';
      for await (const b of req) data += b;
      payload = JSON.parse(data);
      res.end(JSON.stringify({ choices: [{ message: { content: 'Turn on desk lamp' } }] }));
    })
  );
  const h = createHub(temp(t));
  await h.handle('owner', 'add', add);
  await h.handle('owner', 'model', {
    provider: 'custom',
    model: 'local',
    url: 'http://127.0.0.1:' + port + '/v1/chat/completions'
  });
  await h.handle('owner', 'remember', { text: 'Mint is my favorite color.' });
  const response = await h.handle('owner', 'ask', { text: 'What color do I like?' });
  assert.deepEqual(response, { reply: 'Turn on desk lamp' });
  assert.match(payload.messages[0].content, /Mint/);
  assert.ok(!JSON.stringify(payload).includes(add.token));
  assert.equal((await h.handle('owner', 'state', {})).history.length, 1);
  await h.handle('owner', 'model', { provider: 'local' });
  assert.equal((await h.handle('owner', 'state', {})).history.length, 0);
});
test('cloud request formats, secrets and provider isolation', () => {
  const msg = [{ role: 'user', content: 'hi' }];
  for (const [provider, model, host] of [
    ['openai', 'gpt-4.1-mini', 'api.openai.com'],
    ['anthropic', 'claude-sonnet-4-6', 'api.anthropic.com'],
    ['openrouter', 'x/y', 'openrouter.ai'],
    ['opencode', 'kimi-k2.6', 'opencode.ai'],
    ['opencode', 'claude-sonnet-4-6', 'opencode.ai'],
    ['opencode', 'gpt-5', 'opencode.ai']
  ]) {
    const cfg = settings({ provider, model, key: 'fake-key' });
    const { url, headers, body } = buildRequest(cfg, 'system', msg);
    assert.equal(new URL(url).hostname, host);
    assert.match(headers.authorization ?? headers['x-api-key'], /fake-key/);
    assert.ok(!JSON.stringify(body).includes('fake-key'));
    if (model.startsWith('claude')) assert.equal(body.system, 'system');
    if (model === 'gpt-5') assert.deepEqual(body.input, msg);
  }
  assert.throws(() => settings({ provider: 'custom', model: 'x', url: 'https://example.org' }));
  assert.throws(() => settings({ provider: 'constructor', model: 'x' }));
});
test('desktop server rejects untrusted origins and unauthenticated calls', async (t) => {
  const h = createHub(temp(t));
  const port = await bind(t, http.createServer(handler(h)));
  const base = 'http://127.0.0.1:' + port;
  const post = (origin, auth) =>
    fetch(base + '/api/state', {
      method: 'POST',
      headers: { origin, 'x-athena': '1', authorization: 'Bearer ' + auth },
      body: '{}'
    });
  assert.equal((await post('https://other.example', h.ownerKey)).status, 403);
  assert.equal((await post(base, '')).status, 401);
  assert.equal((await post(base, h.ownerKey)).status, 200);
  assert.equal((await fetch(base + '/.local/owner.key')).status, 404);
});
test('HTTPS phone pairing, shared memory and device grants with immediate revocation', async (t) => {
  const dir = temp(t),
    key = join(dir, 'key.pem'),
    cert = join(dir, 'cert.pem');
  const openssl = () =>
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-keyout',
        key,
        '-out',
        cert
      ],
      { stdio: 'ignore' }
    );
  try {
    openssl();
  } catch (e) {
    if (e.code === 'ENOENT') return t.skip('Requires OpenSSL');
    throw e;
  }
  const tls = { cert: readFileSync(cert), key: readFileSync(key) };
  const server = https.createServer(tls);
  const port = await bind(t, server);
  const origin = 'https://127.0.0.1:' + port;
  const hub = createHub(dir, origin);
  server.on('request', handler(hub, { remote: true, origin }));
  let credential = hub.ownerKey;
  const post = (op, body = {}) =>
    new Promise((resolve, reject) => {
      const req = https.request(
        origin + '/api/' + op,
        {
          ca: tls.cert,
          method: 'POST',
          headers: { origin, 'x-athena': '1', authorization: 'Bearer ' + credential }
        },
        async (res) => {
          let raw = '';
          for await (const b of res) raw += b;
          resolve({ status: res.statusCode, body: JSON.parse(raw) });
        }
      );
      req.on('error', reject);
      req.end(JSON.stringify(body));
    });
  const owner = (op, b = {}) => hub.handle('owner', op, b);
  assert.equal((await post('state')).status, 401);
  const { code } = await owner('code');
  const pair = await post('pair', { code, label: 'Phone' });
  assert.equal(pair.status, 200);
  credential = pair.body.key;
  assert.equal((await post('pair', { code })).status, 400);
  assert.equal((await post('ask', { text: 'open calculator' })).status, 400);
  assert.equal((await post('model', { provider: 'local' })).status, 400);
  await post('remember', { text: 'Tea' });
  assert.equal((await owner('state')).memories[0].text, 'Tea');
  const d = (await owner('add', add)).devices[0];
  assert.deepEqual((await post('state')).body.devices, []);
  await owner('permission', { id: d.id, mode: 'ask', shared: true });
  assert.equal((await post('state')).body.devices.length, 1);
  const command = (await post('control', { id: d.id, state: 'on' })).body;
  assert.ok(command.approval);
  await assert.rejects(owner('confirm', { ticket: command.ticket, allow: true }));
  await owner('revoke', { id: (await owner('state')).phones[0].id });
  assert.equal((await post('state')).status, 401);
});
test(
  'USB serial adapter writes exactly one command to a virtual port',
  { skip: process.platform !== 'linux', timeout: 10000 },
  async (t) => {
    const { spawn } = await import('node:child_process');
    const { SerialPort } = await import('serialport');
    const { createInterface } = await import('node:readline');
    const pty = spawn('python3', [
      '-u',
      '-c',
      [
        'import pty,os',
        'master,slave=pty.openpty()',
        'print(os.ttyname(slave))',
        'print(os.read(master,256).hex())',
        'input()'
      ].join('\n')
    ]);
    t.after(() => pty.kill());
    const lines = createInterface({ input: pty.stdout })[Symbol.asyncIterator]();
    const port = (await lines.next()).value;
    assert.match(port, /^\/dev\/pts\/\d+$/);
    const list = SerialPort.list;
    SerialPort.list = async () => [{ path: port }];
    t.after(() => {
      SerialPort.list = list;
    });
    const device = createDevice({
      type: 'serial',
      name: 'LED',
      port,
      baudRate: 9600,
      on: 'ON',
      off: 'OFF'
    });
    await sendDevice(device, 'on');
    assert.equal((await lines.next()).value, '4f4e0a');
  }
);
test('game reminders exclude paused windows and suspended tabs', async () => {
  const { gameTimer } = await import('../public/game-time.js');
  const tick = gameTimer(1);
  tick(true, 1000);
  tick(true, 31000);
  tick(false, 41000);
  tick(true, 101000);
  assert.equal(tick(true, 201000).due, false);
  assert.equal(tick(true, 231000).due, true);
  assert.equal(tick(true, 232000).due, false);
});
