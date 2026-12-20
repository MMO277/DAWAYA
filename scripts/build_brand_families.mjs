/**
 * Builds the per-family data file a brand page reads at request time.
 *
 * The brand page needs every product that shares an active ingredient, not the
 * four-item `alt` list the shards carry for each medicine page. Reading 27 chunk
 * files per request is not an option, so the family is written once, here, next
 * to the SSR shards, and regenerated whenever the catalogue changes - the same
 * deal the sitemap and the shards already make.
 *
 * Output: public/data/ssr/family-<key>.json
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHUNKS = path.join(ROOT, 'public', 'data', 'chunks');
const OUT = path.join(ROOT, 'public', 'data', 'ssr');

const FAMILIES = [
  {
    key: 'fexofenadine',
    ingredient: 'fexofenadine',
    // The Telfast packs themselves, in the order the page shows them.
    own: ['eg-11246', 'eg-11247', 'eg-11248', 'eg-31471'],
  },
];

const FORM_AR = {
  tablet: 'أقراص',
  capsule: 'كبسولات',
  suspension: 'شراب / معلق',
};

function readCatalogue() {
  const items = [];
  for (const file of fs.readdirSync(CHUNKS).sort()) {
    if (!file.endsWith('.json')) continue;
    const parsed = JSON.parse(fs.readFileSync(path.join(CHUNKS, file), 'utf8'));
    if (Array.isArray(parsed)) items.push(...parsed);
  }
  return items;
}

// One imported record lost the slash in its Arabic name ("تلفاست 60120مجم").
// The English name still carries it, so the display name is restored from that
// rather than left wrong on a page whose whole point is the family.
function arabicName(item) {
  const name = item.brandNameAr || item.brandNameEn || item.id;
  const english = item.brandNameEn || '';
  const match = /(\d{2,3})\/(\d{2,3})/.exec(english);
  if (match && name.includes(`${match[1]}${match[2]}`)) {
    return name.replace(`${match[1]}${match[2]}`, `${match[1]}/${match[2]}`);
  }
  return name;
}

function toRow(item) {
  return {
    i: item.id,
    n: arabicName(item),
    en: item.brandNameEn || '',
    st: item.strength || '',
    fm: item.dosageForm || '',
    fmAr: FORM_AR[item.dosageForm] || '',
    p: typeof item.priceEgp === 'number' ? item.priceEgp : 0,
    op: typeof item.oldPriceEgp === 'number' ? item.oldPriceEgp : 0,
    mf: item.manufacturer || '',
    upd: item.lastPriceUpdate || '',
    act: item.activeIngredients || [],
  };
}

const catalogue = readCatalogue();
console.log(`catalogue: ${catalogue.length} products`);

for (const family of FAMILIES) {
  const own = family.own
    .map((id) => catalogue.find((item) => item.id === id))
    .filter(Boolean)
    .map(toRow);

  const ownIds = new Set(family.own);
  const alternatives = catalogue
    .filter((item) => !ownIds.has(item.id))
    .filter((item) => (item.activeIngredients || []).some((x) => String(x).toLowerCase() === family.ingredient))
    // Fexofenadine-only: a fexofenadine + pseudoephedrine product is a different
    // medicine with different warnings, and it does not belong in a list of
    // same-ingredient substitutes.
    .filter((item) => (item.activeIngredients || []).length === 1)
    .map(toRow)
    .sort((a, b) => a.p - b.p || a.n.localeCompare(b.n, 'ar'));

  const payload = {
    key: family.key,
    ingredient: family.ingredient,
    generatedAt: new Date().toISOString().slice(0, 10),
    own,
    alternatives,
  };

  const target = path.join(OUT, `family-${family.key}.json`);
  fs.writeFileSync(target, `${JSON.stringify(payload, null, 0)}\n`);
  console.log(
    `${path.relative(ROOT, target)}: ${own.length} own, ${alternatives.length} alternatives`,
  );
}
