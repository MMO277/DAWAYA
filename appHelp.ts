/**
 * Questions about the app itself, answered locally and briefly (`appHelp.ts`).
 *
 * "عندي مشكلة في العربية", "التطبيق مش بيفتح", "نسيت الباسورد" are not clinical questions and
 * used to go to the model, which answered them like a patient. They get a short, useful line
 * instead: where the thing lives, what to try, and an invitation to describe the problem.
 *
 * The one rule that outranks usefulness: this class may never swallow a medical question. A
 * question carrying a symptom, a drug, a condition, a dose or a prescription keeps its clinical
 * answer, so `hasMedicalCue` is checked first and any hit means no app-help reply at all.
 */

const MEDICAL_CUES =
  /(ألم|الم|وجع|صداع|صداغ|شقيقة|حرارة|سخونية|سخونه|برد|رشح|زكام|كحة|كحه|بلغم|حموضة|حرقان|مغص|اسهال|إسهال|امساك|إمساك|قيء|ترجيع|دوخة|دوخه|دوار|طفح|هرش|حساسية|حساسيه|التهاب|عدوى|عدوي|بكتيريا|فيروس|ضغط|سكر|سكر الدم|حامل|حمل|رضاعة|رضاعه|دورة|طمث|جرعة|جرعه|جرعات|دوا|دواء|أدوية|ادوية|حبوب|برشام|كبسول|شراب|قطرة|قطره|مرهم|كريم|لبوس|حقنة|حقنه|فيتامين|مكمل|مضاد حيوي|مسكن|خافض|أنيميا|انيميا|تليف|كبد|كلى|كلي|قلب|صدر|نفس|تنفس|تشنج|إغماء|اغماء|نزيف|ورم|سرطان|سعال|ربو|حساسية الصدر|مزرعة|تحليل|روشتة|روشته|وصفة|وصفه|عيادة|طبيب|دكتور|صيدلي|صيدلية|مستشفى|طوارئ|تطعيم|سعر|بكام|بديل|بدائل|الجرعة|جرعته|هل ينفع|ينفع للحامل)/i;

/** True when the question carries anything medical: symptom, drug, condition, dose, prescription. */
export function hasMedicalCue(raw: string): boolean {
  return MEDICAL_CUES.test(String(raw || ''));
}

type AppHelpKind = 'language' | 'appProblem' | 'account' | 'whereIsIt';

const CUES: Array<{ kind: AppHelpKind; pattern: RegExp }> = [
  { kind: 'account', pattern: /(حساب|حسابي|تسجيل الدخول|دخول|باسورد|كلمة السر|كلمه السر|password|logout|خروج|اشتراك|تفعيل)/i },
  { kind: 'language', pattern: /(اللغة|لغه|العربية|الانجليزية|الإنجليزية|الترجمة|ترجمة|عربي|انجليزي|إنجليزي)/i },
  {
    kind: 'whereIsIt',
    pattern: /(فين|وين|مكان|ألاقي|الاقي|ازاي|إزاي|إزاى|طريقة|أعمل|اعمل|أستخدم|استخدم|زر|زرار|صفحة|الصفحه|قسم|تاب|button|how do i|where is)/i,
  },
  {
    kind: 'appProblem',
    pattern: /(التطبيق|الابليكشن|الأبليكشن|الموقع|مش بيفتح|مش شغال|بيعلق|بيهنج|بطيء|بطئ|مشكلة|مشكله|مش بيعمل|خطأ|ايرور|error|باج|bug|تحديث|تحميل|تحمّل|تثبيت|نوتيفيكيشن|إشعار|اشعار|المنبه|المنبّه)/i,
  },
];

const REPLIES: Record<AppHelpKind, string[]> = {
  language: [
    'تقدر تغيّر لغة التطبيق من الإعدادات: اختار «اللغة» وغيّرها لعربي أو إنجليزي. قولي إيه اللي مش ظاهر صح وأنا أوصلك.',
    'اللغة بتتغير من صفحة الإعدادات، ومنها العربية والإنجليزية. لو فيه نص طالع غلط قولي فين بالظبط.',
  ],
  appProblem: [
    'قولي إيه اللي بيحصل بالظبط وأنا أوصلك للمكان الصح: لو التطبيق مش بيفتح جرّب تقفله وتفتحه تاني، ولو على الموبايل حدّثه من المتجر.',
    'تمام، قولي المشكلة في أي شاشة وبتظهر إمتى، وأنا أقولك الخطوة اللي بعدها.',
  ],
  account: [
    'تسجيل الدخول واستعادة كلمة السر من صفحة «حسابي». لو مش فاكر الباسورد اختار «نسيت كلمة السر» وهيجيلك رابط على بريدك.',
    'الحساب بيتظبط من «حسابي»: الدخول، الخروج، وتغيير كلمة السر. قولي إيه اللي واقف معاك.',
  ],
  whereIsIt: [
    'أقدر أوصلك: المنبه في «الجرعات»، رفع الروشتة من «ارفع روشتة»، والحساسية في «فاحص الحساسية». تحب تبدأ بإيه؟',
    'كل حاجة ليها مكانها في الشريط تحت: الأدوية، المساعد، والجرعات. قولي إنت عايز توصل لإيه.',
  ],
};

function pick(list: string[], seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 100000;
  return list[h % list.length];
}

/**
 * A short app-help reply, or null when the input is medical or is not about the app at all.
 * Medical always wins: one medical cue and this returns null, whatever else the question says.
 */
export function appHelpReply(raw: string): string | null {
  const q = String(raw || '')
    .replace(/\u0640/g, '')
    .trim();
  if (!q || q.length > 120) return null;
  if (hasMedicalCue(q)) return null;
  for (const cue of CUES) if (cue.pattern.test(q)) return pick(REPLIES[cue.kind], q);
  return null;
}
