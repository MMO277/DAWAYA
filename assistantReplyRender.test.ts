import assert from 'node:assert';
import {
  buildMedicineNameIndex,
  inlineParts,
  inlineVisibleText,
  medicineCandidatesFromLinks,
  medicineLinkParts,
} from './assistantReplyRender.ts';

// A real assistant reply shape: bold lead, Arabic text, newlines, quotes and punctuation.
const sample = [
  '**التقييم المبدئي:** صداع عادي أو توتري',
  'الصداع الشائع غالباً ينتج عن الإرهاق أو قلة النوم أو الجفاف.',
  '',
  '**أشهر الخيارات المسجّلة في موسوعة دوايا:**',
  '1) سيتال 500مجم 20 قرص (24 ج.م)',
  '',
  'استشر الطبيب إذا تكرر الصداع يومياً أو صاحبه ارتفاع ضغط دم.',
  '',
  'تقدر تسألني دلوقتي: «إيه الأفضل فيهم؟» أو «ينفع للحامل / لمريض الضغط؟»',
].join('\n');

const rendered = sample
  .split('\n')
  .map((line) => inlineVisibleText(line))
  .join('\n');

const expected = sample.replace(/\*\*/g, '');
assert.strictEqual(rendered, expected, 'every character except the ** markers must survive');

// Each word of the original must appear intact in the rendered text.
for (const word of ['صداع', 'استشر', 'تقدر', 'ينفع', 'توتري', 'دلوقتي']) {
  assert.ok(rendered.includes(word), `word lost or clipped: ${word}`);
}

// A line with no bold markers must come back byte-identical.
const plain = 'ممنوع استخدام مسكنات NSAID على معدة فارغة.';
assert.strictEqual(inlineVisibleText(plain), plain, 'plain Arabic line must be untouched');

// A short bold word (length <= 4) must not be clipped either.
assert.strictEqual(inlineVisibleText('**دوا**'), 'دوا', 'short bold word must survive');

// Bold at the start of a longer sentence keeps the whole sentence.
const boldLead = '**تحذير:** ممنوع لمرضى الضغط.';
assert.strictEqual(inlineVisibleText(boldLead), 'تحذير: ممنوع لمرضى الضغط.');

// Splitting must not drop empty-free segments.
assert.deepStrictEqual(inlineParts('**أ** ب').join(''), '**أ** ب');


// --- Tappable medicine names -------------------------------------------------
const catalogue = [
  { i: 'eg-1', n: 'Allerest', a: 'الليرست' },
  { i: 'eg-2', n: 'Panadol', a: 'بنادول' },
  { i: 'eg-3', n: 'Panadol', a: 'بنادول' },
  { i: 'eg-4', n: 'Coloverin A', a: 'كولوفرين أ' },
  { i: 'eg-5', n: 'Vitamin', a: 'فيتامين' },
];
const index = buildMedicineNameIndex(catalogue);

// A suggested catalogue medicine in Arabic becomes a link to its page.
const arParts = medicineLinkParts('ممكن تجرب الليرست بعد الأكل، ولو الوجع زاد روح للدكتور.', index);
assert.strictEqual(arParts.map((x) => x.text).join(''), 'ممكن تجرب الليرست بعد الأكل، ولو الوجع زاد روح للدكتور.');
assert.deepStrictEqual(arParts.filter((x) => x.to), [{ text: 'الليرست', to: '/medicine/eg-1' }]);

// English name links too; a name shared by variants goes to exact-name search.
const enParts = medicineLinkParts('You can try Panadol or Allerest.', index);
assert.deepStrictEqual(
  enParts.filter((x) => x.to).map((x) => x.to),
  ['/medicines?q=Panadol', '/medicine/eg-1'],
);

// Multi-word names link as one piece.
const multi = medicineLinkParts('خد كولوفرين أ قبل الأكل.', index);
assert.deepStrictEqual(multi.filter((x) => x.to), [{ text: 'كولوفرين أ', to: '/medicine/eg-4' }]);

// Generic words and invented names never link.
const generic = medicineLinkParts('خد فيتامين ومسكن، وجرب دوا اسمه زورباكس.', index);
assert.strictEqual(generic.filter((x) => x.to).length, 0);

// A name split by punctuation is not glued into a link.
const split = medicineLinkParts('كولوفرين، أ', index);
assert.strictEqual(split.filter((x) => x.to).length, 0);

// The reply's own medicine link (exact variant) wins over the catalogue.
const priority = medicineCandidatesFromLinks([
  { to: '/medicine/eg-3', label: { ar: 'صفحة بنادول', en: 'Panadol page' } },
  { to: '/gastro-clinic', label: { ar: 'افتح عيادة الجهاز الهضمي', en: 'Open clinic' } },
  { to: 'https://example.com/x', label: 'بنادول' },
]);
const priParts = medicineLinkParts('جرب بنادول.', index, priority);
assert.deepStrictEqual(priParts.filter((x) => x.to), [{ text: 'بنادول', to: '/medicine/eg-3' }]);

// Mostafa's bloating answer (2026-12-28): ALL suggested medicines link, not
// only the first. Full variant names exceed four tokens and carry % / glued
// strengths («50مج», «135 مجم»), which used to break matching.
const bloatingCatalogue = [
  { i: 'eg-10764', n: 'spasmofree 50mg 20 f.c. tabs', a: 'سبازموفري 50مجم 20 قرص' },
  { i: 'eg-19110', n: 'flatidyl 30% oral drops 10 ml', a: 'فلاتيديل 30% نقط 10 مل' },
  { i: 'eg-3924', n: 'duspatalin 135mg 50 tab', a: 'دوسباتالين 135 مجم 50 قرص' },
];
const bloatingIndex = buildMedicineNameIndex(bloatingCatalogue);
const bloatingAnswer = [
  '1. سبازموفري 50مج 20 قرص (42 ج.م) — المادة الفعالة: tiemonium methylsulphate',
  '2. فلاتيديل 30% نقط 10 مل (7 ج.م) — المادة الفعالة: سيميثيكون (simethicone)',
  '3. دوسباتالين 135 مجم 50 قرص (56 ج.م) — المادة الفعالة: ميبيفيرين (mebeverine)',
].join('\n');
const bloatingLinks = bloatingAnswer
  .split('\n')
  .flatMap((line) => medicineLinkParts(line, bloatingIndex).filter((x) => x.to));
assert.deepStrictEqual(
  bloatingLinks.map((x) => x.to),
  ['/medicine/eg-10764', '/medicine/eg-19110', '/medicine/eg-3924'],
  'all three suggested medicines must link',
);
// English full variant names link too, including dotted abbreviations.
const enFull = medicineLinkParts(
  'flatidyl 30% oral drops 10 ml, duspatalin 135mg 50 tab, spasmofree 50mg 20 f.c. tabs',
  bloatingIndex,
);
assert.deepStrictEqual(
  enFull.filter((x) => x.to).map((x) => x.to),
  ['/medicine/eg-19110', '/medicine/eg-3924', '/medicine/eg-10764'],
);
// A sentence dot still breaks a name: no gluing across sentences.
assert.strictEqual(
  medicineLinkParts('خد سبازموفري. 50مجم 20 قرص', bloatingIndex).filter((x) => x.to).length,
  0,
);

// No catalogue loaded yet: text stays plain and untouched.
assert.deepStrictEqual(medicineLinkParts('جرب الليرست.', new Map()), [{ text: 'جرب الليرست.' }]);

console.log('assistantReplyRender: all assertions passed');
