import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Mostafa's rule (2026-12-26): every dropdown in Dawaya uses the one
// SmartChoiceSelect look he built — never the native Android <select> sheet.
const root = new URL('../', import.meta.url);
const tsxFiles = readdirSync(root).filter((f) => f.endsWith('.tsx'));

test('no native <select> anywhere in the app (SmartChoiceSelect only)', () => {
  const offenders = [];
  for (const file of tsxFiles) {
    if (file === 'SmartChoiceSelect.tsx') continue; // doc comment only
    const src = readFileSync(new URL(file, root), 'utf8');
    if (/<select[\s>]/.test(src)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test('account roles admin uses SmartChoiceSelect for role/pharmacy/warehouse/filters', () => {
  const src = readFileSync(new URL('AccountRolesAdmin.tsx', root), 'utf8');
  assert.match(src, /import SmartChoiceSelect from '\.\/SmartChoiceSelect'/);
  assert.equal((src.match(/<SmartChoiceSelect/g) || []).length, 5);
  assert.match(src, /modalTitle="اختر الدور"/);
  assert.match(src, /modalTitle="فلتر الأدوار"/);
  assert.match(src, /modalTitle="فلتر الحالات"/);
});

test('pharmacy followup and trust report dropdowns are unified too', () => {
  const followup = readFileSync(new URL('AdminPharmacyFollowup.tsx', root), 'utf8');
  assert.equal((followup.match(/<SmartChoiceSelect/g) || []).length, 2);
  const trust = readFileSync(new URL('TrustReportPage.tsx', root), 'utf8');
  assert.equal((trust.match(/<SmartChoiceSelect/g) || []).length, 2);
});
