import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const workflow = read('../.github/workflows/build-apk.yml');
const sw = read('../public/sw.js');
const headers = read('../public/_headers');
const offlineDb = read('../offlineDatabase.ts');

test('native: offline wall only for never-opened first install', () => {
  // Once live opened, failure reloads the live origin so the SW serves
  // the last-opened shell; the wall is first-install only.
  assert.match(workflow, /webView\.loadUrl\(hasOpenedLiveOk\(\)\s*\n\s*\? LIVE_OTA_URL : FIRST_RUN_OFFLINE_URL\)/);
  assert.doesNotMatch(workflow, /LOAD_CACHE_ELSE_NETWORK/);
  assert.match(workflow, /setCacheMode\(WebSettings\.LOAD_DEFAULT\)/);
});

test('native: one-time HTTP-cache purge on 3.3.8 upgrade keeps login/DB/shell', () => {
  assert.match(workflow, /versionCode 30308/);
  assert.match(workflow, /webView\.clearCache\(true\)/);
  assert.doesNotMatch(workflow, /deleteAllData|clearFormData|removeAllCookies/);
});

test('SW v90: single compressed medicine copy, trims, verified install', () => {
  assert.ok(sw.includes('static-v90') && sw.includes('shell-v90'));
  assert.ok(!sw.includes('DATA_CACHE ='));
  assert.match(sw, /shell precache incomplete/);
  assert.match(sw, /trimCache\(STATIC_CACHE, 120\)/);
  assert.match(sw, /trimCache\(MEDIA_FONT_CACHE, 40\)/);
  assert.match(sw, /cache: 'no-store'/);
  // Offline DB download must not repopulate HTTP/SW caches.
  assert.ok(offlineDb.includes("fetch(url,{cache:'no-store'})"));
  // Data revalidates instead of persisting a day on device; edge kept.
  assert.match(headers, /\/data\/\*\n {2}Cache-Control: public, max-age=0, must-revalidate, s-maxage=86400/);
});

test('commerce stays closed', () => {
  assert.ok(read('../dawayaCommerceStore.ts').includes('acceptingOrders: false, cashOnDeliveryEnabled'));
});
