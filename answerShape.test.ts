import assert from 'node:assert/strict';
import { tryAnswerLocallyWithMemory, createEmptyChatMemory } from './localClinicalChatEngine';
import type { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';

const item = (o: Partial<DawayaCompactIndexItem>): DawayaCompactIndexItem =>
  ({ i: 'x', n: '', a: '', g: '', c: '', p: 20, op: null, b: '', f: 'tablet', r: 'oral', s: '', k: 'analgesics_antipyretics', d: '', w: 0, u: '', ch: 0, v: 1, ...o } as DawayaCompactIndexItem);

const cetal = item({ i: 'eg-1', a: 'سيتال', n: 'Cetal', g: 'paracetamol(acetaminophen)', p: 24 });
const congestal = item({ i: 'eg-2', a: 'كونجستال', n: 'Congestal', g: 'chlorpheniramine+paracetamol(acetaminophen)+pseudoephedrine', k: 'respiratory_cold_allergy', w: 1, p: 50 });
const panadol = item({ i: 'eg-3', a: 'بانادول', n: 'Panadol', g: 'paracetamol(acetaminophen)', p: 30 });
const catalogue = [cetal, congestal, panadol];

// 1. The four sections appear in this order, every time.
const plain = tryAnswerLocallyWithMemory('عندي رشح وزكام وحرارة خفيفة، آخد إيه؟', catalogue, createEmptyChatMemory()).replyText;
const order = ['**إيه ده؟**', '**تعمل إيه؟**', '**تتجنب إيه وليه؟**', '**امتى ترجع للدكتور؟**'].map((h) => plain.indexOf(h));
assert.ok(order.every((idx) => idx >= 0), 'all four headings must be present');
assert.deepEqual([...order].sort((a, b) => a - b), order, 'headings must keep their order');

// 2. The routine close is gone: the escalation section carries the timing now.
assert.ok(!/راجع الصيدلي أو الدكتور/.test(plain), 'the duplicate routine close must not appear');

// 3. Ingredients are Arabic with the English once, spaced.
assert.ok(/باراسيتامول \(paracetamol\)/.test(plain), 'ingredients must be formatted');

// 4. A plain answer does not lecture about blood pressure.
assert.ok(!/ضغط عالي/.test(plain), 'no blood-pressure note when no condition was mentioned');

// 5. A blood-pressure answer does, and offers no decongestant.
const bp = tryAnswerLocallyWithMemory('عندي برد وضغطي عالي، ينفع آخد كونجستال؟', catalogue, createEmptyChatMemory()).replyText;
assert.ok(/سودوإيفيدرين أو فينيلفرين/.test(bp), 'the avoidance note must appear when the gate removed a decongestant');
assert.ok(!/كونجستال/.test(bp.split('**تتجنب')[0]), 'no decongestant product may be offered');

console.log('answerShape: all assertions passed');

// Escalation blocks must contain only clauses that belong to the question actually asked. This is
// the assertion that would have caught convulsion advice leaking into a plain cold answer.
const ESCALATION_ONLY = /(تشنج|متديلهوش|لازم طبيب يشوفه)/;
const NOT_ASKED: Array<[string, string]> = [
  ['plain cold', 'عندي رشح وزكام، آخد إيه؟'],
  ['fever', 'عندي حرارة خفيفة'],
  ['acidity', 'عندي حموضة'],
  ['headache', 'عندي صداع'],
  ['product', 'بكام سيتال؟'],
];
for (const [label, question] of NOT_ASKED) {
  const reply = tryAnswerLocallyWithMemory(question, catalogue, createEmptyChatMemory()).replyText;
  assert.ok(!ESCALATION_ONLY.test(reply), `${label}: an emergency clause appeared in an answer where no emergency was asked`);
}

// And when it is an emergency, the clauses are there.
const seizure = tryAnswerLocallyWithMemory('ابني عنده حرارة وبيتشنج دلوقتي', catalogue, createEmptyChatMemory()).replyText;
assert.ok(/تشنج/.test(seizure), 'the seizure answer must name the convulsion');
assert.ok(/123/.test(seizure), 'the seizure answer must lead with the emergency number');

// A pregnancy question carries the pregnancy clause; a cold question does not.
const preg = tryAnswerLocallyWithMemory('أنا حامل وعندي صداع', catalogue, createEmptyChatMemory()).replyText;
assert.ok(/الحمل/.test(preg), 'the pregnancy answer must say pregnancy');
const cold = tryAnswerLocallyWithMemory('عندي رشح وزكام، آخد إيه؟', catalogue, createEmptyChatMemory()).replyText;
assert.ok(!/حامل|الحمل/.test(cold), 'a plain cold answer must not mention pregnancy');

console.log('answerShape: escalation-scope assertions passed');
