import test from 'node:test';
import assert from 'node:assert/strict';
import { askHost, buildAskRequest } from '../src/askcli.js';
import { createHub } from '../src/hub.js';
import { handler } from '../src/server.js';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function runAsync(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.once('error', reject);
    child.once('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('ask CLI helpers: payload validation and reply/approval/confirm/error flows', async () => {
  assert.deepEqual(buildAskRequest('  hi  '), { text: 'hi', voice: false });
  assert.throws(() => buildAskRequest('   '), /Ask a question/);
  assert.throws(() => buildAskRequest('x'.repeat(1501)), /1,500/);
  const key = 'a'.repeat(64);
  const seen = [];
  const fake = (responses) => async (url, opts) => {
    seen.push({ path: new URL(url).pathname, body: JSON.parse(opts.body), headers: opts.headers });
    const r = responses.shift();
    return Response.json(r, { status: r.status || 200 });
  };
  const reply = await askHost({ text: 'what time is it', key, fetchImpl: fake([{ reply: "It's noon." }]) });
  assert.deepEqual({ kind: reply.kind, reply: reply.reply, exitCode: reply.exitCode }, { kind: 'reply', reply: "It's noon.", exitCode: 0 });
  assert.equal(seen[0].headers.Authorization, 'Bearer ' + key);
  const approval = await askHost({ text: 'set volume to 30', key, fetchImpl: fake([{ approval: true, ticket: 't1', reply: 'set volume to 30%' }]) });
  assert.equal(approval.kind, 'approval');
  assert.equal(approval.exitCode, 3);
  assert.match(approval.message, /Approval required/);
  const confirmed = await askHost({ text: 'set volume to 30', allow: true, key, fetchImpl: fake([{ approval: true, ticket: 't1', reply: 'set volume' }, { reply: 'Done.' }]) });
  assert.equal(confirmed.kind, 'confirmed');
  assert.equal(confirmed.reply, 'Done.');
  const err = await askHost({ text: 'x', key, fetchImpl: fake([{ error: 'nope', status: 400 }]) });
  assert.equal(err.kind, 'error');
  assert.equal(err.exitCode, 1);
  await assert.rejects(() => askHost({ text: 'x', key: 'bad' }), /owner key/);
});

test('ask CLI script works end-to-end against a real host server', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-ask-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const hub = createHub(dir);
  const server = createServer(handler(hub));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const env = { ...process.env, ATHENA_URL: url, ATHENA_LOCAL_DIR: dir };
  const ok = await runAsync('scripts/ask.js', ['what time is it'], env);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /It's/);
  const json = await runAsync('scripts/ask.js', ['--json', 'what time is it'], env);
  assert.equal(JSON.parse(json.stdout).kind, 'reply');
  const approval = await runAsync('scripts/ask.js', ['set volume to 30'], env);
  assert.equal(approval.status, 3);
  assert.match(approval.stdout, /Approval required/);
  const missing = spawnSync(process.execPath, ['scripts/ask.js', 'hi'], {
    cwd: process.cwd(),
    env: { ...process.env, ATHENA_LOCAL_DIR: join(dir, 'nope') },
    encoding: 'utf8'
  });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /owner key not found/);
});
