import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { onRequest } from '../functions/_middleware.js';

const root = process.cwd();
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

test('seo pages make no order/delivery/discount/COD/official-price promises while commerce is closed', () => {
  const banned = ['اطلب دوائك', 'عند الاستلام', 'أكواد الخصم', 'التوصيل السريع', 'السعر الرسمي', 'الأسعار الرسمية', 'التسعيرات الرسمية', 'طلب التوصيل'];
  for (const file of walk(path.join(root, 'public/seo')).filter((f) => f.endsWith('.html'))) {
    const text = fs.readFileSync(file, 'utf8');
    for (const phrase of banned) assert.ok(!text.includes(phrase), `${file} still contains ${phrase}`);
  }
  const order = fs.readFileSync(path.join(root, 'public/seo/order-medicine-pharmacy/index.html'), 'utf8');
  assert.ok(order.includes('الطلبات غير مفعلة حاليًا'));
  assert.ok(!order.includes('"@type": "Offer"'));
});

test('trailing slash 301s except /seo/*/, api and files', async () => {
  const next = async () => new Response('ok', { status: 200 });
  const run = (url, method = 'GET') => onRequest({ request: new Request(url, { method }), next });
  let r = await run('https://dawaya.online/medicines/?q=x');
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'https://dawaya.online/medicines?q=x');
  r = await run('https://dawaya.online/seo/read-prescription/');
  assert.equal(r.status, 200);
  r = await run('https://dawaya.online/api/orders/', 'POST');
  assert.equal(r.status, 200);
  r = await run('https://dawaya.pages.dev/about/');
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'https://dawaya.online/about');
});

test('medicines-index og/twitter/JSON-LD aligned and app version matches APK 3.3.8', () => {
  const html = fs.readFileSync(path.join(root, 'public/medicines-index.html'), 'utf8');
  for (const needle of ['og:url', 'og:image', 'twitter:card', 'twitter:title', 'twitter:image', '"@type":"CollectionPage"', 'دوايا | DAWAYA']) {
    assert.ok(html.includes(needle), needle);
  }
  const vite = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(vite.includes("APP_VERSION = '3.3.8'"));
});
