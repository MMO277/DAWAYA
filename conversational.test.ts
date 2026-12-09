import assert from 'node:assert/strict';
import { tryAnswerLocallyWithMemory, createEmptyChatMemory } from './localClinicalChatEngine';
import type { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';
import { conversationalReply } from './conversational';
import { classifyQuestion } from './questionShape';
import { INTERNAL_REFUSAL_AR } from './internalDisclosure';

const item = (o: Partial<DawayaCompactIndexItem>): DawayaCompactIndexItem =>
  ({ i: 'x', n: '', a: '', g: '', c: '', p: 20, op: null, b: '', f: 'tablet', r: 'oral', s: '', k: 'analgesics_antipyretics', d: '', w: 0, u: '', ch: 0, v: 1, ...o } as DawayaCompactIndexItem);
const catalogue = [item({ i: 'eg-1', a: 'سيتال', n: 'Cetal', g: 'paracetamol(acetaminophen)', p: 24 })];
const answer = (q: string) => tryAnswerLocallyWithMemory(q, catalogue, createEmptyChatMemory()).replyText;

// 1. Small talk gets a short human line: handled locally, no headings, no medicine, no price.
const SMALL = ['ازيك', 'السلام عليكم', 'صباح الخير', 'شكرا', 'متشكر', 'تسلم', 'سلام', 'باي', 'انت مين', 'اخبارك'];
for (const q of SMALL) {
  assert.ok(conversationalReply(q), `small talk must be recognised: ${q}`);
  const r = answer(q);
  assert.ok(r && r !== INTERNAL_REFUSAL_AR, `must be answered, not refused: ${q}`);
  assert.ok(!/\*\*/.test(r), `no headings on small talk: ${q}`);
  assert.ok(!/سيتال|كونجستال|باراسيتامول|قرص|ج\.م|جرعة/.test(r), `no prescription on small talk: ${q}`);
  assert.ok(r.length <= 160, `small talk stays short: ${q}`);
}

// 2. The classifier has a conversational class and it resolves below the clinical ones.
const shapeOf = (q: string) => classifyQuestion({ question: q, symptomMatched: false, conditions: [], namedProducts: [] }).shape;
assert.equal(shapeOf('ازيك'), 'conversational');
assert.equal(shapeOf('شكرا'), 'conversational');
assert.notEqual(shapeOf('عندي رشح وزكام'), 'conversational');

// 3. Two different questions do not open with the same sentence.
const OPENINGS = ['ازيك', 'شكرا', 'سلام', 'انت مين', 'اخبارك'].map((q) => answer(q).split(/(?<=[.؟!])\s/)[0].trim());
assert.equal(new Set(OPENINGS).size, OPENINGS.length, `openings must differ: ${JSON.stringify(OPENINGS)}`);

// 3b. A greeting carrying a symptom is a symptom question, never small talk.
assert.equal(conversationalReply('ازيك يا دكتور، عندي حرارة وبرد'), null);
assert.notEqual(answer('ازيك يا دكتور، عندي حرارة وبرد'), 'كويس الحمد لله. قولي إنت أخبارك إيه وصحتك عاملة إيه؟');

// 4. Real questions still go the clinical way, with the medicine after the non-drug measures.
const headache = answer('عندي صداع');
assert.ok(headache.indexOf('تعمل إيه') < headache.indexOf('لو احتجت دوا'), 'non-drug measures come before the medicine');
assert.ok(headache.indexOf('اشرب مية') < headache.indexOf('سيتال'), 'fluids before the painkiller');
assert.ok(headache.indexOf('تتجنب') < headache.indexOf('لو احتجت دوا'), 'the medicine is offered after what to avoid');
console.log('conversational: all assertions passed');
