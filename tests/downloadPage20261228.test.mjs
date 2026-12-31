import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareVersions, installedAppVersion, isForcedUpdate } from '../forcedUpdate.ts';

const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const page = readFileSync(new URL('../DownloadPage.tsx', import.meta.url), 'utf8');
const banner = readFileSync(new URL('../UpdateBanner.tsx', import.meta.url), 'utf8');
const vite = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
const routes = readFileSync(new URL('../functions/_seo/routes.js', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('download page route and cards', () => {
  assert.ok(app.includes('path="/download"'));
  assert.ok(page.includes('https://dawaya.online/apk'));
  assert.ok(page.includes('دوايا صيدليات'));
  assert.ok(page.includes('app-release.apk'));
  assert.ok(page.includes("const PHARMACY_APK_VERSION = '0.3.1';"));
  assert.ok(!page.includes('قريبًا'));
  assert.ok(!page.includes('app-debug'));
  assert.ok(page.includes('خطوات التثبيت'));
  // iPhone/iPad: home-screen install for both apps + enable guidance.
  assert.ok(page.includes('عندك آيفون أو آيباد؟'));
  assert.ok(page.includes('dawaya-pharmacy.pages.dev'));
  assert.ok(page.includes('إضافة إلى الشاشة الرئيسية'));
  assert.ok(page.includes('16.4'));
  assert.ok(page.includes("const APK_VERSION = '3.3.7';"));
  assert.ok(!page.includes("fetch('/app-version.json'"));
  assert.ok(routes.includes("'/download',"));
  assert.ok(routes.includes("title: 'تحميل تطبيق دوايا"));
});

test('forced update off by default in manifest config', () => {
  assert.ok(vite.includes('const IS_MANDATORY_UPDATE = false;'));
  assert.ok(vite.includes('const MIN_SUPPORTED_APP_VERSION: string | null = null;'));
  assert.ok(vite.includes("downloadUrl: 'https://dawaya.online/download'"));
  assert.equal(isForcedUpdate({ mandatory: false, minSupportedVersion: null }, '3.3.6'), false);
  assert.equal(isForcedUpdate(null, '3.3.6'), false);
  assert.equal(isForcedUpdate({ mandatory: true, minSupportedVersion: null }, '3.3.6'), false);
  assert.equal(isForcedUpdate({ mandatory: true, minSupportedVersion: '3.4.0' }, null), false);
});

test('forced update blocks only older installed apps when activated', () => {
  const m = { mandatory: true, minSupportedVersion: '3.4.0' };
  assert.equal(isForcedUpdate(m, '3.3.8'), true);
  assert.equal(isForcedUpdate(m, '3.4.0'), false);
  assert.equal(isForcedUpdate(m, '3.4.1'), false);
  assert.equal(compareVersions('3.10.0', '3.9.9'), 1);
  assert.equal(installedAppVersion('Mozilla DawayaAndroid/3.3.8'), '3.3.8');
  assert.equal(installedAppVersion('Mozilla'), null);
  assert.ok(banner.includes('isForcedUpdate'));
  assert.ok(banner.includes('DOWNLOAD_PAGE_URL'));
  assert.ok(banner.includes('alertdialog'));
});

test('SW bumped so app receives it', () => {
  assert.ok(sw.includes('static-v93') && sw.includes('shell-v93'));
});
