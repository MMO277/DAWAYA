import assert from 'node:assert/strict';
import { isRelevantToProfile, filterRelevantToProfile, relevanceFallback } from './productRelevance';
import type { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';

const item = (o: Partial<DawayaCompactIndexItem>): DawayaCompactIndexItem =>
  ({
    i: 'x', n: '', a: '', g: '', c: '', p: 20, op: null, b: '', f: '', r: '', s: '',
    k: 'analgesics_antipyretics', d: '', w: 0, u: '', ch: 0, v: 1,
    ...o,
  } as DawayaCompactIndexItem);

// The exact product that slipped into a cold answer: fish oil, a supplement.
const fishOil = item({ i: 'eg-1', a: 'اوميجراند', n: 'Amigraine', g: 'fish oil 400 mg+flax seed oil 400 mg+borage seed oil 400mg+vit e 30mg', k: 'vitamins_supplements', p: 105 });
const congestal = item({ i: 'eg-2', a: 'كونجستال', n: 'Congestal', g: 'paracetamol+chlorpheniramine+pseudoephedrine', k: 'respiratory_cold_allergy', w: 1, p: 30 });
const cetal = item({ i: 'eg-3', a: 'سيتال', n: 'Cetal', g: 'paracetamol(acetaminophen)', k: 'analgesics_antipyretics', w: 0, p: 24 });
const panadolCold = item({ i: 'eg-4', a: 'بنادول كولد', n: 'Panadol Cold', g: 'paracetamol+pseudoephedrine', k: 'respiratory_cold_allergy', w: 1, p: 40 });
const omeprazole = item({ i: 'eg-5', a: 'كنترولوك', n: 'Controloc', g: 'pantoprazole', k: 'gastrointestinal', p: 90 });

// 1. A supplement is never a cold treatment, however the search matched it.
assert.equal(isRelevantToProfile(fishOil, 'cold'), false, 'fish oil must not be relevant to a cold');

// 2. A cold combination product and a plain analgesic both are.
assert.equal(isRelevantToProfile(congestal, 'cold'), true);
assert.equal(isRelevantToProfile(cetal, 'cold'), true);
assert.equal(isRelevantToProfile(panadolCold, 'cold'), true);

// 3. A stomach drug is not a cold treatment, and a cold product is not an acidity treatment.
assert.equal(isRelevantToProfile(omeprazole, 'cold'), false);
assert.equal(isRelevantToProfile(congestal, 'acidity'), false);

// 4. Filtering keeps order and drops only the irrelevant.
const filtered = filterRelevantToProfile([congestal, fishOil, cetal], 'cold');
assert.deepEqual(filtered.kept.map((m) => m.i), ['eg-2', 'eg-3']);
assert.deepEqual(filtered.dropped.map((m) => m.i), ['eg-1']);

// 5. Fallback: with the decongestants blocked by the gate, a cold still gets paracetamol.
const catalogue = [fishOil, congestal, cetal, panadolCold, omeprazole];
const gateAllows = (m: DawayaCompactIndexItem) => (Number(m.w) & 1) === 0; // blood-pressure bit
const fallback = relevanceFallback(catalogue, 'cold', gateAllows, 3);
assert.deepEqual(fallback.map((m) => m.i), ['eg-3'], 'fallback must offer paracetamol and nothing else here');

// 6. An unknown profile filters nothing, so a new profile cannot silently empty a list.
assert.equal(isRelevantToProfile(fishOil, 'not_a_profile'), true);

// 7. Limit and duplicates.
const dup = [cetal, { ...cetal }, panadolCold];
assert.equal(relevanceFallback(dup, 'cold', () => true, 1).length, 1);

// 8. A respiratory-category product that is not a cold medicine (salbutamol syrup) is not relevant.
const salbutamol = item({ i: 'eg-6', a: 'اوبيشستال', n: 'Obestal', g: 'salbutamol', k: 'respiratory_cold_allergy', p: 20 });
assert.equal(isRelevantToProfile(salbutamol, 'cold'), false, 'salbutamol must not be a cold medicine');

// 9. A product carrying one cold ingredient plus something unrelated is not a cold medicine either.
const mixed = item({ i: 'eg-7', a: 'خلطة', n: 'Mix', g: 'paracetamol+orlistat', k: 'respiratory_cold_allergy', p: 20 });
assert.equal(isRelevantToProfile(mixed, 'cold'), false);

// 10. Ranking puts the symptom's own first-line ingredient ahead of a secondary one.
const ranked = relevanceFallback([congestal, cetal], 'cold', () => true, 3);
assert.equal(ranked[0].i, 'eg-3', 'plain paracetamol ranks ahead of a combination product');

console.log('productRelevance: all assertions passed');
