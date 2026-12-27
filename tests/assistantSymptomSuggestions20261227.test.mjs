// Assistant symptom suggestions (2026-12-27): stomach pain + bloating must never
// return a cold/sinus/allergy medicine. Mostafa was suggested الليرست (Allercet:
// cetirizine+pseudoephedrine, sinus/allergy/cold) for «وجع في البطن وانتفاخ» —
// its catalogue data was correct, the suggestion path was not: the local engine
// ran before the catalogue loaded (and some phrasings matched no profile), so the
// question reached the general model with no catalogue-only constraint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isRelevantToProfile } from '../productRelevance.ts';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const med = (o) => ({ i: 'x', n: '', a: '', g: '', k: '', p: 20, f: 'tablet', w: 0, ...o });

const allercet = med({ i: 'eg-13774', a: 'الليرست 20 كبسولة', n: 'allercet 20 caps', g: 'cetirizine+pseudoephedrine', k: 'respiratory_cold_allergy' });
const congestal = med({ a: 'كونجستال', n: 'Congestal', g: 'chlorpheniramine+paracetamol(acetaminophen)+pseudoephedrine', k: 'respiratory_cold_allergy' });
const spasmofree = med({ a: 'سبازموفري 50مجم 20 قرص', n: 'spasmofree 50mg 20 f.c. tabs', g: 'tiemonium methylsulphate', k: 'gastrointestinal' });
const flatidyl = med({ a: 'فلاتيديل 40مجم 30 قرص للمضغ', n: 'flatidyl 40mg 30 chewable tabs', g: 'simethicone', k: 'gastrointestinal' });
const disflatyl = med({ a: 'ديسفلاتيل 40 مجم 30 قرص مضغ للانتفاخ', n: 'disflatyl 40 mg 30 chew. tabs', g: 'dimethicone+silicon dioxide', k: 'gastrointestinal' });
const duspatalin = med({ a: 'دوسباتالين 135 مجم 50 قرص', n: 'duspatalin 135mg 50 tab', g: 'mebeverine', k: 'gastrointestinal' });
const cetal = med({ a: 'سيتال', n: 'Cetal', g: 'paracetamol(acetaminophen)', k: 'analgesics_antipyretics' });

test('bloating/colic relevance: cold and sinus medicines are never relevant', () => {
  assert.equal(isRelevantToProfile(allercet, 'colic'), false);
  assert.equal(isRelevantToProfile(congestal, 'colic'), false);
  assert.equal(isRelevantToProfile(spasmofree, 'colic'), true);
  assert.equal(isRelevantToProfile(flatidyl, 'colic'), true);
  assert.equal(isRelevantToProfile(disflatyl, 'colic'), true);
  assert.equal(isRelevantToProfile(duspatalin, 'colic'), true);
});

test('other symptoms keep their own medicines and reject cross-over picks', () => {
  assert.equal(isRelevantToProfile(congestal, 'cold'), true);
  assert.equal(isRelevantToProfile(spasmofree, 'cold'), false);
  assert.equal(isRelevantToProfile(cetal, 'headache'), true);
  assert.equal(isRelevantToProfile(allercet, 'headache'), false);
  assert.equal(isRelevantToProfile(flatidyl, 'cough'), false);
});

test('colic profile matches natural stomach-pain and bloating phrasings', () => {
  const src = read('localClinicalChatEngine.ts');
  const patternLine = src.split('\n').find((l) => l.includes("id: 'colic'") || l.includes('انتفاخ|غازات'));
  assert.ok(patternLine, 'colic pattern present');
  const re = /\/(.+)\/i,/.exec(src.slice(src.indexOf("id: 'colic'")));
  assert.ok(re, 'colic regex extractable');
  const pattern = new RegExp(re[1], 'i');
  for (const q of [
    'عندي وجع في البطن وانتفاخ فيها',
    'عندي مغص وانتفاخ',
    'بطني وجعاني',
    'عندي ألم في بطني',
    'غازات وانتفاخ',
  ]) assert.ok(pattern.test(q), q);
  assert.ok(!pattern.test('عندي رشح واحتقان في الجيوب الأنفية'));
});

test('colic keywords are GI medicines only, no cold/sinus brands', () => {
  const src = read('localClinicalChatEngine.ts');
  const colic = src.slice(src.indexOf("id: 'colic'"), src.indexOf("id: 'cough'"));
  assert.match(colic, /Spasmofree/);
  assert.match(colic, /Flatidyl/);
  assert.doesNotMatch(colic, /Allercet|الليرست|Congestal|Comtrex/);
});

test('a matched symptom is answered locally even with no surviving medicine', () => {
  const src = read('localClinicalChatEngine.ts');
  assert.match(src, /lastRecommendedMeds: safeMeds/);
  assert.doesNotMatch(src, /if \(meds\.length > 0\) \{\s*\n\s*return \{\s*\n\s*handled: true,\s*\n\s*updatedMemory: \{\s*\n\s*lastSymptomTitleAr/);
});

test('catalogue loads before the local engine in both assistant surfaces', () => {
  for (const f of ['Assistant.tsx', 'ChatWidget.tsx']) {
    const src = read(f);
    const load = src.indexOf('await ensureDawayaDatabaseLoaded()');
    const local = src.indexOf('tryAnswerLocallyWithMemory(text, localMeds');
    assert.ok(load >= 0 && local > load, f);
    // Prompt context only carries medicines the user actually named.
    assert.match(src, /namedInQuestion\(fullHit\)/, f);
  }
});

test('model prompts forbid naming a medicine outside matched catalogue data', () => {
  const src = read('geminiApi.ts');
  const hits = src.match(/قاعدة اقتراح الأدوية الصارمة/g) || [];
  assert.equal(hits.length, 2, 'both system prompts carry the rule');
  assert.match(src, /ممنوع دواء برد أو حساسية أو جيوب أنفية لأعراض بطن أو انتفاخ أو مغص/);
  assert.match(src, /متسمّيش دواء خالص/);
});
