import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('legacy order collections are server-only for creation', () => {
  const rules = read('firestore.rules');
  assert.match(rules, /match \/partnerOrders\/\{orderId\} \{[\s\S]*?allow create: if false;/);
  assert.match(rules, /match \/orders\/\{orderId\} \{[\s\S]*?allow create: if false;/);
  assert.match(rules, /match \/commerceOrders\/\{orderId\} \{[\s\S]*?allow create: if false;/);
});

test('.gitignore blocks secrets and signing material', () => {
  const ignore = read('.gitignore');
  for (const entry of ['.env', '.env.*', '.dev.vars', '*.keystore', '*.jks', 'key.properties']) {
    assert.ok(ignore.split('\n').includes(entry), `missing ${entry}`);
  }
});

test('skip link targets the main landmark', () => {
  const layout = read('Layout.tsx');
  assert.match(layout, /href="#main-content" className="skip-link"/);
  assert.match(layout, /id="main-content" tabIndex=\{-1\}/);
  assert.match(read('styles.css'), /\.skip-link:focus-visible/);
});

test('medicine thumbnails use an Arabic alt text', () => {
  const thumb = read('MedicineThumb.tsx');
  assert.match(thumb, /brandNameAr\?: string/);
  assert.match(thumb, /alt=\{brandNameAr \? `عبوة \$\{brandNameAr\}`/);
  assert.match(read('MedicinePage.tsx'), /brandNameAr=\{dawayaRecord\?\.brandNameAr/);
});
