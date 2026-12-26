import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/build-apk.yml', import.meta.url), 'utf8');
const capacitor = readFileSync(new URL('../capacitor.config.ts', import.meta.url), 'utf8');

test('Android app opens the live dawaya.online site when online', () => {
  assert.match(workflow, /LIVE_OTA_URL = "https:\/\/dawaya\.online\/"/);
  assert.doesNotMatch(workflow, /mmo277\.github\.io\/DAWAYA/);
  assert.doesNotMatch(capacitor, /mmo277\.github\.io/);
});

test('bundled offline copy remains the fallback when live site is unreachable', () => {
  assert.match(workflow, /LOCAL_OFFLINE_URL = "https:\/\/localhost"/);
  assert.match(workflow, /isLiveMainFrame/);
  assert.match(workflow, /webView\.loadUrl\(LOCAL_OFFLINE_URL\)/);
  assert.match(workflow, /webDir: 'dist'/);
});

test('live APK release version is bumped so phones accept the update', () => {
  assert.match(workflow, /versionCode 30305/);
  assert.match(workflow, /versionName "3\.3\.5"/);
  assert.match(workflow, /gh release (?:view|upload|edit|create) v3\.3\.5/);
});

test('white page fix: subclass Bridge client, blank/error falls back, no server.url', () => {
  assert.doesNotMatch(workflow, /url: 'https:\/\/dawaya\.online'/);
  assert.match(workflow, /new BridgeWebViewClient\(this\.bridge\)/);
  assert.match(workflow, /setBackgroundColor\(0xFF101E36\)/);
  assert.match(workflow, /clearCache\(true\)/);
  assert.match(workflow, /watchdog blank live page/);
  assert.match(workflow, /onReceivedHttpError/);
  assert.match(workflow, /onReceivedSslError/);
  assert.match(workflow, /onRenderProcessGone/);
  assert.match(workflow, /querySelector\('\.app'\)/);
  assert.match(workflow, /fallbackToBundled\.run\(\)/);
});
