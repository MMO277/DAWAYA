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
  assert.match(workflow, /failedUrl\.startsWith\(LIVE_OTA_URL\)/);
  assert.match(workflow, /view\.loadUrl\(LOCAL_OFFLINE_URL\)/);
  assert.match(workflow, /webDir: 'dist'/);
});

test('live APK release version is bumped so phones accept the update', () => {
  assert.match(workflow, /versionCode 30304/);
  assert.match(workflow, /versionName "3\.3\.4"/);
  assert.match(workflow, /gh release (?:view|upload|edit|create) v3\.3\.4/);
});
