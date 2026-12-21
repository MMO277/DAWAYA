/**
 * Lightweight per-medicine guidance rules (occupational, hydration,
 * pill-splitting/meal, sudden-stop rebound). Split out of
 * medicationSafetyEngine.ts so medicine/search pages can render these
 * without downloading the full safety engine + interaction rule shards.
 * The engine re-exports these for existing importers.
 */
export interface OccupationalHazardAlert {
 drugName: string;
 hazardLevel: 'critical_danger'| 'caution';
 warningAr: string;
 safeWorkAdviceAr: string;
}

export function evaluateOccupationalDrugSafety(
 drugNames: string[],
 occupation?: string,
 factoryHazards?: string[],
 workNotes?: string
): OccupationalHazardAlert[] {
 const alerts: OccupationalHazardAlert[] = [];
 const isDriverOrMachinist =
 occupation === 'driver_transport'|| occupation === 'machinery_factory';

 // High sedative / vision blurring drug patterns
 const SEDATING_PATTERNS = [
 { pattern: /(كلورفينيرامين|كونجستال|كومتركس|كولد كنترول|123|فلورست|انتينال|تريتيكو|ديازيبام|ليريكا|بريجابالين|نيورونتين|جابابنتين|كودايين|ترامادول|كيتوتيفين|تلفاست|زايرتك|سيتريزين)/i, level: 'critical_danger'as const, warningAr: 'يسبب نعاساً شديداً وثقل رأس وبطء رد الفعل لعدة ساعات'},
 { pattern: /(بيتاسيرك|موتيلات|دايمينهيدرينات|درامامين|ميترونيدازول)/i, level: 'caution'as const, warningAr: 'قد يسبب دوخة مؤقتة أو زغللة في الرؤية'},
 ];

 // Chest / Lung risk patterns for factory workers exposed to dust, powder, or chemicals
 const RESPIRATORY_CHEST_RISKS = [
 { pattern: /(بروبرانولول|إنديرال|بيسوبرولول|كونكور|كارفيديلول|أتينولول)/i, warningAr: 'قد يسبب انقباضاً بالشعب الهوائية وزيادة ضيق التنفس مع التعرض لأتربة أو بودرة المصنع.'},
 { pattern: /(كابتوبريل|كابوتين|إنالابريل|رينيتك|راميبريل|تريتاس)/i, warningAr: 'يسبب سعالاً جافاً ومستمراً قد يتفاقم بشدة مع أتربة وبودرة وغبار بيئة المصنع.'},
 ];

 for (const drug of drugNames) {
 for (const rule of SEDATING_PATTERNS) {
 if (rule.pattern.test(drug)) {
 if (isDriverOrMachinist) {
 alerts.push({
 drugName: drug,
 hazardLevel: 'critical_danger',
 warningAr: `تنبيه السلامة المهنية: مهنتك مسجلة (${occupation === 'driver_transport'? 'سائق طريق': 'عامل مصنع وماكينات'}). هذا الدواء (${drug}) ${rule.warningAr} ويمنع القيادة وتشغيل الآلات بتاتاً أثناء مفعوله!`,
 safeWorkAdviceAr: 'يفضل تناول الجرعة قبل النوم مباشرة أو طلب بديل مضاد للحساسية لا يسبب النعاس (مثل لوراتادين أو ديسلوراتادين).',
 });
 }
 break;
 }
 }

 if (occupation === 'machinery_factory'&& (factoryHazards?.length || workNotes)) {
 for (const rule of RESPIRATORY_CHEST_RISKS) {
 if (rule.pattern.test(drug)) {
 alerts.push({
 drugName: drug,
 hazardLevel: 'caution',
 warningAr: `تنبيه الجهاز التنفسي لبيئة العمل: بما أنك تتعرض لأتربة وبودرة أو كيماويات في عملك، فهذا الدواء (${drug}) ${rule.warningAr}`,
 safeWorkAdviceAr: 'يُرجى استشارة الطبيب لوصف بديل موسع للشعب أو خافض للضغط لا يحفز السعال التحسسي.',
 });
 break;
 }
 }
 }
 }

 return alerts;
}

export interface DrugHydrationRequirement {
 needsExtraWater: boolean;
 cupsRequired: number;
 stayUprightMinutes?: number;
 titleAr: string;
 titleEn: string;
 reasonAr: string;
 reasonEn: string;
 badgeAr: string;
}

/**
 * Evaluates whether a medication requires mandatory extra water intake (e.g. 2 full cups)
 * or staying upright for 30 minutes to prevent pill esophagitis or renal crystal nephropathy.
 */
export function evaluateDrugHydrationRequirement(
 drugNames: string[]
): DrugHydrationRequirement | null {
 const combined = drugNames.filter(Boolean).join('').toLowerCase();

 // 1. Esophageal ulceration risk (Tetracyclines, Doxycycline, Bisphosphonates, Clindamycin, Iron, Potassium)
 if (
 /(دوكسيسيكلين|فيبراميسين|دوكسي|تتراسيكلين|أليندرونات|فوساماكس|كليندامايسين|دالاسين|حديد|فيروجلوبين|فوار|بوتاسيوم|أسبيرين|إيبوبروفين|بروفين|كتافلام|فولتارين|ديكلوفيناك|ميلوكسيكام|سيليبريكس)/i.test(
 combined
 )
 ) {
 const isEsophagealStrict = /(دوكسيسيكلين|فيبراميسين|دوكسي|تتراسيكلين|أليندرونات|فوساماكس|كليندامايسين|دالاسين)/i.test(
 combined
 );
 if (isEsophagealStrict) {
 return {
 needsExtraWater: true,
 cupsRequired: 2,
 stayUprightMinutes: 30,
 titleAr: 'إرشاد تناول الجرعة: كوبا ماء كاملان + عدم الاستلقاء 30 دقيقة',
 titleEn: 'Mandatory Hydration: 2 Full Glasses of Water + Stay Upright 30 Mins',
 reasonAr:
 'هذا الدواء قد يلتصق بجدار المريء ويسبب تقرحاً حاداً وحرقاناً شديداً إذا بُلع بقليل من الماء أو قبل النوم مباشرة.',
 reasonEn:
 'This medication can cause severe pill esophagitis if taken with little water or right before lying down.',
 badgeAr: 'يشترط كوبا ماء + عدم الاستلقاء',
 };
 }

 return {
 needsExtraWater: true,
 cupsRequired: 2,
 titleAr: 'منبه شرب الماء الإجباري لحماية الكلى والمعدة (كوبا ماء مع الجرعة)',
 titleEn: 'Hydration Guard: Drink 2 Full Glasses of Water with Dose',
 reasonAr:
 'تناول هذا الدواء مع وفرة من الماء (كوبين كاملين) يحمي الكلى من التركيز الدوائي ويخفف تخريش جدار المعدة.',
 reasonEn:
 'Drinking plenty of water with this medication protects kidney filtration and reduces gastric irritation.',
 badgeAr: 'يشترط كوبا ماء مع الجرعة',
 };
 }

 // 2. Renal crystal formation risk (Fluoroquinolones: Ciprofloxacin, Levofloxacin; Sulfonamides: Septrin, Sutrim; Acyclovir; Uric acid meds)
 if (
 /(سيبروفلوكساسين|سيبروباي|سيبرو|تافانيك|ليفوفلوكساسين|موكسيفلوكساسين|أفالوكس|سبترين|سوتريم|سلفا|أسيكلوفير|زوفيراكس|زيلوريك|ألوبيورينول|فيبوكسوستات|يوروسولفين|فوار)/i.test(
 combined
 )
 ) {
 return {
 needsExtraWater: true,
 cupsRequired: 2,
 titleAr: 'إرشاد تناول الجرعة: اشرب كوبين ماء كاملين لمنع ترسب الأملاح بالكلى',
 titleEn: 'Renal Hydration Guard: Drink 2 Full Glasses of Water to Prevent Crystals',
 reasonAr:
 'يتركز هذا الدواء في المسالك البولية وقد يكوّن بلورات أو أملاحاً بالكلى في حالة الجفاف؛ شرب الماء بكثرة ضروري طوال اليوم.',
 reasonEn:
 'This drug concentrates in urine and can form renal crystals if dehydrated; maintain high fluid intake.',
 badgeAr: 'حماية الكلى: كوبا ماء',
 };
 }

 return null;
}

export interface PillSplittingAndMealProtocol {
 splittingStatus: 'forbidden_sr_ec'| 'capsule_no_open'| 'non_oral'| 'splittable_scored'| 'unknown_check_leaflet';
 splittingTitleAr: string;
 splittingTitleEn: string;
 splittingReasonAr: string;
 splittingReasonEn: string;
 splittingBadgeAr: string;
 mealTiming: 'empty_stomach'| 'after_food'| 'with_meal'| 'morning_fasting'| 'flexible';
 mealTitleAr: string;
 mealTitleEn: string;
 mealReasonAr: string;
 mealReasonEn: string;
 mealBadgeAr: string;
}

export interface SuddenStopReboundAlert {
 riskLevel: 'critical_rebound'| 'course_completion';
 categoryTitleAr: string;
 categoryTitleEn: string;
 reboundDangerAr: string;
 reboundDangerEn: string;
 safeDiscontinuationAr: string;
 safeDiscontinuationEn: string;
 badgeAr: string;
}

/**
 * Evaluates Pill Splitting / Crushing safety and Optimal Meal Timing protocol
 * based on pharmaceutical formulation (SR/XR/EC/Capsule/Tablet) and active ingredient.
 */
export function evaluatePillSplittingAndMealProtocol(
 drugNames: string[],
 dosageForm?: string
): PillSplittingAndMealProtocol {
 const combined = drugNames.filter(Boolean).join('').toLowerCase();
 const form = (dosageForm || '').toLowerCase();

 // 1. Determine Splitting Status
 // Unknown formulation: never assume a tablet may be split. Only the product
 // leaflet (or a pharmacist) can confirm splitting/crushing for this pack.
 let splittingStatus: PillSplittingAndMealProtocol['splittingStatus'] = 'unknown_check_leaflet';
 let splittingTitleAr = 'تقسيم القرص غير مؤكد — راجع نشرة العبوة أو الصيدلي';
 let splittingTitleEn = 'Splitting not confirmed — check the pack leaflet or a pharmacist';
 let splittingReasonAr =
 'مش كل قرص ينفع يتقسم أو يتطحن، ووجود خط في النص مش ضمان. ابلع القرص كاملاً إلا لو نشرة المستحضر نفسه أو الصيدلي أكدوا إن التقسيم مسموح لهذه العبوة بالذات.';
 let splittingReasonEn =
 'Not every tablet may be split or crushed, and a score line is not a guarantee. Swallow whole unless this product\'s own leaflet or a pharmacist confirms splitting is allowed for this pack.';
 let splittingBadgeAr = 'ابتلع كاملاً حتى التأكد';

 // Non-oral or liquid forms
 if (
 form.includes('syrup') ||
 form.includes('suspension') ||
 form.includes('drops') ||
 form.includes('ampoule') ||
 form.includes('vial') ||
 form.includes('injection') ||
 form.includes('cream') ||
 form.includes('ointment') ||
 form.includes('gel') ||
 /(شراب|معلق|نقط|أمبول|فيال|حقن|كريم|مرهم|جل|لبوس|اقماع|بخاخ)/.test(combined)
 ) {
 splittingStatus = 'non_oral';
 splittingTitleAr = 'مستحضر غير مخصص للتقسيم (تُلتزم وحدة القياس المرجعية)';
 splittingTitleEn = 'Non-splittable dosage form (Use calibrated measure)';
 splittingReasonAr =
 'يُحظر تخفيف المستحضر أو تجزئته عشوائياً؛ استخدم أداة القياس المعيارية أو التعليمات الموضعية المحددة.';
 splittingReasonEn =
 'Do not dilute or split arbitrarily; use the calibrated dosing device or standard unit.';
 splittingBadgeAr = 'وحدة قياس محددة';
 } else if (
 /\b(sr|xr|mr|xl|cr|er|la|retard|ec|gastro|enteric)\b/i.test(combined) ||
 /(ممتد المفعول|طويل المفعول|مغلف معويا|أوميبرازول|بانتوبرازول|إيزوميبرازول|لانزوبرازول|كونترولوك|نكسيوم|أنتودين|ديباكين كرونو|تيجريتول سي آر|ترامادول اس ار|دلتازيم|أدالات ل أ|جلوكوفاج اكس ار|كلاسيـد اكس ال)/i.test(
 combined
 )
 ) {
 splittingStatus = 'forbidden_sr_ec';
 splittingTitleAr = 'يُحظر كسر أو مضغ أو طحن القرص (ممتد المفعول / مغلف معوياً)';
 splittingTitleEn = 'Do NOT Split, Crush, or Chew (Extended-Release / Enteric-Coated)';
 splittingReasonAr =
 'كسر أو طحن هذا القرص يدمر الغلاف الدوائي المبرمج، مما يؤدي لتفريغ الجرعة كاملة دفعة واحدة (سمية دوائية) أو تلف المادة الفعالة بحمض المعدة.';
 splittingReasonEn =
 'Splitting or crushing destroys the controlled-release matrix or enteric coating, risking dose dumping or acid degradation.';
 splittingBadgeAr = 'ممنوع الكسر أو الطحن';
 } else if (
 /\b(f\.c\.|film[- ]?coated|coated tablets?)\b/i.test(combined) ||
 /f\.c\.|film|coated/.test(form) ||
 /(مغلف|مكسو)/.test(combined)
 ) {
 // Film-coated tablets (e.g. Panadol Advance f.c. tabs): coating is part of
 // the product; do not present splitting as allowed without the leaflet.
 splittingStatus = 'unknown_check_leaflet';
 splittingTitleAr = 'قرص مغلف — ابتلعه كاملاً ولا تقسمه إلا بنص النشرة';
 splittingTitleEn = 'Film-coated tablet — swallow whole; split only if the leaflet says so';
 splittingReasonAr =
 'الغلاف جزء من تركيبة القرص. ما تقسمش القرص المغلف ولا تطحنه إلا لو نشرة هذا المستحضر بالذات بتسمح بده صراحة، أو الصيدلي أكد لك.';
 splittingReasonEn =
 'The coating is part of the formulation. Do not split or crush a film-coated tablet unless this product\'s leaflet explicitly allows it, or a pharmacist confirms it.';
 splittingBadgeAr = 'ابتلع كاملاً حتى التأكد';
 } else if (form.includes('capsule') || /(كبسول|كبسولات|capsule)/i.test(combined)) {
 splittingStatus = 'capsule_no_open';
 splittingTitleAr = 'تُبلع الكبسولة كاملة دون فتح أو تفريغ المحتوى';
 splittingTitleEn = 'Swallow Capsule Whole — Do Not Open or Chew';
 splittingReasonAr =
 'الغلاف الجيلاتيني مصمم لحماية المريء وتوجيه الامتصاص الدوائي؛ فتح الكبسولة يغير سرعة الامتصاص وقد يسبب التهاباً بالمريء.';
 splittingReasonEn =
 'The capsule shell protects the esophagus and regulates absorption rate; do not open or chew.';
 splittingBadgeAr = 'تُبلع كاملة دون فتح';
 }

 // 2. Determine Optimal Meal Timing
 let mealTiming: PillSplittingAndMealProtocol['mealTiming'] = 'flexible';
 let mealTitleAr = 'قبل أو بعد الأكل (مع كوب ماء كامل)';
 let mealTitleEn = 'With or Without Food (With a full glass of water)';
 let mealReasonAr =
 'لا يتأثر امتصاص هذا الدواء بشكل جوهري بالطعام؛ يُفضل تثبيت الموعد يومياً وتناوله مع الماء.';
 let mealReasonEn =
 'Absorption is not significantly affected by food; maintain a consistent daily schedule.';
 let mealBadgeAr = 'توقيت مرن مع الماء';

 if (/(التروكسين|ليـفوثيروكسين|ثيروكسين|eltroxin|levothyroxine|euthyrox)/i.test(combined)) {
 mealTiming = 'morning_fasting';
 mealTitleAr = 'على معدة فارغة تماماً صباحاً (قبل الإفطار بـ 60 دقيقة)';
 mealTitleEn = 'Strictly on Empty Stomach in Morning (60 mins before breakfast)';
 mealReasonAr =
 'الطعام والقهوة والكالسيوم والحديد تمنع امتصاص هرمون الغدة الدرقية؛ يؤخذ صباحاً بالماء فقط قبل الأكل بساعة.';
 mealReasonEn =
 'Food, coffee, calcium, and iron markedly reduce thyroid hormone absorption.';
 mealBadgeAr = 'صباحاً قبل الإفطار بساعة';
 } else if (
 /(أوميبرازول|بانتوبرازول|إيزوميبرازول|لانزوبرازول|راببيرازول|نكسيوم|كونترولوك|زوران|أنتودين|دومبيريدون|موتيليوم|موتيلات|أزيثرومايسين|زيثروماكس|كابوتين|كابتوبريل|أليندرونات|فوساماكس|تتراسيكلين|ريفامبيسين)/i.test(
 combined
 )
 ) {
 mealTiming = 'empty_stomach';
 mealTitleAr = 'على معدة فارغة (قبل الأكل بـ 30 إلى 60 دقيقة)';
 mealTitleEn = 'On Empty Stomach (30–60 minutes before meal)';
 mealReasonAr =
 'تناول الدواء قبل الوجبة بنصف ساعة إلى ساعة يضمن أعلى كفاءة امتصاص وتثبيط مثالي لمضخات الحمض أو عمل الدواء.';
 mealReasonEn =
 'Taking 30–60 minutes before meals ensures optimal bioavailability and therapeutic action.';
 mealBadgeAr = 'قبل الأكل بـ 30-60 دقيقة';
 } else if (
 /(إيبوبروفين|بروفين|ديكلوفيناك|كتافلام|فولتارين|ميلوكسيكام|موبك|سيليبريكس|نابروكسين|كيتوبروفين|باي الكوفان|أسبيرين|كورتيزون|بريدنيزولون|سولوبريد|ديكساميثازون|أوجمنتين|كيورام|هاي بيوتك|فلاجيل|ميترونيدازول|ميتفورمين|جلوكوفاج|سيدوفاج|حديد|فيروجلوبين|زنك|فيتامين)/i.test(
 combined
 )
 ) {
 mealTiming = 'after_food';
 mealTitleAr = 'وسط الأكل أو بعد الوجبة مباشرة (لحماية جدار المعدة)';
 mealTitleEn = 'With or Immediately After Meals (Protects Gastric Mucosa)';
 mealReasonAr =
 'تناول الجرعة بعد الطعام مباشرة يمنع التهاب وحموضة المعدة ويقلل الغثيان واضطراب الجهاز الهضمي.';
 mealReasonEn =
 'Taking immediately after food prevents gastric irritation, heartburn, and nausea.';
 mealBadgeAr = 'بعد الأكل مباشرة';
 }

 return {
 splittingStatus,
 splittingTitleAr,
 splittingTitleEn,
 splittingReasonAr,
 splittingReasonEn,
 splittingBadgeAr,
 mealTiming,
 mealTitleAr,
 mealTitleEn,
 mealReasonAr,
 mealReasonEn,
 mealBadgeAr,
 };
}

/**
 * Evaluates whether a medication carries a high clinical risk if stopped abruptly
 * (Rebound hypertension/tachycardia, adrenal crisis, withdrawal, acid rebound, or AMR).
 */
export function evaluateSuddenStopReboundRisk(
 drugNames: string[],
 categoryKey?: string
): SuddenStopReboundAlert | null {
 const combined = drugNames.filter(Boolean).join('').toLowerCase();
 const cat = (categoryKey || '').toLowerCase();

 // 1. Beta-blockers & Antihypertensives (Concor, Bisoprolol, Propranolol, Atenolol, Nebivolol, Carvedilol, Clonidine, Amlodipine)
 if (
 /(كونكور|بيسوبرولول|إنديرال|بروبرانولول|أتينولول|تينورمين|نيبيفولول|نيبيلت|كارفيديلول|ديلاتريد|كلونيدين|تريتاس|راميبريل|إكسفورج|كانديسارتان|فالسارتان|لوسارتان|أملوديبين|نورفاسك)/i.test(
 combined
 )
 ) {
 return {
 riskLevel: 'critical_rebound',
 categoryTitleAr: 'تحذير التوقف المفاجئ: خطر الارتداد الوعائي وارتفاع الضغط الحاد',
 categoryTitleEn: 'Abrupt Discontinuation Hazard: Rebound Hypertension & Tachycardia',
 reboundDangerAr:
 'إيقاف أدوية القلب وضغط الدم (خاصة حاصرات بيتا مثل البيسوبرولول والبروبرانولول) بشكل مفاجئ يسبب تسارعاً عنيفاً بضربات القلب، وارتفاعاً ارتدادياً خطيراً في ضغط الدم قد يؤدي لذبحات صدرية.',
 reboundDangerEn:
 'Stopping beta-blockers or antihypertensives abruptly can trigger severe rebound hypertension, reflex tachycardia, or angina.',
 safeDiscontinuationAr:
 'لا توقف الدواء أبداً عند الشعور بالتحسن أو انتهاء العبوة؛ أي تعديل أو سحب يجب أن يتم تدريجياً على مدار أسبوعين تحت إشراف الطبيب المعالج.',
 safeDiscontinuationEn:
 'Never stop when blood pressure normalizes; any discontinuation must be tapered gradually over 1–2 weeks by your cardiologist.',
 badgeAr: 'يُحظر الإيقاف المفاجئ',
 };
 }

 // 2. Corticosteroids (Prednisolone, Solupred, Dexamethasone, Betamethasone, Hydrocortisone)
 if (
 /(بريدنيزولون|سولوبريد|بريدسول|هوستاكورتين|ديكساميثازون|بيتاميثازون|كورتيزون|ميثيل بريدنيزولون|ميدرول|solupred|prednisolone|dexamethasone)/i.test(
 combined
 )
 ) {
 return {
 riskLevel: 'critical_rebound',
 categoryTitleAr: 'تحذير الغدة الكظرية: يُحظر قطع الكورتيزون فجأة دون سحب تدريجي',
 categoryTitleEn: 'Adrenal Suppression Risk: Mandatory Gradual Steroid Tapering',
 reboundDangerAr:
 'استخدام الكورتيزون لأكثر من 5 إلى 7 أيام يثبط إفراز الكورتيزول الطبيعي بالجسم؛ التوقف المفاجئ يسبب هبوطاً حاداً بالضغط والسكر، وإعياءً شديداً وانتكاسة مضاعفة للالتهاب.',
 reboundDangerEn:
 'Abrupt cessation after >5–7 days risks acute adrenal insufficiency, hypotension, and severe inflammatory rebound.',
 safeDiscontinuationAr:
 'التزم بجدول السحب التدريجي (Tapering Schedule) بتقليل الجرعة على مراحل وفق تعليمات الطبيب حتى تستعيد الغدة الكظرية نشاطها الطبيعي.',
 safeDiscontinuationEn:
 'Follow a structured tapering schedule reducing the dose step-by-step under medical supervision.',
 badgeAr: 'يلزم سحب تدريجي',
 };
 }

 // 3. Neuropathic / CNS / Antidepressants / Antiepileptics (Pregabalin, Gabapentin, SSRIs, Carbamazepine, Valproate)
 if (
 /(بريجابالين|ليريكا|ليرولين|جابابنتين|نيورونتين|كونفنتين|سيرترالين|لوسترال|باروكسيتين|سيروكسات|فلوكستين|بروزاك|إسيتالوبرام|سيبرالكس|فينلافاكسين|إيفكسور|ديباكين|فالبروات|تيجريتول|كاربامازيبين|لاموتريجين|تريتيكو)/i.test(
 combined
 )
 ) {
 return {
 riskLevel: 'critical_rebound',
 categoryTitleAr: 'تحذير الجهاز العصبي: أعراض انسحابية حادة عند التوقف غير المتدرج',
 categoryTitleEn: 'CNS Withdrawal Hazard: Do Not Discontinue Abruptly',
 reboundDangerAr:
 'قطع أدوية الأعصاب أو منظمات النواقل العصبية فجأة يسبب متلازمة انسحاب حادة تشمل: دواراً شديداً، أرقاً، صدمات كهربائية بالرأس، توتراً حاداً، أو عودة نوبات التشنج والألم العصبي.',
 reboundDangerEn:
 'Sudden cessation triggers withdrawal syndrome including dizziness, insomnia, paresthesias, anxiety, or rebound seizures.',
 safeDiscontinuationAr:
 'يُمنع تقليل الجرعة أو التوقف من تلقاء نفسك؛ يتم تخفيض الجرعة تدريجياً على مدى أسابيع بإشراف طبيب المخ والأعصاب.',
 safeDiscontinuationEn:
 'Taper slowly over several weeks exclusively under your neurologist or psychiatrist guidance.',
 badgeAr: 'يُمنع القطع المفاجئ',
 };
 }

 // 4. Proton Pump Inhibitors (Omeprazole, Pantoprazole, Esomeprazole, Lansoprazole)
 if (
 /(أوميبرازول|بانتوبرازول|إيزوميبرازول|لانزوبرازول|راببيرازول|نكسيوم|كونترولوك|زوران|أنتودين|جاسترازول|داونوبرازول)/i.test(
 combined
 )
 ) {
 return {
 riskLevel: 'critical_rebound',
 categoryTitleAr: 'تنبيه ارتداد الحمض المعدي (Rebound Acid Hypersecretion)',
 categoryTitleEn: 'Rebound Acid Hypersecretion Warning',
 reboundDangerAr:
 'إيقاف مثبطات مضخة البروتون فجأة بعد استخدامها لأسابيع يدفع المعدة لإفراز حمض مضاعف تعويضي، مما يسبب حرقاناً وارتجاعاً أشد من السابق.',
 reboundDangerEn:
 'Stopping PPIs abruptly after prolonged use causes compensatory hypersecretion of stomach acid and severe heartburn.',
 safeDiscontinuationAr:
 'عند انتهاء فترة العلاج، يُفضل تقليل الجرعة تدريجياً (مثلاً يوم بعد يوم لمدة أسبوع) حسب توجيه الطبيب.',
 safeDiscontinuationEn:
 'Step down dose frequency gradually (e.g. every other day) when completing long courses.',
 badgeAr: 'تدرج عند الإيقاف',
 };
 }

 // 5. Systemic Antibiotics & Antimicrobials
 if (
 cat.includes('antibiotic') ||
 cat.includes('anti_infective') ||
 /(أموكسيسيلين|أوجمنتين|كيورام|هاي بيوتك|يونيكتام|أزيثرومايسين|زيثروماكس|كلاريثرومايسين|كلاسيد|سيبروفلوكساسين|سيبروباي|تافانيك|ليفوفلوكساسين|سيفوتاكسيم|سيفترياكسون|سيفكسيم|سوبراكس|زينات|فلاجيل|ميترونيدازول|سبترين|كليندامايسين|دوكسيسيكلين)/i.test(
 combined
 )
 ) {
 return {
 riskLevel: 'course_completion',
 categoryTitleAr: 'إلزامية إتمام الكورس العلاجي: خطر انتكاسة العدوى والبكتيريا المقاومة',
 categoryTitleEn: 'Mandatory Course Completion: Prevent Relapse & Resistance',
 reboundDangerAr:
 'توقفك عن المضاد الحيوي فور اختفاء الحرارة أو الشعور بالتحسن يترك البكتيريا الأقوى حية داخل الجسم، مما يؤدي لعودة العدوى بشكل أشرس واكتساب البكتيريا مناعة ضد الدواء.',
 reboundDangerEn:
 'Stopping antibiotics early when symptoms improve leaves surviving bacteria to mutate and cause a resistant relapse.',
 safeDiscontinuationAr:
 'يجب إكمال عدد الأيام الموصوفة بالروشتة بالكامل حتى آخر جرعة، حتى لو اختفت الأعراض تماماً من اليوم الثاني.',
 safeDiscontinuationEn:
 'Complete the full prescribed duration even if you feel completely recovered.',
 badgeAr: 'أكمل الكورس للنهاية',
 };
 }

 return null;
}
