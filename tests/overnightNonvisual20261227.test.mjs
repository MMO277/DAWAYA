import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { onRequest } from '../functions/_middleware.js';
import { categoryLabelAr, medicineArticle } from '../functions/_seo/medicine.js';

const root = process.cwd();
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// Overnight audit 2026-12-27, non-visual package. Commerce stays closed
// (acceptingOrders=false), no billing, no design change.

test('pages.dev hosts are noindex, dawaya.online is untouched', async () => {
  const next = async () => new Response('ok', { status: 200 });
  const run = (url, method = 'GET') => onRequest({ request: new Request(url, { method }), next });

  // Old host still 301s to the real domain, now with noindex on the redirect.
  let r = await run('https://dawaya.pages.dev/medicines');
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'https://dawaya.online/medicines');
  assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');

  // Preview deployments keep working but can never be indexed.
  r = await run('https://abc123.dawaya.pages.dev/');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');

  // The real domain gets no robots header from the middleware.
  r = await run('https://dawaya.online/');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-robots-tag'), null);
  r = await run('https://dawaya.online/medicines');
  assert.equal(r.headers.get('x-robots-tag'), null);
});

test('thin private/tool pages already noindex (PR89), cart private', () => {
  const routes = read('functions/_seo/routes.js');
  const noindex = routes.slice(routes.indexOf('NOINDEX_ROUTES'), routes.indexOf('ROUTE_LABELS_AR'));
  for (const p of ['/medical-report', '/games']) assert.ok(noindex.includes(`'${p}'`), p);
  const priv = routes.slice(routes.indexOf('PRIVATE_PREFIXES'), routes.indexOf('NOINDEX_ROUTES'));
  assert.ok(priv.includes("'/cart'"));
});

test('internal name nurseAcademy removed from user-visible text', () => {
  assert.ok(!read('GameCenter.tsx').includes('nurseAcademy'));
});

test('medicines-index count arithmetic is honest (computed total, no stale breakdown)', () => {
  const script = read('scripts/build_medicines_index.mjs');
  assert.ok(!script.includes('26,572 دواء + 25'));
  const hub = read('public/medicines-index.html');
  assert.ok(!hub.includes('26,572 دواء + 25'));
  assert.ok(hub.includes('26595 صفحة مستحضر،'));
});

test('raw category keys never print on static medicine pages', () => {
  assert.equal(categoryLabelAr('antibiotic.macrolide'), 'مضاد حيوي — ماكروليد');
  assert.equal(categoryLabelAr('skin care'), 'عناية بالبشرة');
  assert.equal(categoryLabelAr('zzz.unknown-key'), '');
  assert.equal(categoryLabelAr(''), '');
  const html = medicineArticle(
    { i: 'eg-1', ar: 'دواء تجريبي', en: 'Test', ing: 'x', st: '10mg', cat: 'antibiotic.macrolide', pr: 10, upd: '2026-10-14', alt: [] },
    'https://dawaya.online/medicine/eg-1',
  );
  assert.ok(html.includes('مضاد حيوي — ماكروليد'));
  assert.ok(!html.includes('antibiotic.macrolide'));
  const unknown = medicineArticle(
    { i: 'eg-2', ar: 'دواء آخر', en: 'Test2', ing: 'y', cat: 'zzz.unknown-key', alt: [] },
    'https://dawaya.online/medicine/eg-2',
  );
  assert.ok(!unknown.includes('zzz.unknown-key'));
  assert.ok(!unknown.includes('الفئة الدوائية'));
});

test('commerce stays fail-closed', () => {
  assert.match(read('dawayaCommerceStore.ts'), /acceptingOrders: false/);
  assert.match(read('functions/_orderCreateCore.js'), /sales\.acceptingOrders !== true/);
});
