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

test('long press shows the medicine centred with choices underneath', () => {
  assert.match(medicines, /setTimeout\(\(\) => openQuickMenu\(item\), 480\)/);
  assert.match(medicines, /dawaya-quick-menu dawaya-quick-center/);
  assert.match(medicines, /dawaya-quick-preview/);
  assert.match(medicines, /dawaya-quick-choices/);
  // preview (medicine) comes before the choices in the markup
  assert.ok(medicines.indexOf('dawaya-quick-preview') < medicines.indexOf('dawaya-quick-choices'));
  assert.doesNotMatch(medicines, /bottom-sheet|dawaya-quick-sheet|quickMenu\.placement|quickMenu\.arrowX/);
  assert.match(styles, /\.dawaya-quick-center \{[\s\S]*?left: 50%;[\s\S]*?top: 50%;[\s\S]*?transform: translate\(-50%, -50%\)/);
  assert.doesNotMatch(styles, /dawaya-quick-menu-below|dawaya-quick-menu-above/);
});

test('main medicine card has no share/info/save top icons', () => {
  // only the commercial-registry card keeps its (different) top actions
  assert.equal((medicines.match(/dawaya-med-card-v3-top-actions/g) || []).length, 1);
  assert.doesNotMatch(medicines, /Top Action Icons Row/);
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
