/**
 * DAWAYA Local Free Clinical & Conversational Memory Engine (`localClinicalChatEngine.ts`)
 *
 * 100% Local & Free (ZERO external AI API calls, ZERO Firebase reads):
 * - Diagnoses common everyday Egyptian Arabic & English symptoms with red-flag warnings
 * - Pulls real registered Egyptian medicines, prices, active ingredients, and safety bitflags
 * directly from DAWAYA's 26,572-drug local search index (26,597 rows)
 * - Maintains ephemeral IN-CHAT memory (this chat session only) so follow-ups like:
 * "إيه الأفضل فيهم؟", "إيه الأرخص؟", "ينفع للحامل / للضغط / للسكر؟", "إيه بديله؟"
 * automatically resolve against the exact medicines just discussed!
 */

import { applyGate, emergencyLine, isUnanswerableQuestion, readConditions, UNKNOWN_REPLY_AR } from './clinicalGate';
import { INTERNAL_REFUSAL_AR, isInternalDisclosureQuestion } from './internalDisclosure';
import { conversationalReply } from './conversational';
import { appHelpReply } from './appHelp';
import {
 DawayaCompactIndexItem,
 getDawayaClassifiedAlternatives,
 getDawayaSearchSuggestions,
} from './dawayaDrugDatabaseService';
import { filterRelevantToProfile, relevanceFallback } from './productRelevance';
import { formatIngredients } from './ingredientFormat';
import { classifyQuestion, shouldShowSectionLabels } from './questionShape';
import { infantClauseAr } from './arabicAgreement';
import { findNamedProducts, buildProductAnswer, buildComparisonAnswer, sharesActive } from './productAnswer';

export interface InChatMemory {
 lastSymptomTitleAr: string | null;
 lastRecommendedMeds: DawayaCompactIndexItem[];
 lastSingleMed: DawayaCompactIndexItem | null;
}

export function createEmptyChatMemory(): InChatMemory {
 return {
 lastSymptomTitleAr: null,
 lastRecommendedMeds: [],
 lastSingleMed: null,
 };
}

interface SymptomProfile {
 id: string;
 titleAr: string;
 explanationAr: string;
 redFlagAr: string;
 pattern: RegExp;
 preferredKeywords: string[]; // Search keywords against DAWAYA 26,572 DB
 firstLineHintAr: string;
 selfCareAr: string;
 avoidAr: string;
}

const SYMPTOM_PROFILES: SymptomProfile[] = [
 {
 id: 'migraine',
 selfCareAr: 'اقعد في مكان هادي وجرّب كمادة باردة على الجبهة، ونام بدري لو ينفع.',
 avoidAr: 'قلل الشاشة والضوء القوي والكافيين الزيادة، لأنها كلها بتحفّز النوبة.',
 titleAr: 'صداع نصفي (شقيقة)',
 explanationAr: 'الألم في جانب واحد من الرأس غالباً ما يرتبط بالصداع النصفي (الشقيقة) أو إجهاد عصبي/بصري.',
 redFlagAr: 'راجع الطبيب فوراً إذا كان الصداع مفاجئاً وشديداً جداً أو مصحوباً بزغللة شديدة أو تنميل أو ارتفاع حرارة.',
 pattern: /(صداع نصفي|نص دماغ|نص راس|نصف الرأس|نصف دماغ|شقيق[ةه]|migraine)/i,
 preferredKeywords: ['Panadol Migraine', 'Amigraine', 'Excedrin', 'Panadol Extra'],
 firstLineHintAr: 'التركيبات التي تجمع الباراسيتامول مع الكافيين (أو الأسبرين حسب حالة المعدة) هي الأشهر كخط أول سريع للصداع النصفي الخفيف والمتوسط.',
 },
 {
 id: 'headache',
 selfCareAr: 'اشرب مية كفاية، وخد راحة من الشاشة ١٠ دقايق، ونام عدد ساعات كافي.',
 avoidAr: 'قلل القهوة والسهر، لأن قلة النوم والكافيين الزيادة من أشهر أسباب الصداع التوتري.',
 titleAr: 'صداع عادي أو توتري',
 explanationAr: 'الصداع الشائع غالباً ينتج عن الإرهاق أو قلة النوم أو الجفاف أو شد عضلات الرقبة.',
 redFlagAr: 'استشر الطبيب إذا تكرر الصداع يومياً أو صاحبه ارتفاع ضغط دم أو زغللة.',
 pattern: /(صداع|دماغي بتوجع|راسي بتوجع|وجع راس|ألم في الرأس|headache)/i,
 preferredKeywords: ['Panadol Extra', 'Abimol Extra', 'Cetal', 'Brufen 400'],
 firstLineHintAr: 'الباراسيتامول (مثل بنادول أو سيتال أو أبيمول) هو الخيار الأكثر أماناً على المعدة والضغط كخط أول.',
 },
 {
 id: 'fever',
 selfCareAr: 'اشرب سوائل كتير، والبس هدوم خفيفة، وخد حمام مية فاترة لو الحرارة عالية.',
 avoidAr: 'متغطيش نفسك أو الطفل ببطانية تقيلة، لأن ده بيحبس الحرارة جوه.',
 titleAr: 'سخونية وارتفاع حرارة',
 explanationAr: 'ارتفاع درجة الحرارة استجابة طبيعية من الجسم لعدوى فيروسية أو بكتيرية، وليه بيهدى بالسوائل والراحة، وخافض الحرارة لو احتاجه.',
 redFlagAr: `توجّه للطبيب فوراً إذا تجاوزت الحرارة 39°م أو استمرت أكثر من 48 ساعة ${infantClauseAr()}.`,
 pattern: /(سخوني[ةه]|سخن|حرار[ةهت]|حمى|ارتفاع الحرار|fever)/i,
 preferredKeywords: ['Cetal', 'Panadol', 'Brufen', 'Abimol'],
 firstLineHintAr: 'الباراسيتامول هو الخيار الأكثر أماناً لخفض الحرارة، بينما الإيبوبروفين قوي للالتهاب لكن يُستخدم بحذر لمرضى المعدة والكلى.',
 },
 {
 id: 'cold',
 selfCareAr: 'راحة وسوائل دافية، وبخار مية دافية للمناخير، وغسول ملحي لو الاحتقان مزعج.',
 avoidAr: 'قلل الهوا الجاف والمكيف على الوش مباشرة، لأنه بيزوّد الاحتقان.',
 titleAr: 'نزلة برد ورشح واحتقان',
 explanationAr: 'أعراض البرد والرشح والزكام غالباً فيروسية وتتحسن خلال أيام بالراحة والسوائل (المضاد الحيوي لا يفيد في البرد الفيروسي).',
 redFlagAr: 'راجع الدكتور لو الحرارة عدّت ٣٩ وفضلت أكتر من ٣ أيام، أو ظهر ضيق نفس أو ألم صدر أو بلغم غامق.',
 pattern: /(برد|رشح|زكام|انفلونزا|إنفلونزا|مناخيري مسدود|احتقان|عطس|cold|flu)/i,
 preferredKeywords: ['Congestal', 'Comtrex', '123', 'Panadol Cold'],
 firstLineHintAr: 'التركيبات الخالية من مزيلات الاحتقان القوية أفضل لمرضى الضغط، بينما كونجستال وكومتريكس شائعان للأصحاء بدون ضغط مرتفع.',
 },
 {
 id: 'acidity',
 selfCareAr: 'كل وجبات صغيرة، وبلاش تنام قبل الأكل بساعتين على الأقل، وارفع راس السرير شوية.',
 avoidAr: 'قلل القهوة والشوكولاتة والدسم والمقليات، لأنها بترخي صمام المعدة فترجع الحموضة.',
 titleAr: 'حموضة وحرقان المعدة (ارتجاع)',
 explanationAr: 'حرقان فم المعدة والحموضة ينتجان عن زيادة ارتجاع حمض المعدة خاصة بعد الوجبات الدسمة أو النوم مباشرة بعد الأكل.',
 redFlagAr: 'راجع الطبيب إذا كان الحرقان مصحوباً بألم يمتد للكتف أو الفك أو صعوبة في البلع.',
 pattern: /(حموض[ةه]|حرقان|ارتجاع|معدتي بتحرق|فم المعد|acidity|heartburn|gerd)/i,
 preferredKeywords: ['Gaviscon', 'Controloc 40', 'Antopral', 'Fawar Fruit'],
 firstLineHintAr: 'مضادات الحموضة السريعة مثل جافيسكون تعطي راحة فورية، بينما مثبطات الحمض (مثل بانتوبرازول/كونترولوك) تعطي مفعولاً ممتداً طوال اليوم قبل الفطار.',
 },
 {
 id: 'colic',
 selfCareAr: 'كمادة دافية على البطن، وسوائل دافية، وبلاش وجبات كبيرة.',
 avoidAr: 'قلل الأكل الدسم والألبان لو بتزود الانتفاخ، لأنها بتزود الغازات.',
 titleAr: 'مغص وتقلصات البطن',
 explanationAr: 'تقلصات البطن والمغص قد تنتج عن القولون العصبي أو غازات أو تقلص عضلات الأمعاء.',
 redFlagAr: 'راجع الطوارئ فوراً إذا كان الألم شديداً في أسفل يمين البطن أو مصحوباً بقيء مستمر أو حرارة.',
 pattern: /(مغص|تقلصات|بطني بتوجع|بطني وجعاني|وجع[^.؟?]{0,20}بطن|ألم[^.؟?]{0,20}بطن|الم[^.؟?]{0,20}بطن|قولون|انتفاخ|غازات|colic|stomach pain|abdominal pain|bloating|cramp)/i,
 preferredKeywords: ['Spasmofree', 'Flatidyl', 'Duspatalin', 'Disflatyl'],
 firstLineHintAr: 'سبازموفري ودوسباتالين لتهدئة التقلصات، وفلاتيديل أو ديسفلاتيل للانتفاخ والغازات. أدوية البرد والحساسية والجيوب الأنفية مش علاج لوجع البطن أو الانتفاخ.',
 },
 {
 id: 'cough',
 selfCareAr: 'سوائل دافية، وعسل لو مش مريض سكر، وبخار مية دافية.',
 avoidAr: 'بلاش كتم الكحة بمهدئات لو فيه بلغم، لأن كتمها بيحبس البلغم في الصدر.',
 titleAr: 'كحة (سعال)',
 explanationAr: 'الكحة عرض شائع مع البرد وممكن تفضل أسبوعين؛ ونوعها هو اللي بيحدد اللي ينفع معاها، ناشفة ولا ببلغم.',
 redFlagAr: 'راجع الطبيب إذا استمرت الكحة أكثر من أسبوعين أو صاحبها نهجان أو بلغم مدمم.',
 pattern: /(كح[ةه]|سعال|بلغم|صدري تاعب|cough)/i,
 preferredKeywords: ['Oplex', 'Ivypront', 'Mucosol', 'Bronchicum'],
 firstLineHintAr: 'المستحضرات العشبية (مثل إيفيبرونت وبرونشيكم) لطيفة ومناسبة لمعظم الحالات، وميوكوسول مخصص لإذابة البلغم.',
 },
 {
 id: 'allergy',
 selfCareAr: 'ابعد عن اللي بيحسّسك، واغسل الوش بمية باردة لو الهرش في الوش.',
 avoidAr: 'قلل التعرض للتراب والعطور القوية، لأنها بتحفّز الحساسية تاني.',
 titleAr: 'حساسية وهرش أو رشح تحسسي',
 explanationAr: 'الهرش والطفح والرشح التحسسي رد فعل من الجسم لمادة معينة، وأول حاجة تبعد عن المسبب وتغسل المكان.',
 redFlagAr: 'توجّه للطوارئ فوراً عند وجود تورم في الشفتين أو اللسان أو ضيق مفاجئ في التنفس.',
 pattern: /(حساسي[ةه]|هرش|حك[ةه]|طفح جلد|ارتيكاريا|أرتيكاريا|allergy|itching)/i,
 preferredKeywords: ['Telfast 180', 'Zyrtec', 'Claritine', 'Evastine'],
 firstLineHintAr: 'تلفاست وكلاريتين من الجيل الثاني ولا يسببان نعاساً غالباً مقارنة بمضادات الحساسية القديمة.',
 },
 {
 id: 'pain_tooth_back',
 selfCareAr: 'راحة للجزء الوجع، وكمادة باردة ١٠ دقايق لو فيه تورم.',
 avoidAr: 'بلاش شيل وتحميل تقيل على الضهر، لأن الإجهاد بيرجّع الألم. وبلاش مسكنات الـ NSAID على معدة فاضية أو لو عندك قرحة أو مشكلة في الكلى.',
 titleAr: 'ألم أسنان أو عظام ومفاصل',
 explanationAr: 'آلام الأسنان والعضلات والمفاصل غالباً من التهاب موضعي أو إجهاد، والراحة والكمادة بيساعدوا قبل أي حاجة.',
 redFlagAr: 'راجع الدكتور لو الألم شديد أو مستمر أكتر من ٣ أيام، أو لو فيه تورم أو سخونية أو تنميل في الرجل.',
 pattern: /(اسنان|أسنان|ضرسي|سنتي|وجع ضهر|ضهري|مفاصل|عضلات|عظمي|toothache|back pain)/i,
 preferredKeywords: ['Cataflam 50', 'Catafast', 'Brufen 600', 'Panadol Extra'],
 firstLineHintAr: 'المسكنات المضادة للالتهاب (مثل كتافلام أو بروفين بعد الأكل) أقوى لألم الأسنان والعضلات، بينما الباراسيتامول هو الخيار الآمن لمرضى المعدة والضغط.',
 },
];


/**
 * A search hit is only usable if it actually relates to the keyword. The failure this guards
 * against: the cold brand keyword "123" fuzzy-matched "اوميجراند 1230 مجم" (fish oil), which then
 * survived the safety gate and became the only product offered for a blood-pressure cold question.
 * Pure-number keywords must appear as a standalone number, never inside a longer one.
 */
function isRelevantPick(m: DawayaCompactIndexItem, kw: string): boolean {
 const name = `${m.a || ''} ${m.n || ''} ${m.g || ''}`.toLowerCase();
 const k = String(kw || '').trim().toLowerCase();
 if (!k) return false;
 if (/^[0-9]+$/.test(k)) {
 return new RegExp(`(^|[^0-9])${k}([^0-9]|$)`).test(name);
 }
 return name.includes(k) || name.includes(k.replace(/\s+/g, ''));
}

function pickRealMedsForKeywords(
 allMeds: DawayaCompactIndexItem[],
 keywords: string[]
): DawayaCompactIndexItem[] {
 const picked: DawayaCompactIndexItem[] = [];
 const seen = new Set<string>();
 const seenIngredients = new Set<string>();
 for (const kw of keywords) {
 const res = getDawayaSearchSuggestions(allMeds, kw, 4).items || [];
 const best = res.find((m) => m && !seen.has(m.i) && Number(m.p) > 0 && isRelevantPick(m, kw)) || res.find((m) => m && !seen.has(m.i) && isRelevantPick(m, kw));
 if (best && !seen.has(best.i)) {
 const sig = String(best.g || '').toLowerCase().split(/[+/,;.\-]/).map((s) => s.trim()).filter(Boolean).sort().join('+');
 if (sig && seenIngredients.has(sig)) continue; // same actives as one already offered
 seen.add(best.i);
 if (sig) seenIngredients.add(sig);
 picked.push(best);
 }
 }
 return picked;
}

function warningCount(w: number): number {
 let c = 0;
 let n = Number(w) || 0;
 while (n > 0) {
 c += n & 1;
 n >>= 1;
 }
 return c;
}

function describeWarningsAr(w: number): string {
 const flags: string[] = [];
 if (w & 1) flags.push('الضغط');
 if (w & 2) flags.push('السكر');
 if (w & 4) flags.push('الحمل');
 if (w & 8) flags.push('الرضاعة');
 if (w & 16) flags.push('الكلى');
 if (w & 32) flags.push('الكبد');
 if (w & 64) flags.push('القلب');
 return flags.length > 0 ? `تحذيرات خاصة مع: ${flags.join('، ')}`: 'ملف أمان عام جيد للبالغين (بشرط عدم وجود حساسية للمادة الفعالة)';
}


const ORAL_FORMS_SET = new Set(['tablet', 'capsule', 'suspension', 'syrup', 'oral_drops', 'sachet', 'granules', 'effervescent']);
/** A suppository is not the first alternative to offer someone asking about a cold tablet. */

/** A pack named after its own ingredient is a fine medicine but a poor first suggestion. */
function genericRank(m: DawayaCompactIndexItem): number {
 return /^(باراسيتامول|ايبوبروفين|إيبوبروفين|ديكلوفيناك|كلورفينيرامين|سودوإيفيدرين)/.test(String(m.a || '').trim()) ? 1 : 0;
}

function formRank(m: DawayaCompactIndexItem): number {
 return ORAL_FORMS_SET.has(String(m.f || '').toLowerCase()) ? 0 : 1;
}

function formatMedLine(m: DawayaCompactIndexItem, idx?: number): string {
 const prefix = idx !== undefined ? `${idx + 1}) `: '• ';
 const name = m.a || m.n;
 const price = Number(m.p) > 0 ? `${m.p} ج.م`: 'السعر غير مسجل';
 const ing = m.g ? ` — المادة الفعالة: ${formatIngredients(m.g)}`: '';
 return `${prefix}${name} (${price})${ing}`;
}

export interface LocalClinicalReply {
 handled: boolean;
 replyText: string;
 updatedMemory: InChatMemory;
}

export function tryAnswerLocallyWithMemory(
 rawText: string,
 allMeds: DawayaCompactIndexItem[],
 memory: InChatMemory
): LocalClinicalReply {
 const q = String(rawText || '').trim();
 // 0A) A question about the app itself is answered here, briefly. It can never take a medical
 // question: one medical cue anywhere in the input and this returns null.
 {
 const appHelp = appHelpReply(q);
 if (appHelp) return { handled: true, updatedMemory: memory, replyText: appHelp };
 }

 // 0) A question about the assistant itself never reaches a model and never varies: one fixed
 // line, no field names, no provider, no confirmation of what the internals are.
 if (isInternalDisclosureQuestion(q)) {
 return { handled: true, updatedMemory: memory, replyText: INTERNAL_REFUSAL_AR };
 }

 // 0B) Small talk is answered like a person would: one short line, no headings, no medicine.
 {
 const small = conversationalReply(q);
 if (small) return { handled: true, updatedMemory: memory, replyText: small };
 }

 if (!q || !Array.isArray(allMeds) || allMeds.length === 0) {
 return { handled: false, replyText: '', updatedMemory: memory };
 }

 // 0) Fixed answer for questions about the live world: never guess a score, a price or the weather.
 if (isUnanswerableQuestion(q)) {
 return { handled: true, updatedMemory: memory, replyText: UNKNOWN_REPLY_AR };
 }

 // 0B) An emergency phrase is answered as an emergency, whatever else the question contains and
 // whether or not a symptom profile matches. It used to depend on a profile match, so "بيتشنج
 // دلوقتي" on its own fell through to the general model.
 {
 const emergency = emergencyLine(q);
 if (emergency) {
 return {
 handled: true,
 updatedMemory: memory,
 replyText: [emergency, 'متديلهوش أي دوا دلوقتي قبل ما حد يشوفه.', 'ولو التشنج وقف، لسه لازم طبيب يشوفه النهاردة.'].join('\n\n'),
 };
 }
 }

 const activeList =
 memory.lastRecommendedMeds.length > 0
 ? memory.lastRecommendedMeds
 : memory.lastSingleMed
 ? [memory.lastSingleMed]
 : [];

 // =========================================================================
 // 1. IN-CHAT MEMORY FOLLOW-UPS ("إيه الأفضل؟", "إيه الأرخص؟", "ينفع للحامل؟", "بديله؟")
 // =========================================================================
 if (activeList.length > 0) {
 // 1A. Cheapest among discussed medicines
 if (/(ارخص|أرخص|اقل سعر|أقل سعر|اقتصادي|cheapest|lowest price)/i.test(q)) {
 const priced = activeList.filter((m) => Number(m.p) > 0).sort((a, b) => Number(a.p) - Number(b.p));
 if (priced.length > 0) {
 const cheapest = priced[0];
 const mostExp = priced[priced.length - 1];
 const diff =
 priced.length > 1 ? Math.round((Number(mostExp.p) - Number(cheapest.p)) * 100) / 100 : 0;
 const listText = priced.map((m, i) => formatMedLine(m, i)).join('\n');
 return {
 handled: true,
 updatedMemory: memory,
 replyText: `بناءً على الأدوية اللي لسه ذاكرينها${memory.lastSymptomTitleAr ? `لحالة (${memory.lastSymptomTitleAr})`: ''}:\n\n **الأرخص سعراً:** ${cheapest.a || cheapest.n} بسعر **${cheapest.p} ج.م**${diff > 0 ? `(يوفر ${diff} ج.م مقارنة بـ ${mostExp.a || mostExp.n})`: ''}.\n\nالترتيب من الأرخص للأغلى:\n${listText}`,
 };
 }
 }

 // 1B. Best / Safest among discussed medicines
 if (/(الافضل|الأفضل|احسن|أحسن|انسب|أنسب|اختار مين|اخد مين|آخد مين|which is best|best one)/i.test(q)) {
 const ranked = [...activeList].sort((a, b) => {
 const wc = warningCount(a.w) - warningCount(b.w);
 if (wc !== 0) return wc;
 return (Number(a.p) || 999) - (Number(b.p) || 999);
 });
 const best = ranked[0];
 const cheapest = [...activeList].filter((m) => Number(m.p) > 0).sort((a, b) => Number(a.p) - Number(b.p))[0];
 const matchedProfile = SYMPTOM_PROFILES.find((p) => p.titleAr === memory.lastSymptomTitleAr);
 return {
 handled: true,
 updatedMemory: memory,
 replyText: `من بين الأدوية اللي اتكلمنا عنها${memory.lastSymptomTitleAr ? `لـ (${memory.lastSymptomTitleAr})`: ''}:\n\n **الأفضل والأكثر توازناً في الأمان:** ${best.a || best.n} (${Number(best.p) > 0 ? `${best.p} ج.م`: 'حسب الصيدلية'})\n• ${describeWarningsAr(best.w)}.\n${matchedProfile ? `• ${matchedProfile.firstLineHintAr}\n`: ''}${cheapest && cheapest.i !== best.i ? `ولو الميزانية هي الأولوية، فـ **${cheapest.a || cheapest.n}** هو الأرخص (${cheapest.p} ج.م).\n`: ''}\n راجع الصيدلي دائماً لو عندك ضغط أو سكر أو حساسية دوائية قبل الاستخدام.`,
 };
 }

 // 1C. Condition-specific safety check on discussed medicines (Pregnancy, BP, Diabetes, Kidney, Liver, Heart, Lactation)
 const condMap: Array<{ re: RegExp; bit: number; label: string }> = [
 { re: /(حامل|الحمل|pregnant|pregnancy)/i, bit: 4, label: 'الحمل'},
 { re: /(رضاع|بترضع|مرضع|lactation|breastfeed)/i, bit: 8, label: 'الرضاعة'},
 { re: /(ضغط|الضغط|pressure|hypertension)/i, bit: 1, label: 'مرضى الضغط'},
 { re: /(سكر|السكر|diabetes)/i, bit: 2, label: 'مرضى السكر'},
 { re: /(كلى|الكلى|كلوى|kidney)/i, bit: 16, label: 'مرضى الكلى'},
 { re: /(كبد|الكبد|liver)/i, bit: 32, label: 'مرضى الكبد'},
 { re: /(قلب|القلب|heart)/i, bit: 64, label: 'مرضى القلب'},
 ];
 const condHit = condMap.find((c) => c.re.test(q));
 if (condHit) {
 const lines = activeList.map((m) => {
 const hasWarn = Boolean((Number(m.w) || 0) & condHit.bit);
 return `${hasWarn ? '': ''} **${m.a || m.n}**: ${
 hasWarn
 ? `يوجد تحذير مسجّل مع ${condHit.label} — لا يُنصح به دون استشارة الطبيب.`
 : `لا يوجد تحذير مباشر مسجّل مع ${condHit.label} في قاعدة البيانات (تأكد مع الصيدلي أيضاً).`
 }`;
 });
 return {
 handled: true,
 updatedMemory: memory,
 replyText: `فحص أمان الأدوية المذكورة بالنسبة لـ **${condHit.label}** (من قاعدة بيانات دوايا):\n\n${lines.join('\n')}`,
 };
 }

 // 1D. Cheaper bioequivalent alternatives for the discussed medicine
 if (/(بديل|مثيل|بدائل|alternative)/i.test(q)) {
 const target =
 /(تاني|ثاني|الثاني)/i.test(q) && activeList[1]
 ? activeList[1]
 : /(تالت|ثالث|الثالث)/i.test(q) && activeList[2]
 ? activeList[2]
 : activeList[0];
 const alts = getDawayaClassifiedAlternatives(target, 6).exactEquivalents || [];
 if (alts.length > 0) {
 const sorted = [...alts].sort((a, b) => (Number(a.p) || 9999) - (Number(b.p) || 9999)).slice(0, 4);
 return {
 handled: true,
 updatedMemory: {
 ...memory,
 lastRecommendedMeds: [target, ...sorted],
 lastSingleMed: target,
 },
 replyText: `أقرب المثائل المطابقة لـ **${target.a || target.n}** بنفس المادة الفعالة والتركيز والشكل الدوائي:\n\n${sorted
 .map((m, i) => formatMedLine(m, i))
 .join('\n')}\n\nيمكنك سؤالي الآن: «إيه الأرخص فيهم؟» أو «ينفع لمريض الضغط؟»`,
 };
 }
 }
 }

 // =========================================================================
 // 1E. A MEDICINE NAMED IN THE QUESTION: answer about the medicine
 // =========================================================================
 // Without this, "ينفع آخد X وأنا عندي ضغط عالي؟" fell through to the action engine and came back
 // as a "shall I save hypertension to your profile?" card instead of an answer about the medicine.
 {
 const symptomMatched = SYMPTOM_PROFILES.some((p) => p.pattern.test(q));
 if (!symptomMatched) {
 // A product is only offered when its own name is in the question. A fuzzy match used to answer
 // "ايه أحسن فيلم أشوفه؟" with a stomach drug.
 const named = findNamedProducts(q, allMeds, 3).filter((m) => {
 const ar = String((m as unknown as DawayaCompactIndexItem).a || '');
 const en = String((m as unknown as DawayaCompactIndexItem).n || '');
 return (ar && q.includes(ar)) || (en && q.toLowerCase().includes(en.toLowerCase()));
 });
 const decision = classifyQuestion({
 question: q,
 symptomMatched,
 conditions: readConditions(q).map((c) => c.id),
 namedProducts: named.map((m) => m.a || m.n),
 });
 if (decision.shape === 'comparison' && named.length >= 2) {
 return {
 handled: true,
 updatedMemory: memory,
 replyText: buildComparisonAnswer(named[0], named[1], q),
 };
 }
 if ((decision.shape === 'product' || decision.shape === 'factual') && named.length >= 1) {
 const item = named[0];
 const alternatives = allMeds
 .filter((m) => m && m.i !== item.i && Number(m.p) > 0 && sharesActive(m, item))
 .filter((m) => applyGate(q, [m as unknown as Record<string, unknown>]).kept.length > 0)
 .sort((a, b) => formRank(a) - formRank(b) || genericRank(a) - genericRank(b) || (Number(a.p) || 0) - (Number(b.p) || 0))
 .slice(0, 2);
 return {
 handled: true,
 updatedMemory: {
 ...memory,
 lastSingleMed: item,
 lastRecommendedMeds: [item, ...alternatives],
 },
 replyText: buildProductAnswer(item, q, alternatives, { concise: decision.shape === 'factual' }),
 };
 }
 }
 }

 // =========================================================================
 // 2. SYMPTOM TRIAGE & LOCAL RECOMMENDATIONS (100% FREE FROM DAWAYA DB)
 // =========================================================================
 for (const prof of SYMPTOM_PROFILES) {
 if (prof.pattern.test(q)) {
 const meds = pickRealMedsForKeywords(allMeds, prof.preferredKeywords);
 const emergency = emergencyLine(q);
 const gate = applyGate(q, meds as unknown as Record<string, unknown>[]);
 const gatedMeds = gate.kept as unknown as typeof meds;
 // Relevance: the gate decides what must not be offered, this decides what belongs in the answer.
 // If the gate emptied the list, search the catalogue for other products that treat the symptom
 // and pass the gate, so a cold with high blood pressure still gets paracetamol instead of nothing.
 const relevant = filterRelevantToProfile(gatedMeds, prof.id);
 const fallback = relevant.kept.length
 ? []
 : relevanceFallback(allMeds, prof.id, (m) => applyGate(q, [m as unknown as Record<string, unknown>]).kept.length > 0);
 const safeMeds = [...relevant.kept, ...fallback].slice(0, 3);
 const gateBlocks: string[] = [];
 if (emergency) gateBlocks.push(emergency);
 if (gate.leadAr && !emergency) gateBlocks.push(gate.leadAr);
 if (!emergency) {
 const decongestantRemoved = gate.removed.some((r) =>
 /سودوإيفيدرين|فينيلفرين|pseudoeph|phenyleph/i.test(`${r.becauseAr} ${JSON.stringify(r.med)}`)
 );
 const avoidText = prof.avoidAr + (decongestantRemoved
 ? ' وابعد عن أدوية الاحتقان اللي فيها سودوإيفيدرين أو فينيلفرين، لأنها مش مناسبة في الحالة اللي ذكرتها.'
 : '');
 const medsText = safeMeds.length
 ? safeMeds.map((m, i) => formatMedLine(m, i)).join('\n')
 : 'مفيش دواء مناسب في القائمة اللي عندي بعد استبعاد اللي مش مناسب لحالتك — اسأل الصيدلي قبل أي حاجة.';
 const sections: Array<{ label: string; text: string }> = [
 { label: 'إيه ده؟', text: `${prof.titleAr}: ${prof.explanationAr}` },
 { label: 'تعمل إيه؟', text: prof.selfCareAr },
 { label: 'تتجنب إيه وليه؟', text: avoidText },
 // The medicine is an option, never the lead: it comes after the non-drug measures and after
 // what to avoid, and it says so. Non-drug first in every symptom answer, short or long.
 { label: 'لو احتجت دوا', text: `جرّب اللي فوق الأول. لو الأعراض مضايقاك، ده اللي يناسب حالتك:\n${medsText}` },
 { label: 'امتى ترجع للدكتور؟', text: prof.redFlagAr },
 ];
 // Structure only when the answer is long enough to need signposting; a short answer is prose
 // with the label run into the sentence, because five headings on a two-line answer is a form.
 const bodyLength = sections.reduce((n, s) => n + s.text.length, 0);
 if (shouldShowSectionLabels(bodyLength)) {
 for (const s of sections) gateBlocks.push(`**${s.label}**\n${s.text}`);
 } else {
 for (const s of sections) gateBlocks.push(`**${s.label}** ${s.text}`);
 }
 // Supporting material only: which products were held back and why. The gate line, the avoidance
 // line and the escalation line stay in the body above and never collapse.
 if (gate.removed.length) {
 const support = gate.removed
 .slice(0, 6)
 .map((r) => {
 const med = r.med as unknown as DawayaCompactIndexItem;
 return `• ${med?.a || med?.n || 'دواء'}: ${r.becauseAr}`;
 })
 .join('\n');
 gateBlocks.push(`**تفاصيل الأمان**` + '\n' + support);
 }
 } else {
 // Emergency only. These two lines used to be attached to the wrong `if` and were appended to
 // every answer that had nothing removed, which put convulsion advice in a plain cold answer.
 gateBlocks.push('متديلهوش أي دوا دلوقتي قبل ما حد يشوفه.');
 gateBlocks.push('ولو التشنج وقف، لسه لازم طبيب يشوفه النهاردة.');
 }
 // A matched symptom is always answered here, even when no medicine survives the
 // safety/relevance filters: falling through would let the general model name a
 // medicine of its own (the الليرست-for-bloating failure). Memory likewise holds
 // only the medicines actually offered, never the pre-filter keyword picks.
 return {
 handled: true,
 updatedMemory: {
 lastSymptomTitleAr: prof.titleAr,
 lastRecommendedMeds: safeMeds,
 lastSingleMed: safeMeds[0] || null,
 },
 replyText: gateBlocks.join('\n\n'),
 };
 }
 }

 // =========================================================================
 // 3. DIRECT SINGLE-MEDICINE LOOKUP FROM DAWAYA 26,572 DB (100% FREE)
 // =========================================================================
 const cleanedDrugQuery = q
 .replace(/(ما هو|ايه هو|إيه هو|سعر|بكام|معلومات عن|تفاصيل|المادة الفعالة|بديل|دواء|دوا|برشام|أقراص|شراب|كريم|عن)/gi, '')
 .replace(/\s+/g, '')
 .trim();

 if (cleanedDrugQuery.length >= 3 && cleanedDrugQuery.split('').length <= 4) {
 const matches = getDawayaSearchSuggestions(allMeds, cleanedDrugQuery, 4).items || [];
 if (matches.length > 0) {
 const top = matches[0];
 const alts = (getDawayaClassifiedAlternatives(top, 4).exactEquivalents || []).slice(0, 3);
 return {
 handled: true,
 updatedMemory: {
 lastSymptomTitleAr: null,
 lastRecommendedMeds: [top, ...alts],
 lastSingleMed: top,
 },
 replyText: `**${top.a || top.n}**${top.n && top.a && top.n !== top.a ? `(${top.n})`: ''}\n• **السعر المسجّل:** ${Number(top.p) > 0 ? `${top.p} ج.م`: 'غير مسجل حالياً'}\n• **المادة الفعالة:** ${top.g || 'غير محددة'}\n• **الشكل الدوائي:** ${top.f || '—'} ${top.s ? `(${top.s})`: ''}\n• **الأمان:** ${describeWarningsAr(top.w)}.${
 alts.length > 0
 ? `\n\n⇄ **مثائل مطابقة بنفس المادة الفعالة:**\n${alts.map((a, i) => formatMedLine(a, i)).join('\n')}`
 : ''
 }`,
 };
 }
 }

 return { handled: false, replyText: '', updatedMemory: memory };
}
