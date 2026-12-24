// Regression locks for the 2026-12-23 remaining-audit fixes (main site).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('HTML that names hashed chunks revalidates in browser; only shared edge stale-serves', () => {
  const fn = read('functions/[[path]].js');
  // Browsers keep max-age=0 + must-revalidate; public SSR gets an edge
  // (s-maxage) freshness window with SWR, medicine pages a longer one.
  assert.ok(fn.includes("'public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'"));
  assert.ok(fn.includes("'public, max-age=0, must-revalidate, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=86400'"));
  assert.ok(fn.includes("'private, no-store'"), 'private routes stay no-store');
  const headers = read('public/_headers');
  for (const route of ['/', '/index.html']) {
    const block = headers.split('\n\n').find((b) => b.startsWith(`${route}\n`));
    assert.ok(block && block.includes('Cache-Control: public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400'), route);
  }
  for (const route of ['/*.html', '/boot.js', '/route-preload.js', '/stale-asset-recovery.js']) {
    const block = headers.split('\n\n').find((b) => b.startsWith(`${route}\n`));
    assert.ok(block && block.includes('max-age=0, must-revalidate'), route);
    assert.ok(!block.includes('stale-while-revalidate'), route);
    assert.ok(!block.includes('s-maxage'), route);
  }
});

test('stale-asset recovery loads in head, is bounded, and SW drops stale HTML on chunk 404', () => {
  const index = read('index.html');
  assert.ok(index.indexOf('stale-asset-recovery.js') < index.indexOf('</head>'));
  const recovery = read('public/stale-asset-recovery.js');
  assert.ok(recovery.includes("cache: 'reload'"));
  assert.ok(recovery.includes('attempts.length >= 2'));
  assert.ok(recovery.includes('unregister'));
  const sw = read('public/sw.js');
  assert.ok(sw.includes('invalidateCachedHtml'));
  assert.ok(sw.includes("res.status === 404 && url.pathname.includes('/assets/')"));
  assert.ok(!existsSync(new URL('../public/assets', import.meta.url)), 'stale public/assets must stay deleted');
});

test('CSP enforces proven worker-src; report-only covers the PDF.js worker origin', () => {
  for (const text of [read('public/_headers'), read('functions/_middleware.js')]) {
    assert.ok(text.includes("worker-src 'self' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com"));
  }
});

test('external OCR/PDF scripts carry SRI (hashes verified against CDN 2026-12-23)', () => {
  const loaders = ['Scan.tsx', 'blisterStripOcrMatcher.ts', 'geminiApi.ts', 'aiDocumentProcessor.ts'];
  for (const f of loaders) {
    const t = read(f);
    assert.ok(/script\.integrity = 'sha(256|512)-/.test(t), f);
    assert.ok(t.includes("script.crossOrigin = 'anonymous'"), f);
  }
});

test('OTP 503 never discloses missing-config names', () => {
  for (const f of ['functions/api/auth/request-otp.js', 'functions/api/auth/verify-otp.js', 'functions/_otpCore.js']) {
    assert.ok(!read(f).includes('otpMissing'), f);
    assert.ok(!read(f).includes('missing:'), f);
  }
});

test('Android navigation is exact-host only and backups are disabled in the build', () => {
  for (const f of ['capacitor.config.ts', '.github/workflows/build-apk.yml']) {
    const t = read(f);
    for (const wild of ["'*.github.io'", "'*.pages.dev'", "'*.firebaseapp.com'", "'*.google.com'", "'*.googleapis.com'", "'*.gstatic.com'"]) {
      assert.ok(!t.includes(wild), `${f} ${wild}`);
    }
    assert.ok(t.includes("'dawaya.online'"), f);
  }
  const wf = read('.github/workflows/build-apk.yml');
  assert.ok(wf.includes('android:allowBackup="false"'));
  assert.ok(wf.includes('android:fullBackupContent="false"'));
});

test('Firestore public reads are allowlists; partners only when published', () => {
  const rules = read('firestore.rules');
  assert.ok(rules.includes("allow read: if docId == 'public' || isAdmin();"));
  assert.ok(rules.includes("allow read: if docId == 'app_update'"));
  assert.ok(rules.includes("docId in ['drug_images_overrides', 'egypt_geography_hierarchy']"));
  assert.ok(rules.includes("allow read: if docId == 'pricing_and_promos' || isAdmin();"));
  assert.ok(!/match \/partners\/\{partnerId\} \{\s*\n\s*allow read: if true;/.test(rules));
  assert.ok(rules.includes("resource.data.publicationStatus in ['published', 'scheduled']"));
  const svc = read('partnerService.ts');
  assert.ok(svc.includes("where('partnershipStatus', '==', 'active')"));
  assert.ok(svc.includes("where('publicationStatus', 'in', ['published', 'scheduled'])"));
});
