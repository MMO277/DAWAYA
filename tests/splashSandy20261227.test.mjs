import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('web splash paints chosen sandy theme before first paint', () => {
  const html = read('index.html');
  assert.ok(html.includes("localStorage.getItem('theme') === 'dark'"));
  assert.ok(html.includes('--dw-splash-bg:#FBF3E9'));
  assert.ok(html.includes('[data-theme="dark"]{--dw-splash-bg:#1D120C'));
  assert.ok(!html.includes('background:#3A2113;display:flex'));
});

test('offline page sandy light/dark, no navy', () => {
  const html = read('public/offline.html');
  assert.ok(html.includes('--bg:#FBF3E9') && html.includes('--bg:#1D120C'));
  assert.ok(!/#0B3C5D|#101E36/.test(html));
});

test('native splash/workflow sandy, APK release gated to manual dispatch', () => {
  const wf = read('.github/workflows/build-apk.yml');
  const cap = read('capacitor.config.ts');
  assert.ok(cap.includes("backgroundColor: '#FBF3E9'"));
  assert.ok(!/#0B3C5D|0xFF101E36|0xFF0A6B4E/.test(wf));
  assert.ok(wf.includes('Sandy Splash Images'));
  assert.ok(wf.includes('drawable-night'));
  assert.ok(wf.includes("github.event_name == 'workflow_dispatch'"));
  assert.ok(wf.includes('versionCode 30308'));
});

test('SW v95 delivers splash update to app', () => {
  const sw = read('public/sw.js');
  assert.ok(sw.includes('static-v95') && sw.includes('shell-v95'));
});
