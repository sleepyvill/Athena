import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handler } from '../src/server.js';
import { createHub } from '../src/hub.js';

async function postPair(base, code) {
  const res = await fetch(base + '/api/pair', {
    method: 'POST',
    headers: { origin: base, 'x-athena': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ code, label: 'Test phone' })
  });
  return { status: res.status, body: await res.json() };
}

test('remote pairing throttles failures per client and resets after a successful pair', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-pair-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  const server = createServer(handler(hub, { remote: true }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;

  for (let i = 0; i < 3; i++) {
    const bad = await postPair(base, '00000000');
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /Invalid or expired code/);
  }
  const { code } = await hub.handle('owner', 'code', {});
  const ok = await postPair(base, code);
  assert.equal(ok.status, 200);
  assert.equal(typeof ok.body.key, 'string');

  for (let i = 0; i < 9; i++) {
    const bad = await postPair(base, '00000000');
    assert.equal(bad.status, 400, 'attempt ' + (i + 1) + ' should still be 400');
  }
  const tenth = await postPair(base, '00000000');
  assert.equal(tenth.status, 400);
  const blocked = await postPair(base, '00000000');
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Too many pairing attempts/);

  const stateRes = await fetch(base + '/api/state', {
    method: 'POST',
    headers: { origin: base, 'x-athena': '1', 'content-type': 'application/json' },
    body: '{}'
  });
  assert.equal(stateRes.status, 401);
});
