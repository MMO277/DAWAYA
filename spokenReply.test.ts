import assert from 'node:assert/strict';
import { spokenReply, isEmergencyAnswer } from './spokenReply';
import { cleanAssistantMarkdown } from './geminiApi';

const cold = `**إيه ده؟** نزلة برد ورشح واحتقان: أعراض البرد والرشح والزكام غالباً فيروسية وتتحسن خلال أيام بالراحة والسوائل (المضاد الحيوي لا يفيد في البرد الفيروسي).
**تعمل إيه؟** راحة وسوائل دافية، وبخار مية دافية للمناخير، وغسول ملحي لو الاحتقان مزعج.
**تتجنب إيه وليه؟** قلل الهوا الجاف والمكيف على الوش مباشرة، لأنه بيزوّد الاحتقان.
**لو احتجت دوا** جرّب اللي فوق الأول. لو الأعراض مضايقاك، ده اللي يناسب حالتك:
1) كونجستال 20 قرص للبرد للكبار (50 ج.م) — المادة الفعالة: كلورفينيرامين (chlorpheniramine) + باراسيتامول (paracetamol)
2) كومتركس 20 قرص (62 ج.م) — المادة الفعالة: برومفينيرامين (brompheniramine)
**امتى ترجع للدكتور؟** راجع الدكتور لو الحرارة عدّت ٣٩ وفضلت أكتر من ٣ أيام، أو ظهر ضيق نفس أو ألم صدر أو بلغم غامق.`;

const spoken = spokenReply(cold, true);

// 1. No markup, no prices, no ingredient lists out loud.
assert.ok(!/\*\*/.test(spoken), 'no markdown');
assert.ok(!/ج\.م|المادة الفعالة|paracetamol|chlorpheniramine/i.test(spoken), 'no prices or ingredients');
assert.ok(!/\n/.test(spoken), 'one breath, no list breaks');

// 2. Short enough to listen to: the written answer is ~4x longer.
assert.ok(spoken.length < cold.length / 2, `spoken must be much shorter (${spoken.length} vs ${cold.length})`);
assert.ok(spoken.split(/\s+/).length <= 90, 'spoken stays under ~90 words');

// 3. The safety line is kept word for word.
assert.ok(spoken.includes('راجع الدكتور لو الحرارة عدّت ٣٩'), 'escalation line kept');

// 4. At most one medicine named, and after the non-drug advice.
const nameHits = ['كونجستال', 'كومتركس'].filter((n) => spoken.includes(n));
assert.ok(nameHits.length <= 1, 'at most one medicine named out loud');
assert.ok(spoken.indexOf('راحة وسوائل') < spoken.indexOf('كونجستال'), 'measures before the medicine');

// 5. Emergencies are spoken whole.
const seizure = `ده احتمال تشنج مع حرارة عالية، ودي حالة طوارئ. اتصل بالإسعاف 123 أو روح أقرب مستشفى فوراً، ولو الطفل بيتشنج متحاولش تفتح بقّه أو تحط حاجة في فمه.\n\nمتديلهوش أي دوا دلوقتي قبل ما حد يشوفه.\n\nولو التشنج وقف، لسه لازم طبيب يشوفه النهاردة.`;
assert.equal(isEmergencyAnswer(seizure), true);
const spokenSeizure = spokenReply(seizure, true);
assert.ok(spokenSeizure.includes('123'), '123 kept');
assert.ok(spokenSeizure.includes('متديلهوش أي دوا'), 'second safety line kept');
assert.ok(spokenSeizure.includes('طبيب يشوفه النهاردة'), 'third safety line kept');

// 6. A short factual answer stays short.
const factual = 'سيتال (24 ج.م): باراسيتامول (paracetamol)، وهو من المسكنات ومضادات الالتهاب وخافضات الحرارة.';
const spokenFactual = spokenReply(factual, true);
assert.ok(!/ج\.م|paracetamol/.test(spokenFactual), 'no price or latin name out loud');
assert.ok(spokenFactual.split(/\s+/).length <= 45, 'factual stays short');

// 6b. A long model paragraph with a numbered list is cut where a person would stop.
const prose = 'ألف سلامة عليك من دور البرد! بص يا سيدي، أهم قاعدة طبية هي إن البرد والأنفلونزا عدوى فيروسية، يعني المضاد الحيوي مش بيعالجهم خالص، بالعكس الصح إننا نريح الجسم وناخد علاج للأعراض: 1. سوائل كتير 2. راحة 3. خافض حرارة لو الحرارة عالية، وكمان لازم تشرب مية كفاية وتنام بدري.';
const spokenProse = spokenReply(prose, true);
assert.ok(spokenProse.split(/\s+/).length <= 42, `long prose is cut (${spokenProse.split(/\s+/).length} words)`);
assert.ok(/[.؟!]$/.test(spokenProse), 'spoken prose ends on a full stop');
assert.ok(!/\d+\./.test(spokenProse), 'no list numbering read aloud');

// 6c. A red-flag sentence later in the answer is still spoken.
const withWarning = 'ألف سلامة عليك. اشرب سوائل كتير وارتاح. خد خافض حرارة لو الحرارة عالية. لو الحرارة عدّت ٣٩ وفضلت أكتر من ٣ أيام، أو ظهر ضيق نفس، راجع الدكتور فوراً.';
const spokenWarn = spokenReply(withWarning, true);
assert.ok(/راجع الدكتور/.test(spokenWarn), 'the red-flag line is spoken even when it is not the opening');
assert.ok(spokenWarn.split(/\s+/).length <= 70, 'still short with the warning');

// 7. Small talk and refusals pass through untouched.
assert.equal(spokenReply('أهلاً وسهلاً. قولي إيه اللي تعبك، أو أي دوا بتسأل عنه.', true), 'أهلاً وسهلاً. قولي إيه اللي تعبك، أو أي دوا بتسأل عنه.');
// 8. The written text keeps its spaces: one word per line was the call screen's other defect.
const cleaned = cleanAssistantMarkdown('ألف سلامة عليك من دور البرد! بص يا سيدي، أهم قاعدة طبية هي إن البرد عدوى فيروسية.');
assert.ok(!/\n/.test(cleaned), `no line break inside a paragraph: ${JSON.stringify(cleaned)}`);
assert.ok(cleaned.split(/\s+/).length > 6, 'the paragraph stays a paragraph');

console.log('spokenReply: all assertions passed');
