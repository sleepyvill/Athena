import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from 'node:http';
import { createAlways } from '../src/always.js';
import { createScenes } from '../src/scenes.js';
import { createHub } from '../src/hub.js';
import { handler } from '../src/server.js';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-vision-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('each client has two expiring views and stop invalidates unfinished inference', async () => {
  const scenes = createScenes(async (value) => value, 50);
  const first = scenes.sample('owner', 'camera', 'first');
  const second = scenes.sample('owner', 'camera', 'last');
  await Promise.all([
    first,
    second,
    scenes.sample('owner', 'screen', 'desktop'),
    scenes.sample('phone', 'screen', 'mobile')
  ]);
  assert.deepEqual(scenes.latest('owner'), { camera: 'last', screen: 'desktop' });
  const job = scenes.sample('owner', 'screen', 'late');
  scenes.clear('owner', 'screen');
  assert.equal(await job, '');
  assert.deepEqual(scenes.latest('owner'), { camera: 'last' });
  assert.deepEqual(scenes.latest('phone'), { screen: 'mobile' });
  await sleep(70);
  assert.deepEqual(scenes.latest('owner'), {});
  assert.deepEqual(scenes.latest('phone'), {});
});

function helper() {
  const proc = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {
      this.killed = true;
    },
    send(obj) {
      this.stdout.write(JSON.stringify(obj) + '\n');
    },
    state(source, state, token) {
      this.send({ event: 'status', source, state, token });
    },
    frame(source) {
      this.send({ event: 'frame', source, jpeg: Buffer.from('fixture').toString('base64') });
    }
  });
  return proc;
}
test('desktop sharing waits for both grants, restores privately, and forgets on stop', async (t) => {
  const directory = temp(t);
  let proc;
  const desktop = createAlways({
    directory,
    startHelper: () => (proc = helper()),
    analyze: async (_, source) => source + ' image'
  });
  assert(!desktop.start(true).running);
  assert(!proc);
  desktop.start();
  proc.state('screen', 'on', 'private-grant');
  assert(!desktop.status().remembered);
  proc.frame('camera');
  proc.frame('screen');
  await sleep(0);
  assert.deepEqual(desktop.current(), { screen: 'screen image' });
  proc.state('camera', 'on');
  proc.frame('camera');
  await sleep(0);
  assert.deepEqual(desktop.current(), { screen: 'screen image', camera: 'camera image' });
  assert(desktop.status().remembered);
  assert(!JSON.stringify(desktop.status()).includes('private-grant'));
  if (process.platform !== 'win32')
    assert.equal(statSync(join(directory, 'desktop-vision.json')).mode & 0o777, 0o600);
  desktop.stop(true);
  assert(proc.killed);
  const old = proc;
  assert(desktop.start(true).running);
  assert.equal(JSON.parse(proc.stdin.read()).token, 'private-grant');
  old.emit('exit');
  proc.state('camera', 'on');
  proc.state('screen', 'on', 'rotated');
  assert(desktop.status().remembered);
  proc.frame('camera');
  proc.send({ event: 'stop' });
  await sleep(0);
  assert(proc.killed);
  assert(!desktop.status().remembered);
  assert.deepEqual(desktop.current(), {});
  assert(!desktop.start(true).running);
});
test('a revoked source clears its caption, cancels resume and leaves the other source usable', async (t) => {
  const proc = helper();
  const desktop = createAlways({
    directory: temp(t),
    startHelper: () => proc,
    analyze: async (_, source) => source
  });
  desktop.start();
  for (const source of ['screen', 'camera']) {
    proc.state(source, 'on');
    proc.frame(source);
  }
  await sleep(0);
  assert(desktop.status().remembered);
  proc.state('screen', 'ended');
  assert(!desktop.status().remembered);
  assert.deepEqual(desktop.current(), { camera: 'camera' });
  proc.emit('exit');
  assert(!desktop.status().running);
  assert.deepEqual(desktop.current(), {});
});

test('only the local owner controls PC capture, and phone asks never use desktop vision', async (t) => {
  const hub = createHub(temp(t), 'https://phone.example');
  let proc;
  const analyze = async (raw, source) => source + ' ' + raw;
  const desktopCapture = createAlways({
    directory: temp(t),
    startHelper: () => (proc = helper()),
    analyze
  });
  async function client(remote) {
    const server = createServer(handler(hub, { desktopCapture, remote, analyze }));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const address = 'http://127.0.0.1:' + server.address().port;
    const key = remote
      ? hub.pair((await hub.handle('owner', 'code', {})).code, 'Test').key
      : hub.ownerKey;
    return async (op, body = {}, status = 200) => {
      const response = await fetch(address + '/api/' + op, {
        method: 'POST',
        headers: { Origin: address, 'X-Athena': '1', Authorization: 'Bearer ' + key },
        body: typeof body === 'string' ? body : JSON.stringify(body)
      });
      assert.equal(response.status, status, op);
      return response.json();
    };
  }
  const owner = await client(false);
  const phone = await client(true);
  await phone('always', { enabled: true }, 400);
  assert(!proc);
  await owner('vision?source=camera', 'one');
  await owner('vision?source=screen', 'two');
  await owner('blind', { source: 'screen' });
  assert.equal((await owner('ask', { text: 'What is on camera?' })).reply, 'camera one');
  assert.match((await owner('ask', { text: 'What is on my screen?' })).reply, /current view/);
  const state = await owner('state');
  await owner('always', { enabled: true });
  proc.state('screen', 'on', 'hidden');
  proc.frame('screen');
  await sleep(0);
  const poll = await owner('state', { rev: state.rev });
  assert(poll.same);
  assert.equal(poll.desktopVision.captions.screen, 'screen fixture');
  assert(!('desktopVision' in (await phone('state'))));
  const ask = { text: 'What do you see?', observations: { screen: 'forged' } };
  assert.match((await owner('ask', ask)).reply, /screen fixture/);
  assert.match((await phone('ask', ask)).reply, /Share your/);
  await phone('vision?source=camera', 'mobile');
  assert.match((await phone('ask', ask)).reply, /camera mobile/);
  await phone('always', { enabled: false }, 400);
  assert(desktopCapture.status().running);
  await owner('always', { enabled: false });
  assert.match((await owner('ask', ask)).reply, /Share your/);
});
