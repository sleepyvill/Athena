import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroups, normalizeGroup } from '../src/groups.js';
import { createHub } from '../src/hub.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('groups store: normalize, add, resolve, cap, remove', () => {
  const db = {};
  let saves = 0;
  const g = createGroups({ db, save: () => saves++, clock: () => new Date(1000) });
  assert.equal(normalizeGroup('  Living Room!  '), 'living room');
  const a = g.add({ name: 'Living Room', deviceIds: ['d1', 'd2'] });
  assert.equal(a.deviceIds.length, 2);
  assert.equal(g.resolve('living room').id, a.id);
  assert.throws(() => g.add({ name: 'living room', deviceIds: ['d3'] }), /already exists/);
  assert.throws(() => g.add({ name: 'x', deviceIds: [] }), /at least one device/);
  assert.throws(() => g.add({ name: 'y', deviceIds: Array.from({ length: 11 }, (_, i) => 'd' + i) }), /up to 10/);
  assert.equal(g.removeByName('Living Room'), true);
  assert.equal(g.list().length, 0);
  assert.ok(saves > 0);
});

test('groups through hub: create via voice/op, atomic group command, permissions', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-groups-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls++;
    if (String(url).includes('/api/services/')) return Response.json({});
    return Response.json({ entity_id: 'x', state: 'off' });
  });
  const hub = createHub(dir);
  for (const [name, entity] of [['Desk lamp', 'light.desk'], ['Floor lamp', 'light.floor']]) {
    await hub.handle('owner', 'add', { name, type: 'home', url: 'http://ha.local:8123', token: 't', entity });
  }
  const made = await hub.handle('owner', 'ask', { text: 'create group office with desk lamp and floor lamp' });
  assert.match(made.reply, /Group “office”/);
  let state = await hub.handle('owner', 'state', {});
  assert.equal(state.groups.length, 1);
  const group = state.groups[0];
  assert.equal(group.deviceIds.length, 2);
  // duplicate device name conflict: group name same as device rejected
  const conflict = await hub.handle('owner', 'ask', { text: 'create group desk lamp with desk lamp' });
  assert.match(conflict.reply, /already|conflict|device/i);
  // group command with ask permissions returns one ticket
  const asked = await hub.handle('owner', 'ask', { text: 'turn off office' });
  assert.equal(asked.approval, true);
  assert.match(asked.reply, /office/i);
  const done = await hub.handle('owner', 'confirm', { ticket: asked.ticket, allow: true });
  assert.match(done.reply, /^Done: turn off Desk lamp, turn off Floor lamp\./);
  assert.ok(calls >= 6);
  // one blocked device blocks whole group before ticket
  const floor = state.devices.find((d) => d.name === 'Floor lamp');
  await hub.handle('owner', 'permission', { id: floor.id, mode: 'off' });
  const blocked = await hub.handle('owner', 'ask', { text: 'turn on office' });
  assert.match(blocked.reply, /^Nothing was changed: Access is blocked/);
  assert.equal(blocked.ticket, undefined);
  // remove group via op
  const after = await hub.handle('owner', 'groups', { action: 'remove', id: group.id });
  assert.equal(after.groups.length, 0);
});

test('device group dimension by voice maps brightness', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-groups-b-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ entity_id: 'x', state: 'on' }));
  const hub = createHub(dir);
  await hub.handle('owner', 'add', { name: 'Desk lamp', type: 'home', url: 'http://ha.local:8123', token: 't', entity: 'light.desk' });
  const made = await hub.handle('owner', 'ask', { text: 'create group desk lights with desk lamp' });
  assert.match(made.reply, /Group “desk lights”/);
  await assert.rejects(() => hub.handle('owner', 'groups', { action: 'add', name: '', deviceIds: [] }), /name|at least/i);
  const ticket = await hub.handle('owner', 'ask', { text: 'dim desk lights to 40 percent' });
  assert.equal(ticket.approval, true);
  assert.match(ticket.reply, /desk lights/i);
});

test('groups store update: dedupe, bounds, unknown group', () => {
  const db = {};
  let saves = 0;
  const g = createGroups({ db, save: () => saves++, clock: () => new Date(1000) });
  const item = g.add({ name: 'Office', deviceIds: ['d1', 'd2'] });
  const before = saves;
  const updated = g.update(item.id, { deviceIds: ['d2', 'd3', 'd3'] });
  assert.deepEqual(updated.deviceIds, ['d2', 'd3']);
  assert.ok(saves > before);
  assert.throws(() => g.update(item.id, { deviceIds: [] }), /at least one device/);
  assert.throws(() => g.update(item.id, { deviceIds: Array.from({ length: 11 }, (_, i) => 'd' + i) }), /up to 10/);
  assert.throws(() => g.update('missing', { deviceIds: ['d1'] }), /Group not found/);
  assert.equal(g.resolve('office').deviceIds.length, 2);
});

test('groups update through hub validates visible devices and persists', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-groups-upd-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ entity_id: 'x', state: 'on' }));
  const hub = createHub(dir);
  for (const [name, entity] of [
    ['Desk lamp', 'light.desk'],
    ['Floor lamp', 'light.floor'],
    ['Kettle', 'switch.kettle']
  ]) {
    await hub.handle('owner', 'add', { name, type: 'home', url: 'http://ha.local:8123', token: 't', entity });
  }
  let state = await hub.handle('owner', 'state', {});
  const [desk, floor, kettle] = state.devices;
  const created = await hub.handle('owner', 'groups', {
    action: 'add',
    name: 'Office',
    deviceIds: [desk.id, floor.id]
  });
  const groupId = created.group.id;
  const updated = await hub.handle('owner', 'groups', {
    action: 'update',
    id: groupId,
    deviceIds: [floor.id, kettle.id]
  });
  assert.deepEqual(updated.group.deviceIds, [floor.id, kettle.id]);
  state = await hub.handle('owner', 'state', {});
  assert.deepEqual(
    state.groups.find((g) => g.id === groupId).deviceIds,
    [floor.id, kettle.id]
  );
  await assert.rejects(
    () => hub.handle('owner', 'groups', { action: 'update', id: groupId, deviceIds: [] }),
    /Unknown device for this group/
  );
  await assert.rejects(
    () => hub.handle('owner', 'groups', { action: 'update', id: groupId, deviceIds: ['nope'] }),
    /Unknown device for this group/
  );
  await assert.rejects(
    () => hub.handle('owner', 'groups', { action: 'update', id: 'missing', deviceIds: [desk.id] }),
    /Group not found/
  );
  const stateAfter = await hub.handle('owner', 'state', {});
  assert.deepEqual(
    stateAfter.groups.find((g) => g.id === groupId).deviceIds,
    [floor.id, kettle.id]
  );
});
