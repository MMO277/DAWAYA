import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const workflow = read('../.github/workflows/build-apk.yml');
const mainTsx = read('../main.tsx');
const sw = read('../public/sw.js');

test('SW runs inside the Android app on dawaya.online and is never purged', () => {
  assert.match(mainTsx, /swAllowedHere/);
  assert.match(mainTsx, /window\.location\.hostname === 'dawaya\.online'/);
  assert.doesNotMatch(mainTsx, /!isCapacitorNative && window\.location\.protocol/);
  // The old native block unregistered the worker and deleted every cache,
  // which is why no last-opened version ever existed inside the app.
  assert.doesNotMatch(mainTsx, /\.unregister\(\)/);
  assert.doesNotMatch(mainTsx, /caches\.delete/);
  // Native counts as installed for the shell/core precache.
  assert.match(mainTsx, /isCapacitorNative \|\|\s*\n\s*window\.matchMedia/);
});

test('net returning switches back to live without restart or re-login', () => {
  // Page side: online forces a worker update (not the hourly gate) and
  // refreshes the saved shell; no forced reload.
  assert.match(mainTsx, /addEventListener\('online', \(\) => \{/);
  assert.match(mainTsx, /localStorage\.removeItem\(UPDATE_KEY\)/);
  assert.match(mainTsx, /PRECACHE_SHELL_ASSETS/);
  // Native side: leaving an offline fallback reloads the live origin.
  assert.match(workflow, /registerDefaultNetworkCallback/);
  assert.match(workflow, /onAvailable\(android\.net\.Network network\)/);
  assert.match(workflow, /webView\.loadUrl\(LIVE_OTA_URL\)/);
});

test('SW v76: private routes offline serve the saved shell, private data never cached', () => {
  assert.ok(sw.includes('static-v76') && sw.includes('shell-v76'));
  // No uncompressed data cache since v76 (single compressed IndexedDB
  // copy); activate deletes the old ~100MB data cache.
  assert.ok(!sw.includes('DATA_CACHE ='));
  assert.ok(sw.includes("k.includes('-data-')"));
  assert.match(sw, /isPrivatePath\(url\.pathname\)/);
  // Navigation fallback chain ends at the cached shell (app renders with
  // the local session; live data waits), not a dead offline page first.
  assert.match(sw, /return unredirect\(exactCached \|\| cachedShell \|\| \(await caches\.match\(OFFLINE_URL\)\)\)/);
  // API + medicine images are never stored.
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)\) return;/);
  assert.match(sw, /Medicine images are online-only/);
});

test('WebView allowlist: external links leave the app, permissions are scoped', () => {
  assert.match(workflow, /isAllowedInAppHost/);
  assert.match(workflow, /handleOutsideNavigation/);
  assert.match(workflow, /Intent\.ACTION_VIEW, Uri\.parse\(url\)/);
  // Popup windows obey the same allowlist.
  assert.match(workflow, /popupWebView\.setWebViewClient[\s\S]*?handleOutsideNavigation/);
  // No grant-all: only camera/mic, only our origin; geolocation only own
  // origin with the Android permission actually granted.
  assert.doesNotMatch(workflow, /request\.grant\(request\.getResources\(\)\)/);
  assert.match(workflow, /RESOURCE_VIDEO_CAPTURE/);
  assert.match(workflow, /RESOURCE_AUDIO_CAPTURE/);
  assert.match(workflow, /request\.deny\(\)/);
  assert.doesNotMatch(workflow, /callback\.invoke\(origin, true, false\);\s*\n\s*\} catch/);
  assert.match(workflow, /ownOrigin && granted/);
});

test('commerce stays closed by default in this change', () => {
  assert.ok(read('../dawayaCommerceStore.ts').includes('acceptingOrders: false, cashOnDeliveryEnabled'));
});
