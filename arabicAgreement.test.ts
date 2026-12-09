import assert from 'node:assert/strict';
import { notSuitable, isFeminineNoun, removedPronoun } from './arabicAgreement';

// The three bugs this module exists for.
assert.equal(notSuitable('الكافيين بجرعات عالية'), 'مش مناسب'); // was "مش مناسبة"
assert.equal(notSuitable('مسكنات NSAID'), 'مش مناسبة');
assert.equal(notSuitable('مزيلات الاحتقان'), 'مش مناسبة');
assert.equal(removedPronoun(1), 'فشيلته'); // was "فشيلتهم" after "دواء واحد"
assert.equal(removedPronoun(3), 'فشيلتهم');

// Plain nouns.
assert.equal(isFeminineNoun('الحمل'), false);
assert.equal(isFeminineNoun('الحموضة'), true);
assert.equal(isFeminineNoun('باراسيتامول'), false);
assert.equal(isFeminineNoun('الرضاعة'), true);
assert.equal(isFeminineNoun('ضغط الدم'), false);

console.log('arabicAgreement: all assertions passed');

// The fever escalation clause, built rather than typed.
import { infantClauseAr } from './arabicAgreement';
assert.equal(infantClauseAr(), 'أو كان الطفل رضيعاً');
assert.equal(infantClauseAr('الطفلة'), 'أو كانت الطفلة رضيعة');
console.log('arabicAgreement: infant clause assertions passed');
