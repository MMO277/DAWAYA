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

test('single origin online and offline: server.url is dawaya.online everywhere', () => {
  // Repo config AND the config the APK workflow generates must agree,
  // otherwise the built APK silently splits origins again.
  assert.match(capacitor, /url: 'https:\/\/dawaya\.online'/);
  assert.match(workflow, /url: 'https:\/\/dawaya\.online',/);
  assert.match(capacitor, /webDir: 'dist'/);
});

test('bundled copy is first-install emergency only, never the offline home', () => {
  assert.match(workflow, /FIRST_RUN_OFFLINE_URL = "https:\/\/localhost"/);
  assert.match(workflow, /SAME_ORIGIN_OFFLINE_URL = "https:\/\/dawaya\.online\/offline"/);
  assert.match(workflow, /hasOpenedLiveOk\(\)\s*\n?\s*\? SAME_ORIGIN_OFFLINE_URL : FIRST_RUN_OFFLINE_URL/);
  assert.doesNotMatch(workflow, /LOCAL_OFFLINE_URL/);
  assert.doesNotMatch(workflow, /fallbackToBundled/);
});

test('live APK release version is bumped so phones accept the update', () => {
  assert.match(workflow, /versionCode 30306/);
  assert.match(workflow, /versionName "3\.3\.6"/);
  assert.match(workflow, /gh release (?:view|upload|edit|create) v3\.3\.6/);
});

test('white page fix kept: subclass Bridge client, navy, no cache purge on upgrade', () => {
  assert.match(workflow, /new BridgeWebViewClient\(this\.bridge\)/);
  assert.match(workflow, /setBackgroundColor\(0xFF101E36\)/);
  // Clearing caches on upgrade would destroy the saved last-opened shell.
  assert.doesNotMatch(workflow, /clearCache\(true\)/);
  assert.match(workflow, /watchdog blank live page/);
  assert.match(workflow, /onReceivedHttpError/);
  assert.match(workflow, /onReceivedSslError/);
  assert.match(workflow, /onRenderProcessGone/);
  assert.match(workflow, /querySelector\('\.app'\)/);
  assert.match(workflow, /fallbackOffline\.run\(\)/);
});
