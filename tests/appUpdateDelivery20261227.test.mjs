// App update delivery (2026-12-27): sandy colours reached the website but
// not the installed app (separate WebView cache, resume != reload, updater
// probe answered by cached shell, blocked checks never retried).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('SW v84 reloads open clients once, guarded, offline untouched', () => {
  const sw = read('public/sw.js');
  assert.ok(sw.includes('static-v84') && sw.includes('shell-v84'));
  assert.ok(sw.includes('__dawaya-reloaded-for-v84'));
  assert.ok(sw.includes("client.navigate(client.url)"));
  assert.ok(sw.includes("clientUrl.pathname === '/offline'"));
  assert.ok(sw.includes('await self.clients.claim()'));
});

test('build-check probe bypasses cached shell', () => {
  const sw = read('public/sw.js');
  const probe = sw.slice(sw.indexOf('dawaya-build-check'), sw.indexOf('// 3. Navigation:'));
  assert.ok(probe.includes("cache: 'no-store'"));
  assert.ok(probe.includes('status: 504'));
  assert.ok(!probe.includes('caches.match'));
  const updater = read('webBuildUpdater.ts');
  assert.ok(updater.includes('dawaya-build-check='));
  assert.ok(updater.includes("cache: 'no-store'"));
});

test('blocked updater checks retry; resume rechecks; commerce closed', () => {
  const updater = read('webBuildUpdater.ts');
  assert.ok(updater.includes('function scheduleRetry'));
  assert.ok((updater.match(/scheduleRetry\(/g) || []).length >= 4);
  assert.ok(updater.includes('visibilitychange'));
  assert.ok(read('dawayaCommerceStore.ts').includes('acceptingOrders: false'));
  assert.ok(read('functions/[[path]].js').includes('assistant-all-links-v84'));
});
