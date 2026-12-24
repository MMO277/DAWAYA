import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const read=(p)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const index=read('public/sitemap-index.xml');
assert.ok(index.includes('https://dawaya.online/sitemap.xml'));
assert.ok(index.includes('https://dawaya.online/sitemap-medicines.xml'));
assert.ok(read('public/robots.txt').includes('Sitemap: https://dawaya.online/sitemap-index.xml'));
const build=read('scripts/build_sitemaps.mjs');
assert.ok(!build.includes("const refresh = new Map"));
assert.ok(!build.includes("date = today"));
assert.ok(!read('functions/_seo/shell.js').includes('MedicalOrganization'));
assert.ok(!read('public/data/brand-pages/telfast.json').includes('داويا'));
assert.ok(!read('functions/_seo/routes.js').includes('الأسعار المحدثة يومياً'));
assert.ok(read('functions/_seo/routes.js').includes('الطلبات غير مفعلة حاليًا'));
// Search Console 2026-12-24: product-snippet warnings (eg-4218/eg-9046) and
// unknown /medicines-index. No Product/Offer/review/rating/structured price
// may come back, and every index chunk must be in the static sitemap.
const { medicineGraph } = await import('../functions/_seo/medicine.js');
const graph = JSON.stringify(medicineGraph(
  { i: 'eg-4218', ar: 'دواء اختبار', pr: 100, upd: '2026-12-01' },
  'https://dawaya.online/medicine/eg-4218',
));
for (const banned of ['"Product"', '"Offer"', 'aggregateRating', '"review"', 'additionalProperty', 'السعر الاسترشادي']) {
  assert.ok(!graph.includes(banned), `structured data must not contain ${banned}`);
}
assert.ok(graph.includes('"Drug"') && graph.includes('"MedicalWebPage"'));
const staticSitemap = read('public/sitemap.xml');
for (let page = 1; page <= 27; page += 1) {
  assert.ok(staticSitemap.includes(`<loc>https://dawaya.online/medicines-index-${page}</loc>`), `sitemap missing chunk ${page}`);
}
console.log('seoVisibility20261224 ok');
