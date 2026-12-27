import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHub } from '../src/hub.js';

test('phone voice cannot read or act on host-only data across intents', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'athena-phonepriv-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const vaultDir = join(dir, 'vault');
  mkdirSync(vaultDir);
  const hub = createHub(dir, 'https://phone.example');
  hub.capture().addTimeline({ text: 'secret host screen delta', source: 'screen' });
  await hub.handle('owner', 'vault', { action: 'setPath', path: vaultDir });
  await hub.handle('owner', 'ask', { text: 'watch for deploy failed' });

  const ownerWhere = await hub.handle('owner', 'ask', { text: 'where was I' });
  assert.match(ownerWhere.reply, /secret host screen delta/);
  const ownerWhen = await hub.handle('owner', 'ask', { text: 'when did I see delta' });
  assert.match(ownerWhen.reply, /secret host screen delta/);
  const ownerStandup = await hub.handle('owner', 'ask', { text: 'catch me up' });
  assert.match(ownerStandup.reply, /secret host screen delta/);

  const code = (await hub.handle('owner', 'code', {})).code;
  const phone = hub.authenticate(hub.pair(code, 'Phone').key, true);
  const hostOnly = [
    ['where was I', /Screen timeline is only available on the host PC/],
    ['when did I see delta', /Screen timeline is only available on the host PC/],
    ['what did you notice yesterday', /notebook is only available on the host PC/],
    ['weekly review', /Journal is only available on the host PC/],
    ['how are my habits', /Journal is only available on the host PC/],
    ['receipts summary', /Action receipts are only available on the host PC/],
    ['focus receipt', /Focus receipts are only available on the host PC/],
    ['export vault', /Vault export is only available on the host PC/],
    ['what happened while I was away', /Away summary is only available on the host PC/],
    ['what are you watching for', /Watchwords are only available on the host PC/],
    ['watchword hits', /Watchwords are only available on the host PC/],
    ['watch for intrusion', /Watchwords are only available on the host PC/],
    ['stop watching for deploy failed', /Watchwords are only available on the host PC/],
    ['house almanac', /House Almanac is only available on the host PC/],
    ['read your weekly letter', /Letters are only available on the host PC/],
    ['my acorns', /Acorns are only available on the host PC/]
  ];
  for (const [text, pattern] of hostOnly) {
    const res = await hub.handle(phone, 'ask', { text });
    assert.match(res.reply, pattern, text + ' => ' + res.reply);
    assert.equal(res.reply.includes('secret host screen delta'), false, text + ' leaked timeline');
  }
  const phoneStandup = await hub.handle(phone, 'ask', { text: 'catch me up' });
  assert.equal(phoneStandup.reply.includes('secret host screen delta'), false);
  assert.equal(phoneStandup.reply.includes('Recently on screen'), false);
  const ownerWatch = await hub.handle('owner', 'ask', { text: 'what are you watching for' });
  assert.match(ownerWatch.reply, /deploy failed/);
  assert.equal(ownerWatch.reply.includes('intrusion'), false);
  const ownerLetter = await hub.handle('owner', 'ask', { text: 'read your weekly letter' });
  assert.equal(ownerLetter.reply.includes('only available on the host PC'), false);
});
