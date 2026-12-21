import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('counts: 26,572 medicines / 26,597 index rows / 26,595 canonical pages', () => {
  const index = JSON.parse(read('public/data/dawaya_medicines_search_index.json'));
  assert.equal(index.length, 26597);
  assert.equal(index.filter((x) => x.i.startsWith('eg-skin-')).length, 25);
  const sitemap = read('public/sitemap-medicines.xml');
  assert.equal((sitemap.match(/\/medicine\//g) || []).length, 26595);
  assert.ok(!sitemap.includes('/medicine/eg-11247'));
  assert.ok(!sitemap.includes('/medicine/eg-11248'));
  const counts = read('catalogCounts.ts');
  assert.match(counts, /CATALOGUE_MEDICINE_COUNT = 26572/);
  assert.match(counts, /CATALOGUE_INDEX_ROW_COUNT = 26597/);
  assert.match(counts, /CATALOGUE_CANONICAL_PAGE_COUNT = 26595/);
  // No stale wrong count in other languages.
  assert.ok(!read('i18n.tsx').includes('26.562'));
  assert.ok(!read('i18n.tsx').includes('26 562'));
});

test('eg-2: syrups are different-form, never exact alternatives', async () => {
  const { findMedicine, medicineArticle } = await import('../functions/_seo/medicine.js');
  const env = {
    ASSETS: {
      fetch: async (url) => {
        try {
          const body = readFileSync(new URL(`../public${url.pathname}`, import.meta.url), 'utf8');
          return { ok: true, json: async () => JSON.parse(body) };
        } catch {
          return { ok: false, json: async () => null };
        }
      },
    },
  };
  const eg2 = await findMedicine(env, 'https://dawaya.online', 'eg-2');
  assert.ok(eg2 && eg2.alt.length > 0);
  for (const alt of eg2.alt) {
    assert.equal(alt.x, 0, `${alt.i} must not be an exact equivalent of eg-2 tablets`);
    assert.ok(alt.fm, 'alternative carries its dosage form label');
  }
  const html = medicineArticle(eg2, 'https://dawaya.online/medicine/eg-2');
  assert.match(html, /لا يوجد بديل مطابق تمامًا/);
  assert.match(html, /ليست بديلًا تلقائيًا/);
  assert.match(read('MedicinePage.tsx'), /لا يوجد بديل مطابق تمامًا مسجل لهذا الدواء/);
});

test('accessibility: touch targets, focus, modal focus management, labels', () => {
  const css = read('styles.css');
  assert.match(css, /min-height: 44px/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  const onboarding = read('OnboardingTour.tsx');
  assert.match(onboarding, /aria-labelledby="dawaya-onboarding-title"/);
  assert.match(onboarding, /previouslyFocusedRef/);
  assert.match(read('DawayaDialogHost.tsx'), /previouslyFocused/);
  assert.match(read('ChronicCareClinic.tsx'), /htmlFor="hba1c-input"/);
  assert.match(read('Medicines.tsx'), /aria-label=\{isAr \? `حفظ /);
});
