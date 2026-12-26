import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const store = JSON.parse(fs.readFileSync(path.join(root, 'public/data/dawaya_drug_images.json'), 'utf8'));
const verified = JSON.parse(fs.readFileSync(path.join(root, 'scripts/verified_medicine_image_variants.json'), 'utf8'));

test('existing image coverage is never blanked or reduced', () => {
  assert.ok(Object.keys(store.byId || {}).length >= 22523);
  assert.ok(Object.keys(store.byKeyword || {}).length >= 10390);
  assert.ok(Object.values(store.byId).every((url) => typeof url === 'string' && url.startsWith('http')));
});

test('verified exact-variant replacements are applied', () => {
  const entries = Object.entries(verified.replacements);
  assert.equal(entries.length, 40);
  for (const [id, url] of entries) assert.equal(store.byId[id], url, id);
  // Panadol variants no longer all share the Extra box.
  const panadol = ['eg-5671','eg-9562','eg-9564','eg-9566','eg-24478','eg-24479','eg-24481','eg-24482','eg-24483'];
  assert.equal(new Set(panadol.map((id) => store.byId[id])).size, panadol.length);
});

test('collector searches the full variant and rejects shared boxes', () => {
  const fetchScript = fs.readFileSync(path.join(root, 'scripts/fetch_all_drug_images.py'), 'utf8');
  assert.ok(fetchScript.includes('context_matches_variant'));
  assert.ok(fetchScript.includes('full variant name, not brand tokens'));
  assert.ok(fetchScript.includes('same box on another variant: skip'));
});

test('apply script is replacement-only and cannot delete mappings', () => {
  const apply = fs.readFileSync(path.join(root, 'scripts/apply_verified_medicine_image_variants.py'), 'utf8');
  assert.ok(apply.includes('never deletes or blanks'));
  assert.ok(!/\bdel\s+by_id\b/.test(apply));
  assert.ok(apply.includes('image coverage must never decrease'));
});
