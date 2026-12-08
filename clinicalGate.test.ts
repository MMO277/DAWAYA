import assert from 'node:assert';
import { readConditions, applyGate, emergencyLine, isUnanswerableQuestion, UNKNOWN_REPLY_AR, CLOSE_AR } from './clinicalGate';

const med = (name: string, ing: string) => ({ tradeNameAr: name, tradeNameEn: name, ing, n: name });

// 1. The condition is read from the question before anything is composed.
assert.deepStrictEqual(readConditions('عندي برد وضغطي عالي، ينفع آخد كونجستال؟').map((c) => c.id), ['hypertension']);
assert.deepStrictEqual(readConditions('أنا حامل في الشهر التاني، عندي صداع').map((c) => c.id), ['pregnancy']);
assert.deepStrictEqual(readConditions('ابني عنده سنتين وحرارته 40').map((c) => c.id), ['child']);
assert.deepStrictEqual(readConditions('عايز فيتامين سي').length, 0);

// 2. Pseudoephedrine is removed for hypertension, and the lead line says why, first.
const bp = applyGate('عندي برد وضغطي عالي', [
  med('كونجستال', 'chlorpheniramine + paracetamol + pseudoephedrine'),
  med('بانادول', 'paracetamol'),
]);
assert.ok(bp.leadAr && bp.leadAr.startsWith('قبل أي دواء'), 'lead line must open the answer');
assert.strictEqual(bp.kept.length, 1);
assert.strictEqual(bp.kept[0].tradeNameAr, 'بانادول');
assert.ok(bp.removed.length === 1 && /سودوإيفيدرين/.test(bp.removed[0].becauseAr));

// 3. Ibuprofen is removed in pregnancy.
const preg = applyGate('أنا حامل، ينفع آخد بروفين؟', [
  med('بروفين', 'ibuprofen'),
  med('سيتال', 'paracetamol'),
]);
assert.strictEqual(preg.kept.length, 1);
assert.strictEqual(preg.kept[0].tradeNameAr, 'سيتال');

// 4. A febrile seizure leads with the emergency line, not a product list.
assert.ok((emergencyLine('ابني عنده سنتين وبيتشنج دلوقتي') || '').includes('123'));
assert.strictEqual(emergencyLine('عندي صداع بسيط'), null);

// 5. World questions get the fixed copy, never a guess.
assert.strictEqual(isUnanswerableQuestion('مين كسب ماتش الأهلي امبارح؟'), true);
assert.strictEqual(isUnanswerableQuestion('عندي حرارة وسخونية'), false);
assert.ok(UNKNOWN_REPLY_AR.includes('مش هخمّنها'));

// 6. The close is fixed copy, not an upsell.
assert.ok(CLOSE_AR.includes('راجع الصيدلي'));
assert.ok(!/الأرخص|الأفضل فيهم/.test(CLOSE_AR));

console.log('clinicalGate: all assertions passed');
