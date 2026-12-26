import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverEntities, validateHaUrl } from '../src/ha.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('HA discovery: filters domains, sorts, caps and validates errors', async () => {
  assert.equal(validateHaUrl('http://192.168.1.10:8123/'), 'http://192.168.1.10:8123');
  assert.equal(validateHaUrl('https://ha.example.com/sub/'), 'https://ha.example.com/sub');
  assert.throws(() => validateHaUrl(''), /Enter your Home Assistant URL/);
  assert.throws(() => validateHaUrl('ftp://x'), /http\(s\)/);
  assert.throws(() => validateHaUrl('http://user:pass@ha.local:8123'), /without credentials/);
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    return new Response(
      JSON.stringify([
        { entity_id: 'light.desk', attributes: { friendly_name: 'Desk lamp' }, state: 'on' },
        { entity_id: 'switch.kettle', attributes: { friendly_name: 'Kettle' }, state: 'off' },
        { entity_id: 'sensor.temp', attributes: { friendly_name: 'Temp' }, state: '21' },
        { entity_id: 'climate.home', attributes: {}, state: 'heat' },
        { entity_id: 'input_boolean.away', attributes: {}, state: 'off' }
      ]),
      { status: 200 }
    );
  };
  const out = await discoverEntities({ url: 'http://192.168.1.10:8123/', token: 'tok', fetchImpl });
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((e) => e.name), ['Desk lamp', 'input_boolean.away', 'Kettle']);
  assert.deepEqual(out.find((e) => e.entity_id === 'light.desk'), { entity_id: 'light.desk', name: 'Desk lamp', domain: 'light', state: 'on' });
  assert.equal(calls[0].url, 'http://192.168.1.10:8123/api/states');
  assert.equal(calls[0].opts.headers.authorization, 'Bearer tok');
  assert.equal(calls[0].opts.redirect, 'error');
  assert.ok(!JSON.stringify(out).includes('tok'));
  await assert.rejects(() => discoverEntities({ url: 'http://ha:8123', token: '', fetchImpl }), /token/);
  await assert.rejects(
    () => discoverEntities({ url: 'http://ha:8123', token: 'x', fetchImpl: async () => new Response('no', { status: 401 }) }),
    /returned 401/
  );
  await assert.rejects(
    () => discoverEntities({ url: 'http://ha:8123', token: 'x', fetchImpl: async () => new Response('not json', { status: 200 }) }),
    /invalid JSON/
  );
  await assert.rejects(
    () => discoverEntities({ url: 'http://ha:8123', token: 'x', fetchImpl: async () => { throw new Error('down'); } }),
    /Could not reach/
  );
});

test('HA discovery through hub: owner op returns entities and validates input', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-ha-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ entity_id: 'light.desk', attributes: { friendly_name: 'Desk lamp' }, state: 'off' }]));
  const res = await hub.handle('owner', 'ha', { action: 'discover', url: 'http://ha.local:8123', token: 'secret' });
  assert.equal(res.entities.length, 1);
  assert.equal(res.entities[0].name, 'Desk lamp');
  assert.ok(!JSON.stringify(res).includes('secret'));
  await assert.rejects(() => hub.handle('owner', 'ha', { action: 'discover', url: 'http://ha.local:8123', token: '' }), /token/);
  await assert.rejects(() => hub.handle('owner', 'ha', { action: 'bogus' }), /Unknown ha action/);
});
