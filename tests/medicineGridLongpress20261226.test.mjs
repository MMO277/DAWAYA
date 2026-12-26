import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const medicines = readFileSync(new URL('../Medicines.tsx', import.meta.url), 'utf8');
const medicinePage = readFileSync(new URL('../MedicinePage.tsx', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('medicine grid is two side by side on phones', () => {
  assert.match(medicines, /grid dawaya-med-grid-two/);
  assert.match(styles, /@media \(max-width: 640px\)[\s\S]*?\.grid\.dawaya-med-grid-two \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
});

test('long press opens a small menu anchored to the card, not a bottom sheet', () => {
  assert.match(medicines, /setTimeout\(\(\) => openQuickMenu\(item, cardEl\), 480\)/);
  assert.match(medicines, /dawaya-quick-menu dawaya-quick-menu-\$\{quickMenu\.placement\}/);
  assert.match(medicines, /getBoundingClientRect\(\)/);
  assert.doesNotMatch(medicines, /bottom-sheet|dawaya-quick-sheet/);
  assert.match(styles, /\.dawaya-quick-menu \{[^}]*position: fixed/);
  assert.match(styles, /\.dawaya-quick-menu-below::before/);
  assert.match(styles, /\.dawaya-quick-menu-above::before/);
});

test('quick actions are real and cart stays behind its feature flag', () => {
  assert.match(medicines, /section=alternatives/);
  assert.match(medicines, /handleAddMedicineToProfile\(it\.i/);
  assert.match(medicines, /shareMedicine\(it\)/);
  const cartIdx = medicines.indexOf("addMedToUnifiedCart(it.i");
  assert.ok(cartIdx > 0);
  assert.match(medicines.slice(Math.max(0, cartIdx - 400), cartIdx), /shoppingAndCartEnabled && \(/);
});

test('long press does not also trigger the card navigation click', () => {
  assert.match(medicines, /suppressCardClickUntilRef\.current = Date\.now\(\) \+ 700/);
  assert.match(medicines, /if \(Date\.now\(\) < suppressCardClickUntilRef\.current\) return;/);
  assert.match(medicines, /onContextMenu=\{\(e\) => \{ e\.preventDefault\(\); openQuickMenu/);
});

test('alternatives shortcut scrolls to the alternatives box', () => {
  assert.match(medicinePage, /requestedSection !== 'alternatives'/);
  assert.match(medicinePage, /getElementById\('dawaya-alternatives-box'\)/);
});
