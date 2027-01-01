import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { oralDose, injectionCheck, suppositoryOptions, dropsDose, tabletDose } from '../pediatricDoseCore.mjs';

test('paracetamol high regimen never exceeds 15 mg/kg single', () => {
  const r = oralDose({ weightKg: 12, mgPerKgPerDay: 60, dosesPerDay: 4, mgPerMl: 50, maxSingleMgPerKg: 15, maxMgPerDay: 4000 });
  assert.equal(r.singleMg, 180); assert.equal(r.syringeMl, 3.6);
  // even a wrong 3-dose split is capped at 15 mg/kg, not 20
  const wrong = oralDose({ weightKg: 12, mgPerKgPerDay: 60, dosesPerDay: 3, mgPerMl: 50, maxSingleMgPerKg: 15 });
  assert.equal(wrong.singleMg, 180); assert.equal(wrong.capped, true);
});
test('cetirizine capped at 5 mg/day regardless of weight', () => {
  for (const w of [30, 40]) {
    const r = oralDose({ weightKg: w, mgPerKgPerDay: 0.25, dosesPerDay: 1, mgPerMl: 1, maxMgPerDay: 5 });
    assert.equal(r.totalMgPerDay, 5); assert.equal(r.syringeMl, 5);
  }
});
test('augmentin 457 calculated on amoxicillin 400/5 component', () => {
  // 20 kg, 45 mg/kg/day amoxicillin in 2 doses = 450 mg, 80 mg/mL -> 5.625 -> 5.6 mL
  const r = oralDose({ weightKg: 20, mgPerKgPerDay: 45, dosesPerDay: 2, mgPerMl: 80 });
  assert.equal(r.singleMg, 450); assert.equal(r.exactMl, 5.63); assert.equal(r.syringeMl, 5.6);
  assert.equal(r.deliveredMg, 448);
});
test('azithromycin/cefixime absolute caps', () => {
  assert.equal(oralDose({ weightKg: 60, mgPerKgPerDay: 10, dosesPerDay: 1, mgPerMl: 40, maxMgPerDay: 500 }).totalMgPerDay, 500);
  assert.equal(oralDose({ weightKg: 60, mgPerKgPerDay: 8, dosesPerDay: 1, mgPerMl: 20, maxMgPerDay: 400 }).totalMgPerDay, 400);
});
test('ceftriaxone reference example with displacement', () => {
  const r = injectionCheck({ weightKg: 12, prescribedMgPerKg: 50, basis: 'perDay', dosesPerDay: 2, vialMg: 1000, diluentAddedMl: 9.6, finalVolumeMl: 10, maxMgPerKgPerDay: 75, maxMgPerDay: 2000, dilutionFinalMl: 20 });
  assert.equal(r.singleMg, 300); assert.equal(r.concentrationMgPerMl, 100);
  assert.equal(r.drawMl, 3); assert.equal(r.displacementMl, 0.4);
  assert.equal(r.dilution.concentrationMgPerMl, 15); assert.deepEqual(r.warnings, []);
});
test('IV paracetamol and ondansetron reference examples', () => {
  const p = injectionCheck({ weightKg: 12, prescribedMgPerKg: 15, basis: 'perDose', dosesPerDay: 4, vialMg: 1000, finalVolumeMl: 100, maxMgPerKgPerDay: 75 });
  assert.equal(p.singleMg, 180); assert.equal(p.drawMl, 18);
  const o = injectionCheck({ weightKg: 12, prescribedMgPerKg: 0.1, basis: 'perDose', dosesPerDay: 1, vialMg: 4, finalVolumeMl: 2, maxMgPerDay: 4 });
  assert.equal(o.singleMg, 1.2); assert.equal(o.drawMl, 0.6);
});
test('injection exceedance is warned, not hidden', () => {
  const r = injectionCheck({ weightKg: 12, prescribedMgPerKg: 100, basis: 'perDay', dosesPerDay: 2, vialMg: 1000, diluentAddedMl: 10, finalVolumeMl: 9, maxMgPerKgPerDay: 75, maxMgPerDay: 2000 });
  assert.ok(r.warnings.includes('overMgPerKgPerDay'));
  assert.ok(r.warnings.includes('finalLessThanDiluent'));
});
test('suppository never cut, drops need leaflet drops/mL, tablets exact only', () => {
  const s = suppositoryOptions({ weightKg: 12, targetMgPerKg: 15, strengthsMg: [250, 125] });
  assert.equal(s.targetMg, 180); assert.equal(s.cutAllowed, false);
  assert.deepEqual(s.options.map((o) => o.strengthMg), [125, 250]);
  assert.equal(dropsDose({ doseMg: 2.5, mgPerMl: 1 }).drops, null);
  assert.equal(dropsDose({ doseMg: 2.5, mgPerMl: 1, dropsPerMl: 20 }).drops, 50);
  assert.equal(tabletDose({ doseMg: 250, tabletMg: 250 }).usable, true);
  assert.equal(tabletDose({ doseMg: 125, tabletMg: 250 }).usable, false);
  assert.equal(tabletDose({ doseMg: 125, tabletMg: 250, scored: true }).tablets, 0.5);
});
test('UI gates results behind confirmation and labels injection as verification', () => {
  const ui = readFileSync(new URL('../PediatricForms.tsx', import.meta.url), 'utf8');
  const helper = readFileSync(new URL('../PediatricHelper.tsx', import.meta.url), 'utf8');
  assert.match(ui, /تحقق من جرعة موصوفة/);
  assert.match(ui, /ممنوع تقطيع اللبوس/);
  assert.match(ui, /الليدوكايين/);
  assert.match(helper, /PediatricForms/);
  const data = readFileSync(new URL('../pediatricData.ts', import.meta.url), 'utf8');
  assert.match(data, /basisMgPer5ml: 400/);
  assert.match(data, /maxSingleMgPerKg: 15/);
});
