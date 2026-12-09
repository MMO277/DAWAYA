import assert from 'node:assert/strict';
import { classifyQuestion, shouldShowSectionLabels } from './questionShape';

const shape = (question: string, symptomMatched = false, conditions: string[] = [], namedProducts: string[] = []) =>
  classifyQuestion({ question, symptomMatched, conditions, namedProducts }).shape;

// A factual question is a sentence, not five sections.
assert.equal(shape('إيه الباراسيتامول؟'), 'factual');

// A product question wants the product.
assert.equal(shape('بكام سيتال؟', false, [], ['سيتال']), 'factual'); // a price question is one sentence

// Naming two products and asking which is better wants a comparison.
assert.equal(shape('أيهما أفضل كونجستال ولا كومتركس؟', false, [], ['كونجستال', 'كومتركس']), 'comparison');

// A symptom question keeps the safety structure.
assert.equal(shape('عندي رشح وزكام، آخد إيه؟', true), 'symptom');

// A symptom plus a condition is the safest clinical shape.
assert.equal(shape('عندي برد وضغطي عالي', true, ['hypertension']), 'symptom_condition');

// An emergency always wins, whatever else matched.
assert.equal(shape('ابني بيتشنج دلوقتي', true, ['child'], ['سيتال']), 'emergency');

// A medicine named with a condition, and no symptom, is a product question with safety.
assert.equal(shape('ينفع آخد نايت تايم ليكويد وأنا عندي ضغط عالي؟', false, ['hypertension'], ['نايت تايم ليكويد']), 'product');

// Ambiguity resolves upward: a question that could be a symptom is treated as one.
assert.equal(shape('عندي صداع، ينفع آخد بروفين؟', true, [], ['بروفين']), 'symptom');

// Nothing matched.
assert.equal(shape('صباح الخير'), 'conversational'); // small talk is its own class, below every clinical shape

// Structure appears only when the answer is long enough to need it.
assert.equal(shouldShowSectionLabels(200), false);
assert.equal(shouldShowSectionLabels(600), false);
assert.equal(shouldShowSectionLabels(480), false);
assert.equal(shouldShowSectionLabels(880), false);
assert.equal(shouldShowSectionLabels(1200), true);

console.log('questionShape: all assertions passed');
