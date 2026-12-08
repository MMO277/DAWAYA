import assert from 'node:assert';
import { inlineParts, inlineVisibleText } from './assistantReplyRender';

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

console.log('assistantReplyRender: all assertions passed');
