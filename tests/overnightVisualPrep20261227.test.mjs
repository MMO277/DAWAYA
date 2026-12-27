import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// Overnight audit 2026-12-27 visual package — PREPARED ONLY, held for
// Mostafa's before/after picture approval. Commerce stays closed.

test('medicine page makes no WhatsApp order promise while commerce is closed', () => {
  const page = read('MedicinePage.tsx');
  assert.ok(!page.includes('اطلب عبر واتساب'));
  assert.ok(!page.includes('اطلب هذا البديل عبر واتساب'));
  assert.ok(!page.includes('wa.me'));
  assert.ok(page.includes('الطلبات غير مفعلة حاليًا'));
});

test('homepage claims are indicative, matching /about', () => {
  const index = read('index.html');
  assert.ok(!index.includes('أسعار محدثة'));
  assert.ok(!index.includes('بدائل موثوقة'));
  assert.ok(index.includes('أسعار استرشادية بتاريخها'));
  assert.ok(index.includes('بدائل بنفس المادة'));
  const home = read('Home.tsx');
  assert.ok(!home.includes('الأسعار الرسمية'));
  assert.ok(!home.includes('official EGP prices'));
  assert.ok(home.includes('أسعار استرشادية بتاريخ تحديثها'));
});

test('medicines lead drops registered claim; pharmacies is future tense', () => {
  const routes = read('functions/_seo/routes.js');
  assert.ok(!routes.includes('مسجلًا في السوق المصري'));
  assert.ok(routes.includes('مستحضرًا دوائيًا في قاعدة بيانات دوايا'));
  assert.ok(routes.includes('عند الإطلاق ستعرض دوايا الصيدليات الشريكة المفعلة'));
  assert.ok(!routes.includes('تعرض دوايا الصيدليات الشريكة المسجلة على المنصة'));
});

test('homepage splash cannot trap visitor at 0%', () => {
  const index = read('index.html');
  // Static fallback content + links exist under the splash.
  assert.ok(index.includes('href="/medicines"'));
  assert.ok(index.includes('href="/medicines-index"'));
  // Splash fades out on its own after 12s even if JS never runs.
  assert.ok(index.includes('dwSplashTimeout'));
  assert.ok(index.includes('12s forwards'));
  // No-JS: splash hidden outright.
  assert.ok(index.includes('.dw-init-splash{display:none!important}'));
  // Links are reachable inside the splash immediately.
  assert.ok(index.includes('dw-init-links'));
});

test('commerce stays fail-closed', () => {
  assert.match(read('dawayaCommerceStore.ts'), /acceptingOrders: false/);
  assert.match(read('functions/_orderCreateCore.js'), /sales\.acceptingOrders !== true/);
});
