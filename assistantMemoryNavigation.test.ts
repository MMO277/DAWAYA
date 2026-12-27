import assert from 'node:assert/strict';
import {
  createEmptyChatMemory,
  recordSuggestedMedsInMemory,
  tryAnswerLocallyWithMemory,
} from './localClinicalChatEngine';
import type { DawayaCompactIndexItem } from './dawayaDrugDatabaseService';

const item = (o: Partial<DawayaCompactIndexItem>): DawayaCompactIndexItem =>
  ({ i: 'x', n: '', a: '', g: '', c: '', p: 20, op: null, b: '', f: 'tablet', r: 'oral', s: '', k: 'gastrointestinal', d: '', w: 0, u: '', ch: 0, v: 1, ...o } as DawayaCompactIndexItem);

// Mostafa's exact story: bloating -> correct suggestions -> «وديني صفحة الدوا اللي قلت عليه»
// must return the SAME medicines, never Allerest (cold/sinus).
const duspa = item({ i: 'eg-duspa', a: 'دوسبا', n: 'Duspatalin', g: 'mebeverine' });
const ospa = item({ i: 'eg-ospa', a: 'أوسبافيرين', n: 'Ospaverin', g: 'mebeverine' });
const dentinox = item({ i: 'eg-dentinox', a: 'دنتينوكس', n: 'Dentinox', g: 'dimeticone' });
const allerest = item({ i: 'eg-allerest', a: 'الليرست', n: 'Allerest', g: 'chlorpheniramine+paracetamol+pseudoephedrine', k: 'respiratory_cold_allergy' });
const catalogue = [duspa, ospa, dentinox, allerest];

// 1. General-AI suggestion reply is recorded in memory by real catalogue matching.
const aiReply = 'لو احتجت دوا، دي خيارات تناسب الانتفاخ: دوسبا، أوسبافيرين، ودنتينوكس. جرّب اللي فوق الأول.';
const memory = recordSuggestedMedsInMemory(createEmptyChatMemory(), aiReply, catalogue);
assert.deepEqual(memory.lastRecommendedMeds.map((m) => m.i), ['eg-duspa', 'eg-ospa', 'eg-dentinox']);

// 2. Navigation follow-up returns exactly those medicines as tappable choices, no Allerest.
const nav = tryAnswerLocallyWithMemory('ممكن توديني صفحة الدوا اللي انت قلت عليه؟', catalogue, memory);
assert.equal(nav.handled, true);
assert.deepEqual((nav.links || []).map((l) => l.to), ['/medicine/eg-duspa', '/medicine/eg-ospa', '/medicine/eg-dentinox']);
assert.ok(!/الليرست|Allerest/.test(nav.replyText), 'Allerest must never appear');
for (const name of ['دوسبا', 'أوسبافيرين', 'دنتينوكس']) assert.ok(nav.replyText.includes(name), name);

// 3. Ordinal picks one of the same list.
const second = tryAnswerLocallyWithMemory('افتح صفحة التاني', catalogue, memory);
assert.deepEqual((second.links || []).map((l) => l.to), ['/medicine/eg-ospa']);

// 4. No memory: asks for the name, invents nothing.
const empty = tryAnswerLocallyWithMemory('وديني صفحة الدوا اللي قلت عليه', catalogue, createEmptyChatMemory());
assert.equal(empty.handled, true);
assert.ok(/اسم الدوا/.test(empty.replyText));
assert.ok(!empty.links?.length);

// 5. A warning mention without recommendation language never overwrites memory.
const warned = recordSuggestedMedsInMemory(memory, 'ابعد عن الليرست لأنه للبرد والجيوب الأنفية.', catalogue);
assert.deepEqual(warned.lastRecommendedMeds.map((m) => m.i), ['eg-duspa', 'eg-ospa', 'eg-dentinox']);

// 6. Local symptom answer -> navigation returns the same shown medicines.
const visc = item({ i: 'eg-visc', a: 'فيسيرالجين', n: 'Visceralgine', g: 'tiemonium' });
const busco = item({ i: 'eg-busco', a: 'بوسكوبان', n: 'Buscopan', g: 'hyoscine' });
const localCat = [visc, busco, allerest];
const symptom = tryAnswerLocallyWithMemory('عندي مغص وانتفاخ في بطني', localCat, createEmptyChatMemory());
assert.equal(symptom.handled, true);
const nav2 = tryAnswerLocallyWithMemory('وديني صفحة الدوا اللي قلت عليه', localCat, symptom.updatedMemory);
assert.deepEqual(
  (nav2.links || []).map((l) => l.to),
  symptom.updatedMemory.lastRecommendedMeds.map((m) => `/medicine/${m.i}`),
);
assert.ok(!(nav2.links || []).some((l) => l.to.includes('allerest')));

// 7. Multi-turn stomach conversation: topic + medicines persist; pronoun follow-ups
// resolve to the same medicine, with no new unrelated suggestions.
let convo = recordSuggestedMedsInMemory(
  { ...createEmptyChatMemory(), lastSymptomTitleAr: 'مغص وتقلصات البطن' },
  aiReply,
  catalogue,
);
for (const [question, mustInclude] of [
  ['سعره كام؟', 'دوسبا'],
  ['قولي عنه', 'دوسبا'],
  ['بياناته إيه؟', 'دوسبا'],
  ['ينفع آخده؟', 'دوسبا'],
] as Array<[string, string]>) {
  const r = tryAnswerLocallyWithMemory(question, catalogue, convo);
  assert.equal(r.handled, true, question);
  assert.ok(r.replyText.includes(mustInclude), `${question} -> ${r.replyText}`);
  assert.ok(!/الليرست|Allerest/.test(r.replyText), question);
  convo = r.updatedMemory;
  assert.equal(convo.lastSymptomTitleAr, 'مغص وتقلصات البطن', 'topic must persist');
}
const openIt = tryAnswerLocallyWithMemory('افتحه', catalogue, convo);
assert.deepEqual((openIt.links || []).map((l) => l.to), ['/medicine/eg-duspa']);
// Asking about the second one by ordinal, then «سعره» follows that medicine.
const secondNav = tryAnswerLocallyWithMemory('افتح صفحة التاني', catalogue, convo);
convo = secondNav.updatedMemory;
const secondPrice = tryAnswerLocallyWithMemory('سعره كام؟', catalogue, convo);
assert.ok(secondPrice.replyText.includes('أوسبافيرين'), secondPrice.replyText);
// A clear new symptom switches the topic.
const headache = tryAnswerLocallyWithMemory('عندي صداع دلوقتي', [item({ i: 'eg-cetal', a: 'سيتال', n: 'Cetal', g: 'paracetamol' }), ...catalogue], convo);
assert.equal(headache.updatedMemory.lastSymptomTitleAr, 'صداع عادي أو توتري');

console.log('assistantMemoryNavigation: all assertions passed');
