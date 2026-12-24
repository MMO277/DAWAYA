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
  {
    i: 'eg-4218', ar: 'دواء اختبار', en: 'Test Drug', ing: 'test-ingredient',
    st: '10 mg', fmAr: 'أقراص', mf: 'Maker', bc: '1234567890123', bcVerified: true,
    pr: 98765, upd: '2026-12-01', ind: 'دواعي اختبار', warn: 'تحذير اختبار',
    alt: [{ i: 'eg-1', n: 'بديل اختبار', p: 87654 }],
  },
  'https://dawaya.online/medicine/eg-4218',
));
// Drug is a Product subtype in schema.org: Google therefore demanded
// offers/review/aggregateRating on every medicine page. The graph must
// carry no Product-subtype node, product property, or structured price.
for (const banned of ['"Drug"', '"Product"', '"Offer"', 'aggregateRating', '"review"',
  'additionalProperty', 'gtin', 'manufacturer', 'hasVariant', 'isProprietary',
  '98765', '87654', 'كم سعر', 'السعر الاسترشادي']) {
  assert.ok(!graph.includes(banned), `structured data must not contain ${banned}`);
}
assert.ok(graph.includes('"MedicalEntity"') && graph.includes('"MedicalWebPage"'));
for (const file of ['functions/_seo/medicine.js', 'functions/_seo/brandPages/telfast.js']) {
  assert.ok(!read(file).includes("'@type': 'Drug'"), `${file} must not emit Drug (Product subtype)`);
}
const staticSitemap = read('public/sitemap.xml');
for (let page = 1; page <= 27; page += 1) {
  assert.ok(staticSitemap.includes(`<loc>https://dawaya.online/medicines-index-${page}</loc>`), `sitemap missing chunk ${page}`);
}
console.log('seoVisibility20261224 ok');
