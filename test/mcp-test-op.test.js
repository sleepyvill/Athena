import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';

test('hub mcpClient test action reports tools without saving a server', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-mcptest-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const body = JSON.parse(init.body || '{}');
    if (body.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: body.id, result: {} });
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    return Response.json({
      jsonrpc: '2.0',
      id: body.id,
      result: { tools: [{ name: 'lookup', description: 'Find telescope', inputSchema: { type: 'object' } }] }
    });
  });
  const hub = createHub(dir);
  const result = await hub.handle('owner', 'mcpClient', {
    action: 'test',
    url: 'http://127.0.0.1:4444/mcp',
    token: 'test-token'
  });
  assert.equal(result.ok, true);
  assert.equal(result.toolCount, 1);
  assert.deepEqual(result.tools, ['lookup']);
  const state = await hub.handle('owner', 'state', {});
  assert.equal(state.mcpServers.length, 0);
  await assert.rejects(
    () => hub.handle('owner', 'mcpClient', { action: 'test', url: 'http://example.com/mcp' }),
    /localhost/
  );
  await assert.rejects(
    () => hub.handle('owner', 'mcpClient', { action: 'test', url: 'not a url' }),
    /valid URL/
  );
});
