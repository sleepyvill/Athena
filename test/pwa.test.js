import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

test('PWA manifest shortcuts point at allowlisted panels with existing icons', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'public/app.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3);
  const panels = new Set(['today', 'inbox', 'memory', 'devices', 'settings', 'quick']);
  for (const s of manifest.shortcuts) {
    assert.ok(s.name && s.short_name && s.url);
    const u = new URL(s.url, 'http://athena.local');
    assert.equal(u.pathname, '/');
    assert.equal(u.hash, '');
    assert.ok(panels.has(u.searchParams.get('panel')), 'unexpected panel ' + s.url);
    for (const icon of s.icons || []) {
      assert.equal(existsSync(join(root, 'public', icon.src.replace(/^\//, ''))), true);
    }
  }
  assert.deepEqual(
    manifest.shortcuts.map((s) => s.name),
    ['Today', 'Inbox', 'Memory', 'Settings']
  );
  const app = readFileSync(join(root, 'public/app.js'), 'utf8');
  assert.match(app, /URLSearchParams\(location\.search\)\.get\('panel'\)/);
  assert.match(app, /clean\.searchParams\.delete\('panel'\)/);
  const html = readFileSync(join(root, 'public/index.html'), 'utf8');
  assert.match(html, /<link rel="manifest" href="\/app\.webmanifest"/);
});
