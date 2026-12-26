// Safe non-design fixes (2026-12-26): promo-code enumeration closed,
// promo codes never persisted in the device cache, window.open noopener.
// Run: node --test tests/safeFixes20261226.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const rules = read('firestore.rules');
const store = read('dawayaCommerceStore.ts');

test('rules: commercePromos single get for signed-in, list admin/own-scope manager only', () => {
  const a = rules.indexOf('match /commercePromos/{code}');
  const b = rules.indexOf('match /commerceInbox', a);
  assert.ok(a >= 0 && b > a);
  const block = rules.slice(a, b);
  assert.match(block, /allow get: if isSignedIn\(\);/);
  assert.match(block, /allow list: if isAdmin\(\)/);
  assert.match(block, /isPharmacyManagerOrOwnerStrict\(resource\.data\.scope\)/);
  assert.doesNotMatch(block, /allow read: if isSignedIn\(\);/);
  // Server-owned counter protections from Batch D stay intact.
  assert.match(block, /get\('usedCount', 0\) == resource\.data\.get\('usedCount', 0\)/);
});

test('store: promo codes fetched by typed code / own scope, never device-cached', () => {
  assert.match(store, /export async function fetchPromoCodeRule/);
  assert.match(store, /getDoc\(doc\(db, COL_PROMOS, code\)\)/);
  assert.match(store, /export async function pullPromoCodesForPharmacy/);
  assert.match(store, /where\('scope', '==', pharmacyId\)/);
  // Persist + load both scrub the list (older builds cached enumeration).
  assert.equal((store.match(/promoCodes: \[\]/g) || []).length >= 2, true);
  assert.match(store, /orderContacts: \{\}, promoCodes: \[\]/);
});

test('hub applies a promo via the single-code fetch; ops suite pulls own scope', () => {
  const hub = read('DawayaUnifiedCommerceHub.tsx');
  assert.match(hub, /await fetchPromoCodeRule\(code\)/);
  const ops = read('DawayaPharmacyOpsSuite.tsx');
  assert.match(ops, /pullPromoCodesForPharmacy\(activePhId\)/);
});

test('every window.open _blank carries noopener (print window excepted)', () => {
  const root = new URL('../', import.meta.url);
  for (const name of readdirSync(root)) {
    if (!name.endsWith('.tsx') && !name.endsWith('.ts')) continue;
    const src = read(name);
    for (const m of src.matchAll(/window\.open\(([^)]*)\)/g)) {
      const args = m[1];
      if (!args.includes("'_blank'")) continue;
      if (args.includes("''")) continue; // about:blank print window needs its handle
      assert.ok(/noopener/.test(args) || /\.opener = null/.test(src), `${name}: ${m[0].slice(0, 90)}`);
    }
  }
});
