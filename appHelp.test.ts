import assert from 'node:assert/strict';
import { tryAnswerLocallyWithMemory, createEmptyChatMemory } from './localClinicalChatEngine';
import type { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';
import { appHelpReply, hasMedicalCue } from './appHelp';
import { INTERNAL_REFUSAL_AR } from './internalDisclosure';

const item = (o: Partial<DawayaCompactIndexItem>): DawayaCompactIndexItem =>
  ({ i: 'x', n: '', a: '', g: '', c: '', p: 20, op: null, b: '', f: 'tablet', r: 'oral', s: '', k: 'analgesics_antipyretics', d: '', w: 0, u: '', ch: 0, v: 1, ...o } as DawayaCompactIndexItem);
const catalogue = [item({ i: 'eg-1', a: 'سيتال', n: 'Cetal', g: 'paracetamol(acetaminophen)', p: 24 })];
const answer = (q: string) => tryAnswerLocallyWithMemory(q, catalogue, createEmptyChatMemory()).replyText;

// The trade-off, pinned in both directions.

// A. Odd phrasings of real medical questions are never treated as app help and never refused.
const MEDICAL = [
  'عندى صداغ رهيب من امبارح',            // misspelled symptom
  'حاسس بوجع في بطني وعندي اسهال من الصبح', // dialect
  'ازيك يا دكتور، عندي حرارة وبرد',        // small talk mixed in
  'عايز حاجة للكحة',                      // no question mark
  'صداع ومش قادر',                        // half a sentence
];
for (const q of MEDICAL) {
  assert.equal(appHelpReply(q), null, `app help must not take a medical question: ${q}`);
  assert.ok(hasMedicalCue(q), `medical cue must be seen: ${q}`);
  const r = answer(q);
  assert.notEqual(r, INTERNAL_REFUSAL_AR, `a medical question must never be refused: ${q}`);
}

// B. Clearly non-medical app questions get a short useful line locally, never a refusal.
const APP = ['عندي مشكلة في العربية', 'التطبيق مش بيفتح', 'نسيت الباسورد', 'إزاي أسجل حساب', 'فين زر الإعدادات'];
for (const q of APP) {
  assert.equal(hasMedicalCue(q), false, `no medical cue expected: ${q}`);
  const line = appHelpReply(q);
  assert.ok(line, `app help expected: ${q}`);
  assert.ok(line!.length <= 200, `app help stays short: ${q}`);
  const r = tryAnswerLocallyWithMemory(q, catalogue, createEmptyChatMemory());
  assert.equal(r.handled, true, `app help must be answered locally, not by a model: ${q}`);
  assert.notEqual(r.replyText, INTERNAL_REFUSAL_AR, `app help is not a refusal: ${q}`);
  assert.ok(!/\*\*/.test(r.replyText), `no clinical headings on app help: ${q}`);
}
console.log('appHelp: all assertions passed');
