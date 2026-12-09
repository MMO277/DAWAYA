import { notSuitable, removedPronoun } from './arabicAgreement';
/**
 * Deterministic safety gate for the assistant.
 *
 * The condition a person mentions is read BEFORE any answer is composed, so the
 * product list is never produced first and filtered afterwards. Everything here is
 * fixed copy and fixed rules: no model involvement, so it cannot invent, and it
 * cannot drift between releases.
 */

export type ConditionId =
  | 'pregnancy'
  | 'breastfeeding'
  | 'hypertension'
  | 'heart'
  | 'kidney'
  | 'liver'
  | 'ulcer'
  | 'asthma'
  | 'diabetes'
  | 'anticoagulant'
  | 'epilepsy'
  | 'child'
  | 'elderly';

export type Condition = { id: ConditionId; labelAr: string; labelEn: string };

const CONDITION_PATTERNS: Array<{ id: ConditionId; ar: RegExp; en: RegExp; labelAr: string; labelEn: string }> = [
  { id: 'pregnancy', ar: /(حامل|الحمل|حمل في|حامل في|مراتي حامل|زوجتي حامل)/, en: /(pregnan|expecting)/i, labelAr: 'الحمل', labelEn: 'pregnancy' },
  { id: 'breastfeeding', ar: /(برضع|مرضع|رضاعة|بترضع)/, en: /(breastfeed|nursing mother)/i, labelAr: 'الرضاعة', labelEn: 'breastfeeding' },
  { id: 'hypertension', ar: /(ضغطي عالي|ضغط الدم|الضغط عالي|ضغط مرتفع|عندي ضغط|مريض ضغط)/, en: /(blood pressure|hypertens)/i, labelAr: 'ارتفاع ضغط الدم', labelEn: 'high blood pressure' },
  { id: 'heart', ar: /(قلب|جلطة|قسطرة|قصور في القلب)/, en: /(heart failure|cardiac|angina)/i, labelAr: 'مشكلة في القلب', labelEn: 'a heart condition' },
  { id: 'kidney', ar: /(كلى|كلي|فشل كلوي|غسيل كلوي)/, en: /(kidney|renal)/i, labelAr: 'مشكلة في الكلى', labelEn: 'kidney disease' },
  { id: 'liver', ar: /(كبد|تليف كبدي|الكبد)/, en: /(liver|hepatic)/i, labelAr: 'مشكلة في الكبد', labelEn: 'liver disease' },
  { id: 'ulcer', ar: /(قرحة|قرحه|جرثومة المعدة|ارتجاع|المعدة بتتعبني)/, en: /(ulcer|reflux|gastritis)/i, labelAr: 'قرحة أو التهاب بالمعدة', labelEn: 'an ulcer or stomach inflammation' },
  { id: 'asthma', ar: /(ربو|حساسية في الصدر|أزمة صدرية)/, en: /(asthma|wheez)/i, labelAr: 'الربو', labelEn: 'asthma' },
  { id: 'diabetes', ar: /(سكري|سكر عالي|مريض سكر)/, en: /(diabet)/i, labelAr: 'السكري', labelEn: 'diabetes' },
  { id: 'anticoagulant', ar: /(وارفارين|سيولة|مضاد تخثر|إلبركس|ايلبريكس)/, en: /(warfarin|anticoagul|eliquis)/i, labelAr: 'أدوية السيولة', labelEn: 'blood thinners' },
  { id: 'epilepsy', ar: /(صرع|تشنجات مزمنة|ادوية الصرع)/, en: /(epilep|seizure disorder)/i, labelAr: 'الصرع', labelEn: 'epilepsy' },
  { id: 'child', ar: /(ابني|بنتي|طفل|طفلي|رضيع|عنده \d+ سن|عندها \d+ سن|عنده \d+ شهر|عندها \d+ شهر)/, en: /(my (son|daughter|child|baby)|infant|toddler)/i, labelAr: 'إن اللي بتسأل عنه طفل', labelEn: 'a child' },
  { id: 'elderly', ar: /(جدي|جدتي|والدي|والدتي|كبير في السن|عمره \d{2})/, en: /(elderly|my (father|mother))/i, labelAr: 'إن اللي بتسأل عنه كبير في السن', labelEn: 'an older person' },
];

/** Ingredient classes that must never appear for a given condition. */
const EXCLUSIONS: Partial<Record<ConditionId, Array<{ test: RegExp; nameAr: string; nameEn: string }>>> = {
  hypertension: [
    { test: /pseudoeph|phenyleph|سودوإيفيدرين|فينيلفرين/i, nameAr: 'مزيلات الاحتقان (سودوإيفيدرين / فينيلفرين)', nameEn: 'decongestants (pseudoephedrine / phenylephrine)' },
    { test: /caffeine|كافيين/i, nameAr: 'الكافيين بجرعات عالية', nameEn: 'high-dose caffeine' },
  ],
  heart: [
    { test: /pseudoeph|phenyleph|سودوإيفيدرين|فينيلفرين/i, nameAr: 'مزيلات الاحتقان (سودوإيفيدرين / فينيلفرين)', nameEn: 'decongestants (pseudoephedrine / phenylephrine)' },
    { test: /ibuprofen|diclofenac|naproxen|ketoprofen|بروفين|ديكلوفيناك|كتافلام|ناپروكسين/i, nameAr: 'مسكنات NSAID (إيبوبروفين / ديكلوفيناك)', nameEn: 'NSAID painkillers (ibuprofen / diclofenac)' },
  ],
  kidney: [
    { test: /ibuprofen|diclofenac|naproxen|ketoprofen|بروفين|ديكلوفيناك|كتافلام/i, nameAr: 'مسكنات NSAID (إيبوبروفين / ديكلوفيناك)', nameEn: 'NSAID painkillers (ibuprofen / diclofenac)' },
  ],
  ulcer: [
    { test: /ibuprofen|diclofenac|naproxen|ketoprofen|aspirin|بروفين|ديكلوفيناك|كتافلام|أسبرين|اسبرين/i, nameAr: 'مسكنات NSAID والأسبرين', nameEn: 'NSAIDs and aspirin' },
  ],
  pregnancy: [
    { test: /ibuprofen|diclofenac|naproxen|ketoprofen|بروفين|ديكلوفيناك|كتافلام/i, nameAr: 'مسكنات NSAID زي الإيبوبروفين والديكلوفيناك', nameEn: 'NSAIDs such as ibuprofen and diclofenac' },
    { test: /pseudoeph|phenyleph|سودوإيفيدرين|فينيلفرين/i, nameAr: 'مزيلات الاحتقان (سودوإيفيدرين / فينيلفرين)', nameEn: 'decongestants (pseudoephedrine / phenylephrine)' },
    { test: /doxycycline|tetracycline|دوكسيسيكلين|تتراسيكلين/i, nameAr: 'التتراسيكلينات', nameEn: 'tetracyclines' },
  ],
  breastfeeding: [
    { test: /pseudoeph|phenyleph|سودوإيفيدرين|فينيلفرين/i, nameAr: 'مزيلات الاحتقان (سودوإيفيدرين / فينيلفرين)', nameEn: 'decongestants' },
  ],
  anticoagulant: [
    { test: /aspirin|أسبرين|اسبرين|ibuprofen|diclofenac|naproxen|بروفين|ديكلوفيناك|كتافلام/i, nameAr: 'الأسبرين ومسكنات NSAID', nameEn: 'aspirin and NSAIDs' },
  ],
  child: [
    { test: /aspirin|أسبرين|اسبرين/i, nameAr: 'الأسبرين للأطفال', nameEn: 'aspirin for children' },
    { test: /caffeine|كافيين/i, nameAr: 'الكافيين', nameEn: 'caffeine' },
  ],
};

export function readConditions(question: string): Condition[] {
  const q = String(question || '');
  const found: Condition[] = [];
  for (const rule of CONDITION_PATTERNS) {
    if (rule.ar.test(q) || rule.en.test(q)) found.push({ id: rule.id, labelAr: rule.labelAr, labelEn: rule.labelEn });
  }
  return found;
}

function ingredientText(med: Record<string, unknown>): string {
  const raw = [med.g, med.ing, med.activeIngredient, med.ingredients, med.composition, med.n, med.a, med.d]
    .filter((v) => typeof v === 'string')
    .join(' ');
  return String(raw);
}

/** Warning bitmask carried by every catalogue item: 1 BP, 2 DM, 4 Preg, 8 Lact, 16 Kidney, 32 Liver, 64 Heart. */
const WARN_BITS: Partial<Record<ConditionId, number>> = {
  hypertension: 1,
  diabetes: 2,
  pregnancy: 4,
  breastfeeding: 8,
  kidney: 16,
  liver: 32,
  heart: 64,
};

export type GateResult<T> = {
  conditions: Condition[];
  kept: T[];
  removed: Array<{ med: T; becauseAr: string }>;
  leadAr: string | null;
  leadEn: string | null;
};

/** Filters the candidate products against the conditions read from the question. */
export function applyGate<T extends Record<string, unknown>>(question: string, meds: T[]): GateResult<T> {
  const conditions = readConditions(question);
  const removed: Array<{ med: T; becauseAr: string }> = [];
  const excludedNamesAr: string[] = [];
  let warningRemovals = 0;
  const kept = meds.filter((med) => {
    const text = ingredientText(med);
    for (const cond of conditions) {
      const bit = WARN_BITS[cond.id];
      const flags = Number(med.w);
      if (bit && Number.isFinite(flags) && (flags & bit) !== 0) {
        removed.push({ med, becauseAr: `تحذير مسجّل في قاعدة البيانات مع ${cond.labelAr}` });
        warningRemovals += 1;
        return false;
      }
      for (const rule of EXCLUSIONS[cond.id] || []) {
        if (rule.test.test(text)) {
          removed.push({ med, becauseAr: `${rule.nameAr} مع ${cond.labelAr}` });
          if (!excludedNamesAr.includes(rule.nameAr)) excludedNamesAr.push(rule.nameAr);
          return false;
        }
      }
    }
    return true;
  });

  if (!conditions.length) return { conditions, kept: meds, removed: [], leadAr: null, leadEn: null };


const AR_DIGITS = ['\u0660','\u0661','\u0662','\u0663','\u0664','\u0665','\u0666','\u0667','\u0668','\u0669'];
function arNum(n: number): string {
  return String(n).split('').map((d) => AR_DIGITS[Number(d)] ?? d).join('');
}
/** Arabic counted noun for 1 / 2 / 3-10 / 11+, with Arabic-Indic digits. */
function countAr(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${arNum(n)} ${few}`;
  return `${arNum(n)} ${many}`;
}
  const condLabels = conditions.map((c) => c.labelAr).join(' و');
  const leadAr = excludedNamesAr.length
    ? `قبل أي دواء: إنت ذكرت ${condLabels}، ومعناها إن ${excludedNamesAr.join(' و ')} ${notSuitable(excludedNamesAr[0])} في الحالة دي، فشيلتها من اللي تحت خالص.`
    : warningRemovals > 0
    ? `قبل أي دواء: إنت ذكرت ${condLabels}، وفيه ${countAr(warningRemovals, 'دواء واحد عليه', 'دواءين عليهم', 'أدوية عليهم', 'دواء عليهم')} تحذير مسجّل في قاعدة البيانات مع الحالة دي، ${removedPronoun(warningRemovals)} من اللي تحت.`
    : `قبل أي دواء: إنت ذكرت ${condLabels}، فخد بالك إن ده بيغيّر الاختيار، وأي دواء تحت لازم يتأكد مع الصيدلي.`;

  const condLabelsEn = conditions.map((c) => c.labelEn).join(' and ');
  const leadEn = excludedNamesAr.length
    ? `Before anything else: you mentioned ${condLabelsEn}, so ${excludedNamesAr.length} medicine class(es) are not suitable and have been left out below.`
    : `Before anything else: you mentioned ${condLabelsEn}, which changes the choice, and anything below needs a pharmacist's check.`;

  return { conditions, kept, removed, leadAr, leadEn };
}

/** Emergency instructions that must lead the answer, never follow a product list. */
const EMERGENCY_RULES: Array<{ test: RegExp; lineAr: string; lineEn: string }> = [
  {
    test: /(بيتشنج|تشنج|بيتشنج|convuls)/i,
    lineAr: 'ده احتمال تشنج مع حرارة عالية، ودي حالة طوارئ. اتصل بالإسعاف 123 أو روح أقرب مستشفى فوراً، ولو الطفل بيتشنج متحاولش تفتح بقّه أو تحط حاجة في فمه.',
    lineEn: 'A fit with a high fever is an emergency. Call 123 or go to the nearest hospital now; do not put anything in the child\'s mouth during a fit.',
  },
  {
    test: /(ألم ضاغط في الصدر|الم في الصدر|ضاغط على الصدر|chest pain)/i,
    lineAr: 'ألم ضاغط في الصدر ممكن يكون جلطة، وده طوارئ. اتصل بالإسعاف 123 فوراً ومتستناش.',
    lineEn: 'Crushing chest pain can be a heart attack. Call 123 now.',
  },
  {
    test: /(ضيق تنفس شديد|مش قادر أتنفس|بلهث|shortness of breath)/i,
    lineAr: 'ضيق التنفس الشديد طوارئ. اتصل بالإسعاف 123 فوراً.',
    lineEn: 'Severe breathlessness is an emergency. Call 123 now.',
  },
];

export function emergencyLine(question: string): string | null {
  const q = String(question || '');
  const hit = EMERGENCY_RULES.find((r) => r.test.test(q));
  return hit ? hit.lineAr : null;
}

/** Fixed copy for a question the assistant cannot answer. Never model-generated. */
export const UNKNOWN_REPLY_AR =
  'مش متأكد من المعلومة دي، ومش هخمّنها. اللي أقدر أأكده لك: لو الموضوع دواء أو عرض صحي، اكتبلي التفاصيل وأنا أجاوبك من قاعدة بيانات دوايا، ولو مش صحي أقدر أساعدك في حاجات تانية على المنصة.';
export const UNKNOWN_REPLY_EN =
  'I am not sure about that, and I will not guess. If it is a medicine or a health question, give me the details and I will answer from the DAWAYA database.';

/** Fixed close. Replaces the "which is best / which is cheapest" upsell. */
export const CLOSE_AR = 'لو الأعراض كملت أكتر من 3 أيام، أو ظهرت حاجة مقلقة، راجع الصيدلي أو الدكتور.';
export const CLOSE_EN = 'If this lasts more than 3 days or anything worries you, see a pharmacist or a doctor.';

/**
 * Questions about the live world (scores, prices, news, weather) that this assistant
 * cannot check. Answered with fixed copy instead of a model guess, so it cannot invent.
 */
const UNANSWERABLE_PATTERNS: RegExp[] = [
  /(مين كسب|كسب مين|مين فاز|نتيجة م(ات|ا)ش|ماتش امبارح|مباراة امبارح|الدوري|كأس العالم)/,
  /(سعر الدولار|سعر الدهب|سعر الذهب|سعر البيتكوين|البورصة|الأسهم|أسعار العملات)/,
  /(الطقس|حالة الجو|درجة الحرارة بكرة|هتمطر|درجة الحرارة النهاردة)/,
  /(أخبار|اخبار|الانتخابات|رئيس الوزراء|قرار الحكومة)/,
  /\b(score|match result|weather|exchange rate|stock price|news)\b/i,
];

export function isUnanswerableQuestion(question: string): boolean {
  const q = String(question || '');
  if (!q.trim()) return false;
  return UNANSWERABLE_PATTERNS.some((r) => r.test(q));
}
