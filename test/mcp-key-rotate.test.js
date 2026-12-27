import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handler } from '../src/server.js';
import { createHub } from '../src/hub.js';

test('MCP key rotation rewrites the key file atomically, updates hub.mcpKey and invalidates the old bearer', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-mcprotate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir, 'https://phone.example');
  const keyFile = join(dir, 'mcp.key');
  const oldKey = readFileSync(keyFile, 'utf8').trim();
  assert.equal(hub.mcpKey, oldKey);
  assert.match(oldKey, /^[0-9a-f]{64}$/);

  const rotated = await hub.handle('owner', 'mcpKey', { action: 'rotate' });
  assert.equal(rotated.rotated, true);
  assert.match(rotated.key, /^[0-9a-f]{64}$/);
  assert.notEqual(rotated.key, oldKey);
  assert.equal(hub.mcpKey, rotated.key);
  assert.equal(readFileSync(keyFile, 'utf8').trim(), rotated.key);
  assert.equal(statSync(keyFile).mode & 0o777, 0o600);

  const server = createServer(handler(hub));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const rpc = (key) =>
    fetch(base + '/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    });
  const oldRes = await rpc(oldKey);
  assert.equal(oldRes.status, 401);
  const newRes = await rpc(rotated.key);
  assert.equal(newRes.status, 200);
  const body = await newRes.json();
  assert.ok(body.result.tools.some((tool) => tool.name === 'athena_diagnostics'));

  await assert.rejects(() => hub.handle('owner', 'mcpKey', { action: 'nope' }), /Unknown MCP key action/);
  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  await assert.rejects(() => hub.handle(phone, 'mcpKey', { action: 'rotate' }), /host PC/);
});
