// Non-visual SEO/accessibility fixes (2026-12-26): Arabic metadata for
// the important public tool pages, noindex for private/thin routes,
// canonical aliases for duplicate routes, sitemap consistency, Arabic
// medicine-image alt text, and the keyboard skip-link. No design,
// colour, commerce or billing change is asserted here by construction:
// every check is metadata, robots, alt text or focus-only CSS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CANONICAL_OVERRIDES, KNOWN_APP_ROUTES, NOINDEX_ROUTES, PRIVATE_PREFIXES,
  ROUTE_LABELS_AR, ROUTE_REDIRECTS, ROUTE_SEO,
} from '../functions/_seo/routes.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ARABIC = /[\u0600-\u06FF]/;
const isPrivate = (route) =>
  PRIVATE_PREFIXES.some((prefix) => route === prefix || route.startsWith(`${prefix}/`));

test('every known route is classified: copy, alias, redirect, private, noindex or dynamic', () => {
  const dynamic = new Set(['/articles/:id', '/medicine/:id', '/partner/:id']);
  for (const route of KNOWN_APP_ROUTES) {
    const classified =
      Boolean(ROUTE_SEO[route]) ||
      Boolean(CANONICAL_OVERRIDES[route]) ||
      Boolean(ROUTE_REDIRECTS[route]) ||
      isPrivate(route) ||
      NOINDEX_ROUTES.includes(route) ||
      dynamic.has(route);
    assert.ok(classified, `${route} has no SEO classification (would fall back to slug/home copy)`);
  }
});

test('tool-page copy is Arabic, unique, and makes no daily-price claim', () => {
  const titles = new Set();
  for (const [route, entry] of Object.entries(ROUTE_SEO)) {
    assert.match(entry.title, ARABIC, `${route} title must be Arabic`);
    assert.match(entry.description, ARABIC, `${route} description must be Arabic`);
    assert.match(entry.h1, ARABIC, `${route} h1 must be Arabic`);
    assert.ok(entry.lead.length >= 60, `${route} lead too thin for an indexable page`);
    assert.ok(!titles.has(entry.title), `duplicate title: ${entry.title}`);
    titles.add(entry.title);
    assert.ok(!entry.description.includes('يوميًا'), `${route} must not claim daily updates`);
  }
  // The important public tools added in this batch.
  for (const route of [
    '/food-drug-checker', '/missed-dose-rescue', '/vaccine-tracker',
    '/pregnancy-guide', '/baby-first-year', '/baby-milk',
    '/airport-banned-meds', '/cold-shot-warning', '/steroid-taper',
    '/inhaler-counter', '/senior-pills', '/hypo-rescue',
    '/doctor-visit-prep', '/meal-planner', '/daily-schedule',
    '/ramadan-clock', '/complete-checkup', '/prescription-radar',
    '/lab-photo-scanner', '/organ-simulator', '/learn', '/myth', '/listen',
  ]) {
    assert.ok(ROUTE_SEO[route], `${route} missing Arabic SEO copy`);
  }
});

test('aliases point at a real canonical copy page and are not indexable themselves', () => {
  for (const [alias, target] of Object.entries(CANONICAL_OVERRIDES)) {
    assert.ok(ROUTE_SEO[target], `${alias} -> ${target} has no copy to inherit`);
    assert.ok(!ROUTE_SEO[alias], `${alias} must not carry competing copy`);
    assert.ok(!NOINDEX_ROUTES.includes(alias), `${alias}: canonical + noindex conflict`);
  }
});

test('noindex routes have Arabic labels, no copy, and stay out of the sitemap', () => {
  const sitemap = read('public/sitemap.xml');
  for (const route of NOINDEX_ROUTES) {
    assert.match(ROUTE_LABELS_AR[route] || '', ARABIC, `${route} needs an Arabic label`);
    assert.ok(!ROUTE_SEO[route], `${route} is noindex but carries indexable copy`);
    assert.ok(!sitemap.includes(`<loc>https://dawaya.online${route}</loc>`), `${route} in sitemap`);
  }
});

test('static sitemap lists every copy route exactly once and nothing banned', () => {
  const sitemap = read('public/sitemap.xml');
  const locs = [...sitemap.matchAll(/<loc>https:\/\/dawaya\.online([^<]*)<\/loc>/g)]
    .map((m) => m[1] || '/');
  assert.equal(new Set(locs).size, locs.length, 'duplicate sitemap URLs');
  for (const route of Object.keys(ROUTE_SEO)) {
    assert.ok(locs.includes(route), `sitemap missing ${route}`);
  }
  for (const route of locs) {
    assert.ok(!isPrivate(route), `private route in sitemap: ${route}`);
    assert.ok(!NOINDEX_ROUTES.includes(route), `noindex route in sitemap: ${route}`);
    assert.ok(!ROUTE_REDIRECTS[route], `redirect route in sitemap: ${route}`);
    assert.ok(!CANONICAL_OVERRIDES[route], `alias route in sitemap: ${route}`);
  }
  // The builder derives the list from ROUTE_SEO and prunes banned URLs,
  // so the file cannot drift from the map on the next prebuild.
  const builder = read('scripts/build_sitemaps.mjs');
  assert.match(builder, /Object\.keys\(ROUTE_SEO\)/);
  assert.match(builder, /bannedFromSitemap/);
});

test('server and client both honour noindex/private/partner and alias copy', () => {
  const server = read('functions/[[path]].js');
  assert.match(server, /NOINDEX_ROUTES\.includes\(path\)/);
  assert.match(server, /'x-robots-tag': 'noindex, follow'/);
  assert.match(server, /ROUTE_LABELS_AR\[path\]/);
  const client = read('RouteSeoManager.tsx');
  assert.match(client, /NOINDEX_ROUTES\.includes\(pathname\)/);
  assert.match(client, /pathname\.startsWith\('\/partner\/'\)/);
  assert.match(client, /ROUTE_SEO\[canonicalPath\]/);
  assert.match(client, /noindex, nofollow/);
});

test('medicine image alt text is Arabic and honest about generic photos', () => {
  const thumb = read('MedicineThumb.tsx');
  assert.match(thumb, /صورة عبوة/);
  assert.match(thumb, /صورة توضيحية لشكل دوائي، وليست عبوة هذا الدواء/);
  assert.ok(!read('Medicines.tsx').includes('alt="Uploaded Medicine"'));
  assert.ok(!read('Scan.tsx').includes('alt="Scanned Medicine"'));
  assert.match(read('Medicines.tsx'), /alt="صورة علبة الدواء المرفوعة للفحص"/);
  assert.match(read('Scan.tsx'), /alt="صورة الدواء أو الروشتة الممسوحة"/);
});

test('skip-link exists, targets main content, and is invisible until focus', () => {
  assert.match(read('Layout.tsx'), /href="#main-content" className="skip-link"/);
  assert.match(read('Layout.tsx'), /id="main-content" tabIndex=\{-1\}/);
  const css = read('styles.css');
  assert.match(css, /\.skip-link \{[^}]*top: -48px;/s);
  assert.match(css, /\.skip-link:focus, \.skip-link:focus-visible \{ top: 0;/);
});

test('commerce stays fail-closed and untouched by this batch', () => {
  assert.match(read('dawayaCommerceStore.ts'), /acceptingOrders: false/);
  assert.match(read('functions/_orderCreateCore.js'), /sales\.acceptingOrders !== true/);
});
