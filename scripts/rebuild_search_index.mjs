// Rebuild the search index's ingredient and category fields from the original
// catalogue chunk files.
//
// The index had drifted: for records whose catalogue entry has no active
// ingredient it carried an invented English descriptor ("Pharmaceutical / Medical
// Care Formulation", "Dermatological Hair & Scalp Care Complex"), and it showed a
// pharmaceutical category on 1,131 records the catalogue marks غير مصنف. Both were
// visible to visitors. Everything else in the index (names, barcode, price,
// dosage form, route, therapeutic class, the 25 hand-added skincare rows) is left
// exactly as it is.
//
//   node scripts/rebuild_search_index.mjs            # rewrite public/data/...
//   node scripts/rebuild_search_index.mjs --check    # report only, no write

import fs from 'fs';
import path from 'path';

const root = path.resolve(import.meta.dirname, '..');
const indexPath = path.join(root, 'public/data/dawaya_medicines_search_index.json');
const chunkDir = path.join(root, 'public/data/chunks');
const check = process.argv.includes('--check');

const MISSING_GENERIC = /^غير متوفر/;
const UNCLASSIFIED = 'غير مصنف / Unclassified';

const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const catalogue = new Map();
for (const file of fs.readdirSync(chunkDir).filter((f) => /^meds_chunk_\d+\.json$/.test(f))) {
  for (const rec of JSON.parse(fs.readFileSync(path.join(chunkDir, file), 'utf8'))) {
    catalogue.set(rec.id, rec);
  }
}

let ingredientChanged = 0;
let categoryChanged = 0;
let untouched = 0;
const rebuilt = index.map((item) => {
  const rec = catalogue.get(item.i);
  if (!rec) {
    untouched += 1; // hand-added rows that exist only in the index
    return item;
  }
  const generic = rec.genericName && !MISSING_GENERIC.test(rec.genericName) ? rec.genericName : '';
  const category =
    rec.pharmaceuticalCategory && rec.pharmaceuticalCategory !== UNCLASSIFIED
      ? rec.pharmaceuticalCategory
      : '';
  const next = { ...item };
  if (next.g !== generic) {
    ingredientChanged += 1;
    next.g = generic;
  }
  if (next.d !== category) {
    categoryChanged += 1;
    next.d = category;
  }
  return next;
});

const catalogueRows = rebuilt.filter((i) => /^eg-\d+$/.test(i.i)).length;
console.log(
  `${check ? '[check] ' : ''}index rows ${index.length} | catalogue rows ${catalogueRows} | ` +
    `ingredient fixed ${ingredientChanged} | category fixed ${categoryChanged} | ` +
    `rows kept as-is ${untouched}`
);
if (!check) {
  fs.writeFileSync(indexPath, JSON.stringify(rebuilt));
  console.log(`wrote ${indexPath}`);
}
