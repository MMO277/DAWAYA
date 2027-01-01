import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const BRAND = 'دوايا | DAWAYA — أسعار وبدائل الأدوية في مصر';

test('one stable brand name across title, H1, social and structured data', () => {
  const index = read('index.html');
  assert.ok(index.includes(`<title>${BRAND}</title>`));
  assert.ok(index.includes(`<h1>${BRAND}</h1>`));
  assert.ok(index.includes('<meta property="og:site_name" content="دوايا | DAWAYA" />'));
  assert.ok(index.includes(`<meta name="twitter:title" content="${BRAND}" />`));
  assert.ok(index.includes(`"name": "${BRAND}"`));
  assert.ok(!index.includes('DAWAYA | دوايا — Your Health'));
});

test('organization graph is consistent and makes no sales claims', () => {
  const shell = read('functions/_seo/shell.js');
  assert.ok(shell.includes("name: 'دوايا'"));
  assert.ok(shell.includes("alternateName: ['DAWAYA', 'دوايا | DAWAYA', 'منصة دوايا', 'دوايا مصر', 'دوايا أونلاين']"));
  assert.ok(shell.includes('ethicsPolicy'));
  assert.ok(!shell.includes('بالذكاء الاصطناعي'));
  const llms = read('public/llms.txt');
  assert.ok(llms.startsWith(`# ${BRAND}`));
  assert.ok(!llms.includes('routes a prescription to partner pharmacies'));
  assert.ok(!llms.includes('`Drug` + `Product`'));
});

test('about page identifies the distinct service and key pages are in sitemap', () => {
  const routes = read('functions/_seo/routes.js');
  assert.ok(routes.includes("h1: 'عن دوايا | DAWAYA'"));
  assert.ok(routes.includes('ليست عيادة ولا صيدلية'));
  const sitemap = read('public/sitemap.xml');
  for (const url of ['https://dawaya.online/', 'https://dawaya.online/about', 'https://dawaya.online/medicines-index']) {
    assert.ok(sitemap.includes(`<loc>${url}</loc>`), url);
  }
});
