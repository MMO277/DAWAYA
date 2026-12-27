// Sources section (2026-12-27): references removed from side menu, top bar and
// awareness section; only a small footer «المصادر» link remains. Methodology
// page must not imply official endorsement or carry stale counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const layout = read('Layout.tsx');
const methodology = read('Methodology.tsx');
const legal = read('LegalPages.tsx');

test('Layout has no methodology entry in menu, top bar, drawer or footer', () => {
  assert.equal(layout.includes('/methodology'), false);
  assert.equal(layout.includes('موسوعة المصادر والمراجع'), false);
  assert.equal(layout.includes("'المراجع', 'References'"), false);
});

test('footer keeps a small sources link beside terms and privacy', () => {
  assert.match(layout, /to="\/sources"[^>]*fontSize: '0\.78rem'/);
  assert.match(layout, /'المصادر', 'Sources'/);
  assert.ok(layout.indexOf('to="/terms"') < layout.indexOf('to="/sources"'));
});

test('methodology page: no endorsement wording, stale counts or nurse academy', () => {
  for (const bad of ['المعتمدة', 'nurse-academy', 'Nurse Academy', 'أكاديمية التمريض', '26,572', '267 عبوة', '74 مادة', '17 مرجع']) {
    assert.equal(methodology.includes(bad), false, bad);
  }
  assert.match(methodology, /لا يعني أنها اعتمدت دوايا/);
  assert.match(methodology, /ALL_WEBSITE_SOURCES\.length\} مرجعاً/);
});

test('data source unified with rights page: eg-drugs CC BY 4.0 kept', () => {
  assert.match(methodology, /eg-drugs/);
  assert.match(methodology, /CC BY 4\.0/);
  assert.match(methodology, /to="\/sources"/);
  assert.match(legal, /eg-drugs/);
  assert.match(legal, /CC BY 4\.0/);
  assert.match(legal, /Mahmoud Mohamed/);
});
