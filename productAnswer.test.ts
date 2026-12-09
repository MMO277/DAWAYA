import assert from 'node:assert/strict';
import { findNamedProducts, buildProductAnswer, buildComparisonAnswer, productNameCandidates } from './productAnswer';
import type { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';

const item = (o: Partial<DawayaCompactIndexItem>): DawayaCompactIndexItem =>
  ({ i: 'x', n: '', a: '', g: '', c: '', p: 20, op: null, b: '', f: 'tablet', r: 'oral', s: '', k: 'respiratory_cold_allergy', d: '', w: 0, u: '', ch: 0, v: 1, ...o } as DawayaCompactIndexItem);

const nightTime = item({ i: 'eg-1', a: 'نايت تايم ليكويد', n: 'Night Time Liquid', g: 'paracetamol-pseudoephedr.-chlorphenir.i', p: 85, w: 1 });
const cetal = item({ i: 'eg-2', a: 'سيتال', n: 'Cetal', g: 'paracetamol(acetaminophen)', k: 'analgesics_antipyretics', p: 24 });
const congestal = item({ i: 'eg-3', a: 'كونجستال', n: 'Congestal', g: 'chlorpheniramine+paracetamol(acetaminophen)+pseudoephedrine', p: 50, w: 1 });
const comtrex = item({ i: 'eg-4', a: 'كومتركس', n: 'Comtrex', g: 'brompheniramine+paracetamol(acetaminophen)+pseudoephedrine', p: 62, w: 1 });
const catalogue = [nightTime, cetal, congestal, comtrex];

// A medicine named in the question is found, and a condition word is not mistaken for one.
const named = findNamedProducts('ينفع آخد نايت تايم ليكويد وأنا عندي ضغط عالي؟', catalogue, 3);
assert.equal(named.length, 1);
assert.equal(named[0].i, 'eg-1');
assert.equal(findNamedProducts('عندي ضغط عالي وسكر', catalogue, 3).length, 0);

// The product answer names the product, its actives and its price, and gives the safety line.
const answer = buildProductAnswer(nightTime, 'ينفع آخد نايت تايم ليكويد وأنا عندي ضغط عالي؟', [cetal]);
assert.ok(/نايت تايم ليكويد/.test(answer));
assert.ok(/باراسيتامول \(paracetamol\)/.test(answer), 'actives are formatted, not raw');
assert.ok(/85 ج\.م/.test(answer));
assert.ok(/تبعد عنه/.test(answer), 'a product with a recorded warning must be discouraged');
assert.ok(/سيتال/.test(answer), 'a safe alternative is offered');
assert.ok(!/جهزتلك/.test(answer), 'never a profile card');

// A product with no warning for the condition still tells the reader to confirm.
const safe = buildProductAnswer(cetal, 'ينفع آخد سيتال وأنا عندي ضغط عالي؟', []);
assert.ok(/مفيش تحذير مسجّل/.test(safe));

// A comparison names both, gives the price difference and picks one when one is unsafe.
const cmp = buildComparisonAnswer(congestal, comtrex, 'أيهما أفضل كونجستال ولا كومتركس؟');
assert.ok(/كونجستال/.test(cmp) && /كومتركس/.test(cmp));
assert.ok(/أرخص/.test(cmp));
const cmpBp = buildComparisonAnswer(congestal, cetal, 'كونجستال ولا سيتال وأنا عندي ضغط عالي؟');
assert.ok(/سيتال/.test(cmpBp) && /تحذير/.test(cmpBp));

// Candidates are word runs, longest first.
const cands = productNameCandidates('ينفع آخد نايت تايم ليكويد');
assert.ok(cands.some((c) => /نايت تايم ليكويد/.test(c)));

// The escalation invariant: one sentence in a product answer when a condition was read, and none
// in a comparison (a decision on record, not an omission).
assert.ok(/راجع الدكتور/.test(answer), 'a product answer with a condition must carry one escalation sentence');
const noCondition = buildProductAnswer(cetal, 'بكام سيتال؟', []);
assert.ok(!/راجع الدكتور/.test(noCondition), 'a product answer with no condition carries no escalation line');
assert.ok(!/راجع الدكتور/.test(cmp), 'a comparison answer carries no escalation line');

// The factual shape is one sentence: no blocks, no escalation, no card.
const factual = buildProductAnswer(cetal, 'إيه الباراسيتامول؟', [], { concise: true });
assert.equal(factual.split('\n').length, 1, 'a factual answer is a single line');
assert.ok(!/راجع الدكتور/.test(factual));
assert.ok(/باراسيتامول \(paracetamol\)/.test(factual));
assert.ok(/من المسكنات/.test(factual), 'it says what class the medicine belongs to');

console.log('productAnswer: all assertions passed');
