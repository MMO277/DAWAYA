import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const offline = read('../public/offline.html');
const sw = read('../public/sw.js');

test('offline page returns to the saved shell when one exists', () => {
  // Installed 3.3.6 forces /offline on load error; the page itself must
  // hand back to the cached shell so offline medicine search opens.
  assert.match(offline, /caches\.match\('\/'\)/);
  assert.match(offline, /caches\.match\('\/index\.html'\)/);
  assert.match(offline, /location\.replace\('\/'\)/);
});

test('no redirect loop and first install keeps the wall', () => {
  // Session guard: set before redirecting, checked before trying again,
  // so a failed shell navigation lands on the wall instead of looping.
  assert.match(offline, /sessionStorage\.getItem\('dawaya-offline-redirect-tried'\)/);
  assert.match(offline, /sessionStorage\.setItem\('dawaya-offline-redirect-tried', '1'\)/);
  // No saved shell -> no redirect, wall text stays for true first install.
  assert.match(offline, /if \(!shell\) return;/);
  assert.ok(offline.includes('لا يوجد اتصال بالإنترنت'));
});

test('retry tries the shell, never reloads the wall', () => {
  assert.doesNotMatch(offline, /location\.reload\(\)/);
  assert.match(offline, /location\.href='\/'/);
  assert.match(offline, /sessionStorage\.removeItem\('dawaya-offline-redirect-tried'\)/);
});

test('SW v92 precaches the updated offline page', () => {
  assert.ok(sw.includes('static-v92') && sw.includes('shell-v92'));
  assert.match(sw, /'\.\/offline'/);
});

test('commerce stays closed', () => {
  assert.ok(read('../dawayaCommerceStore.ts').includes('acceptingOrders: false, cashOnDeliveryEnabled'));
});
