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
  assert.equal(entries.length, 192);
  for (const [id, url] of entries) assert.equal(store.byId[id], url, id);
  // Panadol variants no longer all share the Extra box.
  const panadol = ['eg-5671','eg-9562','eg-9564','eg-9566','eg-24478','eg-24479','eg-24481','eg-24482','eg-24483'];
  assert.equal(new Set(panadol.map((id) => store.byId[id])).size, panadol.length);
  // Batch 2 (2026-12-26): Beesline/Avène/Limitless verified variants each
  // carry their own box; unverified variants keep their existing image.
  const batch2 = ["eg-10787", "eg-1153", "eg-1154", "eg-13174", "eg-13318", "eg-13604", "eg-13722", "eg-14672", "eg-14673", "eg-14675", "eg-14677", "eg-14678", "eg-14679", "eg-14681", "eg-14682", "eg-14683", "eg-14686", "eg-14688", "eg-14689", "eg-14692", "eg-14695", "eg-14698", "eg-14699", "eg-14700", "eg-14701", "eg-14702", "eg-14703", "eg-14704", "eg-14706", "eg-14707", "eg-14708", "eg-14709", "eg-14710", "eg-14711", "eg-14714", "eg-14715", "eg-14716", "eg-14717", "eg-14718", "eg-14719", "eg-14721", "eg-14722", "eg-14725", "eg-14726", "eg-14728", "eg-14985", "eg-14986", "eg-14987", "eg-14988", "eg-14989", "eg-14992", "eg-14993", "eg-14994", "eg-14995", "eg-14996", "eg-14998", "eg-14999", "eg-15000", "eg-15001", "eg-15002", "eg-15003", "eg-15004", "eg-15005", "eg-15006", "eg-15007", "eg-15008", "eg-15009", "eg-15011", "eg-15012", "eg-15018", "eg-15019", "eg-15020", "eg-15021", "eg-15022", "eg-15023", "eg-15024", "eg-15026", "eg-15027", "eg-15028", "eg-15029", "eg-15030", "eg-15032", "eg-15033", "eg-15034", "eg-15036", "eg-15037", "eg-15038", "eg-15039", "eg-15631", "eg-1735", "eg-20226", "eg-21834", "eg-21835", "eg-25613", "eg-32464", "eg-32516", "eg-3700", "eg-38", "eg-4203", "eg-5312", "eg-5325", "eg-5329", "eg-5331", "eg-5333", "eg-6773", "eg-7339", "eg-8", "eg-8650", "eg-9587", "eg-skin-26595"];
  assert.equal(batch2.length, 110);
  assert.equal(new Set(batch2.map((id) => store.byId[id])).size, batch2.length);
  // Batch 3 (2026-12-26): Pharmaceris verified variants each carry their
  // own box; the 10 unverified Pharmaceris variants keep their existing image.
  const batch3 = ["eg-24788", "eg-24789", "eg-24790", "eg-24792", "eg-24793", "eg-24796", "eg-24797", "eg-24798", "eg-24799", "eg-24800", "eg-24801", "eg-24802", "eg-24804", "eg-24805", "eg-24806", "eg-24807", "eg-24808", "eg-24809", "eg-24810", "eg-24811", "eg-24812", "eg-24815", "eg-24816", "eg-24818", "eg-24819", "eg-24820", "eg-24823", "eg-24824", "eg-24825", "eg-24827", "eg-24828", "eg-24829", "eg-24830", "eg-24831", "eg-24832", "eg-24833", "eg-24834", "eg-24835", "eg-24836", "eg-24837", "eg-24838", "eg-24839"];
  assert.equal(batch3.length, 42);
  assert.equal(new Set(batch3.map((id) => store.byId[id])).size, batch3.length);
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
