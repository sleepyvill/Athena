import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';
import { settings, buildRequest, providerKey } from '../src/providers.js';
import { go, goModels, goAccess, GoLimit } from '../src/opencode-go.js';

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'athena-go-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('Go uses a fixed origin and its own route for all model families', () => {
  for (const model of ['kimi-k3', 'claude-haiku-5-5', 'gpt-6-luna']) {
    const cfg = settings({
      provider: 'opencode-go',
      key: 'fake-go-credential',
      model: 'opencode-go/' + model
    });
    const req = buildRequest({ ...cfg, url: 'https://untrusted.invalid' }, 'prompt', [
      { role: 'user', content: 'hello' }
    ]);
    assert.equal(req.url, 'https://opencode.ai/inference/go/openai/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer fake-go-credential');
    assert.match(req.headers['user-agent'], /^Athena\//);
    assert.equal(req.headers['x-opencode-session'], cfg.session);
    assert.equal(req.body.model, model);
    assert.equal(req.body.messages[0].content, 'prompt');
    assert(!JSON.stringify(req.body).includes('fake-go-credential'));
  }
  assert.throws(
    () => settings({ provider: 'opencode-go', model: 'opencode/wrong', key: 'test' }),
    /chat model ID/
  );
  const zen = buildRequest(settings({ provider: 'opencode', model: 'kimi-k3', key: 'zen' }), '', []);
  assert(!zen.url.includes('/go/'));
  assert(!zen.headers['x-opencode-session']);
});
test('Go key precedence and provider isolation', (t) => {
  const vars = ['OPENCODE_API_KEY', 'OPENCODE_GO_API_KEY'];
  for (const name of vars) {
    const value = process.env[name];
    t.after(() => {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
    delete process.env[name];
  }
  const input = { provider: 'opencode-go' };
  assert.throws(() => settings(input, { provider: 'opencode', key: 'zen-only' }), /API key/);
  process.env.OPENCODE_API_KEY = 'shared';
  assert.equal(providerKey(settings(input)), 'shared');
  process.env.OPENCODE_GO_API_KEY = 'go-only';
  assert.equal(providerKey(settings(input)), 'go-only');
  assert.equal(providerKey(settings({ ...input, key: 'user' })), 'user');
  assert.equal(providerKey({ provider: 'opencode' }), 'shared');
});
test('Go catalog and access check exclude non-chat models and send no conversation', async (t) => {
  const h = createHub(profile(t), 'https://phone.example');
  const phone = h.authenticate(h.pair((await h.handle('owner', 'code', {})).code, 'Test').key, true);
  await assert.rejects(h.handle(phone, 'go-access', { key: 'test' }), /host PC/);
  await assert.rejects(h.handle(phone, 'go-models', {}), /host PC/);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, ...options });
    return url.endsWith('/models')
      ? Response.json({
          data: [
            { id: 'glm-5.4', type: 'chat', name: 'GLM' },
            { id: 'jev-1', type: 'decision' },
            { id: 'x', type: 'embedding' }
          ]
        })
      : Response.json({ usage: { weekly: { status: 'rate-limited' } } });
  });
  const before = await h.handle('owner', 'state', {});
  assert.deepEqual(await goModels(), { models: [{ id: 'glm-5.4', name: 'GLM' }] });
  assert.deepEqual(await h.handle('owner', 'go-access', { key: 'sample' }), { limited: true });
  assert.deepEqual(await h.handle('owner', 'state', {}), before);
  assert.equal(requests[0].headers.authorization, undefined);
  assert.equal(requests[1].headers.authorization, 'Bearer sample');
  assert.equal(requests[1].url, 'https://opencode.ai/inference/go/v1/usage');
  assert(requests.every((r) => !r.body && r.redirect === 'error'));
});
test('Go session survives restart, same-provider changes and is replaced on clear', async (t) => {
  const dir = profile(t);
  let h = createHub(dir);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push({ url, ...opts });
    return Response.json({
      choices: [{ message: { content: '<think>scratch</think>Done.', reasoning_content: 'private' } }]
    });
  });
  const owner = (op, body = {}) => h.handle('owner', op, body);
  const state = await owner('model', { provider: 'opencode-go', key: 'demo-go-key' });
  assert(!JSON.stringify(state).includes('demo-go-key'));
  assert.equal(state.config.model, go.model);
  const ask = () =>
    owner('ask', { text: 'Explain a queue.', observations: { camera: 'private camera view' } });
  assert.equal((await ask()).reply, 'Done.');
  h = createHub(dir);
  await owner('model', { provider: 'opencode-go', model: 'kimi-k3' });
  await ask();
  await owner('clear');
  await ask();
  const ids = requests.map((r) => r.headers['x-opencode-session']);
  assert(ids[0] && ids[0] === ids[1] && ids[0] !== ids[2]);
  assert(
    requests.every(
      (r) => r.headers.authorization === 'Bearer demo-go-key' && !r.body.includes('private camera view')
    )
  );
  assert.equal(JSON.parse(requests[2].body).messages.length, 2);
});
test('auth and limit errors are actionable and never replayed to another service', async (t) => {
  let count = 0,
    status = 401;
  t.mock.method(globalThis, 'fetch', async () => {
    count++;
    return Response.json({ error: 'secret message' }, { status });
  });
  await assert.rejects(goAccess('bad'), /401.*API key/);
  status = 403;
  await assert.rejects(goAccess('uncovered'), /403.*subscription/);
  const h = createHub(profile(t));
  await h.handle('owner', 'model', { provider: 'opencode-go', key: 'demo' });
  status = 429;
  await assert.rejects(h.handle('owner', 'ask', { text: 'Explain a stack.' }), GoLimit);
  assert.equal(count, 3);
});
