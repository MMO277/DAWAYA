// Permanent update-delivery fix (2026-12-27). Incident: the sandy-colours
// deploy (#103) was live, but Cloudflare kept serving the previous navy
// HTML (s-maxage=300 + stale-while-revalidate=3600) whose hashed chunks the
// deploy had deleted, so sections died with a chunk-load error until a
// manual cache purge. These locks keep every layer from going stale again:
// edge headers, Function HTML policy, SW navigation, chunk recovery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const headers = read('public/_headers');
const block = (route) => headers.split('\n\n').find((b) => b.startsWith(`${route}\n`)) || '';

test('HTML and unhashed boot files are never stale at the edge', () => {
  for (const route of ['/', '/index.html', '/*.html', '/seo/*', '/manifest.webmanifest',
    '/app-version.json', '/boot.js', '/route-preload.js', '/stale-asset-recovery.js']) {
    const b = block(route);
    assert.ok(b.includes('max-age=0, must-revalidate, s-maxage=0'), route);
    assert.ok(!b.includes('stale-while-revalidate'), route);
    assert.ok(!b.includes('stale-if-error'), route);
    // public (not no-store/private) so the SW may still save the shell
    // for offline last-opened; only shared-edge staleness is removed.
    assert.ok(!b.includes('no-store'), route);
  }
  // Hashed chunks stay immutable; the worker itself is never cached.
  assert.ok(block('/assets/*').includes('max-age=31536000, immutable'));
  assert.ok(block('/sw.js').includes('no-cache, no-store, must-revalidate'));
  assert.ok(block('/precache-manifest.json').includes('no-cache, no-store, must-revalidate'));
});

test('Function HTML policy: shell no edge copy, medicine 60s never-stale', () => {
  const fn = read('functions/[[path]].js');
  assert.ok(fn.includes("const PUBLIC_HTML_CACHE_CONTROL =\n  'public, max-age=0, must-revalidate, s-maxage=0';"));
  assert.ok(fn.includes("const MEDICINE_HTML_CACHE_CONTROL =\n  'public, max-age=0, must-revalidate, s-maxage=60, stale-if-error=300';"));
  assert.ok(!/stale-while-revalidate=\d/.test(fn), 'no HTML SWR directive');
  // Edge Cache API entries orphaned by the version bump, and no-cache
  // requests bypass the stored copy synchronously.
  assert.ok(fn.includes("EDGE_CACHE_VERSION = '2026-12-28-assistant-all-links-v84'"));
  assert.ok(fn.includes('/\\b(?:no-cache|no-store)\\b/.test(requestCacheControl)'));
});

test('SW v84: navigation network-first online, last-opened offline', () => {
  const sw = read('public/sw.js');
  assert.ok(sw.includes('static-v84') && sw.includes('shell-v84'));
  assert.ok(!sw.includes('static-v77') && !sw.includes('shell-v77'));
  // Fresh fetch bypasses browser + edge caches.
  assert.ok(sw.includes("const FRESH_HTML_HEADERS = { 'cache-control': 'no-cache' };"));
  const nav = sw.slice(sw.indexOf('// 3. Navigation:'), sw.indexOf('// 3b.'));
  assert.ok(nav.includes('headers: FRESH_HTML_HEADERS'));
  // No cache-first paint of the previous shell while online: the network
  // attempt comes before any cached return, cache is only the fallback.
  assert.ok(!nav.includes('event.waitUntil(\n            (async () => {\n              try {\n                const fresh'));
  assert.ok(nav.indexOf('fetchWithTimeout') < nav.indexOf('return unredirect(exactCached'));
  assert.match(nav, /return unredirect\(exactCached \|\| cachedShell \|\| \(await caches\.match\(OFFLINE_URL\)\)\)/);
  // Fresh shell is saved for offline; private HTML still never stored.
  assert.ok(nav.includes("await cache.put('./', fresh.clone())"));
  assert.ok(sw.includes('isPrivatePath(url.pathname)'));
  // Activate: old caches deleted once verified, newest previous chunk
  // cache kept one generation for already-open old shells.
  assert.ok(sw.includes('previousStatic'));
  assert.ok(sw.includes('await self.skipWaiting()') && sw.includes('await self.clients.claim()'));
  // Deleted chunk: previous-generation copy answers before stale-HTML purge.
  assert.ok(sw.includes('const previousHit = await caches.match(req, { ignoreSearch: true });'));
});

test('chunk recovery is bounded and preserves the offline copy', () => {
  const recovery = read('public/stale-asset-recovery.js');
  assert.ok(recovery.includes('attempts.length >= 2'), 'bounded, never reload-loops');
  assert.ok(recovery.includes("cache: 'reload'"));
  assert.ok(recovery.includes("'cache-control': 'no-cache'"), 'bypasses edge copy');
  assert.ok(!/\.unregister\(/.test(recovery), 'SW (offline) must survive recovery');
  assert.ok(!/caches\.delete\(k\)/.test(recovery), 'no whole-cache wipe');
  assert.ok(recovery.includes('window.__dwRecoverStaleShell = recover;'));
  assert.ok(recovery.includes('vite:preloadError'));
  // App lazy retry + error boundary use the same bounded recovery.
  assert.ok(read('App.tsx').includes('__dwRecoverStaleShell'));
  assert.ok(read('ErrorBoundary.tsx').includes('__dwRecoverStaleShell'));
});

test('SW update check is 5-minute gated, commerce stays closed', () => {
  const main = read('main.tsx');
  assert.ok(main.includes('5 * 60 * 1000'));
  assert.ok(main.includes("updateViaCache: 'none'"));
  assert.ok(read('dawayaCommerceStore.ts').includes('acceptingOrders: false, cashOnDeliveryEnabled'));
});
