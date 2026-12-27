// CLS/LCP non-design fixes (2026-12-25): async head scripts with recovery
// preserved, bold-font preload + metric-matched fallback, splash
// hide-when-ready, reserved scrollbar gutter. No colours/layout changes.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('head/boot scripts are async, never render-blocking', () => {
  const html = read('index.html');
  assert.ok(html.includes('<script async src="%BASE_URL%route-preload.js"></script>'));
  assert.ok(html.includes('<script async src="%BASE_URL%stale-asset-recovery.js"></script>'));
  assert.ok(html.includes('<script async src="/boot.js"></script>'));
  assert.ok(!/<script src="[^"]*(route-preload|stale-asset-recovery|boot)\.js"/.test(html),
    'no blocking variant remains');
  // Recovery still starts in <head>, before the entry module tag Vite injects.
  assert.ok(html.indexOf('stale-asset-recovery.js') < html.indexOf('</head>'));
});

test('async recovery still catches an asset that failed before it ran', () => {
  const rec = read('public/stale-asset-recovery.js');
  assert.ok(rec.includes("performance.getEntriesByType('resource')"));
  assert.ok(rec.includes('responseStatus >= 400'));
  assert.ok(rec.includes('decodedBodySize === 0'), 'zero-byte failure heuristic');
  assert.ok(rec.includes("addEventListener('error'"), 'live error listener kept');
  assert.ok(rec.includes('attempts.length >= 2'), 'bounded attempts kept');
});

test('bold font preloads low-priority; fallback is metric-matched', () => {
  const html = read('index.html');
  assert.ok(html.includes('ibm-plex-sans-arabic-700-arabic.woff2" as="font" type="font/woff2" crossorigin fetchpriority="low"'));
  assert.ok(html.includes("font-family: 'IBM Plex Sans Arabic Fallback'"));
  assert.ok(html.includes('size-adjust: 94%') && html.includes('size-adjust: 92%'));
  assert.ok(html.includes('ascent-override: 115%') && html.includes('descent-override: 44%'));
  assert.ok(html.includes('line-gap-override: 0%'));
  // Fallback sits between Plex and system fonts everywhere first paint uses it.
  for (const f of ['index.html', 'styles.css', 'functions/_seo/shell.js']) {
    assert.ok(read(f).includes("'IBM Plex Sans Arabic','IBM Plex Sans Arabic Fallback'") ||
              read(f).includes("'IBM Plex Sans Arabic', 'IBM Plex Sans Arabic Fallback'"), f);
  }
});

test('splash hides when the route is ready, with a hard cap, look unchanged', () => {
  const main = read('main.tsx');
  assert.ok(main.includes("document.querySelector<HTMLElement>('#root .dw-init-splash')"));
  assert.ok(main.includes('document.body.appendChild(splash)'), 'lifted out of #root unchanged');
  assert.ok(main.includes("rootEl.querySelector('.app')") && main.includes("!rootEl.querySelector('.dw-page-skel')"),
    'ready = layout present, skeleton gone');
  assert.ok(main.includes('setTimeout(releaseSplash, isCapacitorNative ? 12000 : 3000)'), 'hard cap reveals skeleton/error');
  assert.ok(main.includes('if (!ssrMedicineArticle'), 'SSR medicine keeps its article hold');
  const html = read('index.html');
  assert.ok(html.includes('.dw-init-splash{position:fixed;inset:0;z-index:99999;background:var(--dw-splash-bg)'),
    'splash sandy light/dark, layout untouched');
});

test('scrollbar space is reserved before and after CSS loads', () => {
  assert.ok(read('index.html').includes('html{scrollbar-gutter:stable}'));
  assert.ok(read('styles.css').includes('scrollbar-gutter: stable;'));
});

test('SW shell bumped so unhashed boot scripts refresh; data cache kept', () => {
  const sw = read('public/sw.js');
  assert.ok(sw.includes("static-v81") && sw.includes("shell-v81"));
  assert.ok(!sw.includes('DATA_CACHE ='), 'no uncompressed data cache since v78');
});
