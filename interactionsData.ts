import { Bi, Source } from './types';
import { ACTIVE_INGREDIENTS } from './egyptianDrugDatabase';

export type Severity = 'severe'| 'moderate'| 'safe';

export interface InteractingItem {
 id: string;
 aliases?: string[];
 keywordsAr?: string[];
 keywordsEn?: string[];
 name: Bi;
 category: 'food'| 'supplement'| 'drug';
 icon: string;
}

export interface InteractionRule {
 antibioticId: string;
 targetId: string;
 severity: Severity;
 title: Bi;
 mechanism: Bi;
 management: Bi;
 nursingTip: Bi;
 source?: Source;
}

export interface AntibioticPairInteractionRule {
 id: string;
 appliesTo: (abxA: string, abxB: string) => boolean;
 severity: 'severe'| 'moderate';
 title: Bi;
 mechanism: Bi;
 management: Bi;
 nursingTip: Bi;
 source: Source;
}

/**
 * Documented active-ingredient ↔ active-ingredient interaction rule.
 * `ingredientsA` / `ingredientsB` hold canonical active-ingredient ids from
 * `egyptianDrugDatabase.ts`, canonical target ids (e.g. `warfarin`, `aspirin`),
 * or class tokens expanded by `expandIngredientTokens` (e.g. `nsaids`, `arb`).
 * Every rule MUST carry a clinical `effect` and a documented `source`;
 * a pair with no rule is unknown/incomplete — never "safe" (see
 * `medicationSafetyEngine.ts` completeness handling).
 */
export interface ActiveIngredientInteractionRule {
 id: string;
 ingredientsA: string[];
 ingredientsB: string[];
 severity: 'severe'| 'moderate';
 /** Headline clinical effect of the combination. */
 effect: Bi;
 mechanism: Bi;
 management: Bi;
 nursingTip: Bi;
 source: Source;
}

export const INTERACTION_SOURCES: Record<string, Source> = {
 medlineplus_fda: {
 title: 'NIH MedlinePlus & FDA Clinical Pharmacology Drug Interactions',
 url: 'https://medlineplus.gov/druginformation.html',
 publisher: 'National Library of Medicine (NIH) / US FDA',
 updated: '2026-01-15',
 accessed: '2026-10-14',
 },
 eda_stewardship: {
 title: 'هيئة الدواء المصرية (EDA) — الدليل القومي لترشيد المضادات الحيوية والتداخلات الدوائية',
 url: 'https://edaegypt.gov.eg',
 publisher: 'Egyptian Drug Authority (EDA)',
 updated: '2026-05-01',
 accessed: '2026-10-14',
 },
 who_aware: {
 title: 'WHO AWaRe (Access, Watch, Reserve) Antibiotic Book — Clinical Interactions & Safety',
 url: 'https://www.who.int/publications/i/item/9789240062382',
 publisher: 'World Health Organization (WHO)',
 updated: '2025-12-01',
 accessed: '2026-10-14',
 },
 // FDA-approved prescribing information via DailyMed (NLM), checked 2026-12-16.
 fda_warfarin_label: {
 title: 'FDA Prescribing Information: Warfarin Sodium Tablets — Bleeding Risk & Drug Interactions (DailyMed)',
 url: 'https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=388bfa49-f4f7-412a-80ff-d09442489e2b',
 publisher: 'US FDA / National Library of Medicine (DailyMed)',
 updated: '2022-04-01',
 accessed: '2026-12-16',
 },
 fda_apixaban_label: {
 title: 'FDA Prescribing Information: ELIQUIS (apixaban) — Bleeding (§5.2) & Anticoagulant/Antiplatelet Interactions (§7.3) (DailyMed)',
 url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=dbf07ee1-d09a-4d12-9812-58a76e96ef10',
 publisher: 'US FDA / National Library of Medicine (DailyMed)',
 updated: '2024-11-01',
 accessed: '2026-12-16',
 },
 fda_clopidogrel_label: {
 title: 'FDA Prescribing Information: Clopidogrel Tablets — CYP2C19 Inhibitors: Avoid Omeprazole/Esomeprazole (§5.1, §7.2) (DailyMed)',
 url: 'https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=c03a895c-2d74-4d7f-891f-b752ce409b68',
 publisher: 'US FDA / National Library of Medicine (DailyMed)',
 updated: '2025-10-01',
 accessed: '2026-12-16',
 },
 fda_escitalopram_label: {
 title: 'FDA Prescribing Information: Escitalopram Tablets — Serotonin Syndrome/MAOIs incl. Linezolid, Abnormal Bleeding (DailyMed)',
 url: 'https://dailymed.nlm.nih.gov/dailymed/fda/fdaDrugXsl.cfm?setid=25d450c1-932f-4f5e-b5f7-d3824d3c4efd&type=display',
 publisher: 'US FDA / National Library of Medicine (DailyMed)',
 accessed: '2026-12-16',
 },
 fda_levothyroxine_label: {
 title: 'FDA Prescribing Information: Levothyroxine Sodium Tablets — Iron/Calcium/Antacids Decrease Absorption, Separate by 4 Hours (DailyMed)',
 url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=fca88c97-5cd4-4834-ba87-deb5bd637788',
 publisher: 'US FDA / National Library of Medicine (DailyMed)',
 accessed: '2026-12-16',
 },
 fda_nsaid_label: {
 title: 'FDA Prescribing Information: Diclofenac Sodium (NSAID) — ACE Inhibitor/ARB/Beta-Blocker, Renal & Hyperkalemia Interactions (DailyMed)',
 url: 'https://dailymed.nlm.nih.gov/dailymed/fda/fdaDrugXsl.cfm?setid=d9698809-4887-4514-aa28-0066355ef908&type=display',
 publisher: 'US FDA / National Library of Medicine (DailyMed)',
 accessed: '2026-12-16',
 },
 who_tb_hiv: {
 title: 'WHO Tuberculosis & HIV Treatment Guidelines — Drug Interactions',
 url: 'https://www.who.int/health-topics/tuberculosis',
 publisher: 'World Health Organization (WHO)',
 accessed: '2026-12-16',
 },
 liverpool_hiv: {
 title: 'University of Liverpool HIV Drug Interactions Checker',
 url: 'https://www.hiv-druginteractions.org/',
 publisher: 'University of Liverpool',
 accessed: '2026-12-16',
 },
};

export const TARGETS: InteractingItem[] = [
 // Foods
 {
 id: 'dairy',
 aliases: ['calcium_dairy'],
 keywordsAr: ['حليب', 'لبن', 'جبن', 'ألبان', 'البان', 'كالسيوم غذائي'],
 keywordsEn: ['milk', 'dairy', 'cheese', 'dietary calcium'],
 name: { ar: 'الحليب ومشتقات الألبان (الكالسيوم الغذائي)', en: 'Milk & Dairy Products (Dietary Calcium)'},
 category: 'food',
 icon: '',
 },
 {
 id: 'alcohol',
 aliases: ['ethanol'],
 keywordsAr: ['كحول', 'مشروبات كحولية', 'إيثانول'],
 keywordsEn: ['alcohol', 'ethanol', 'alcoholic beverages'],
 name: { ar: 'المشروبات الكحولية أو الأدوية المحتوية على كحول', en: 'Alcoholic Beverages / Alcohol-Containing Elixirs'},
 category: 'food',
 icon: '',
 },
 {
 id: 'meals',
 aliases: ['food'],
 keywordsAr: ['طعام', 'وجبات', 'الأكل', 'معدة فارغة'],
 keywordsEn: ['food', 'meals', 'empty stomach'],
 name: { ar: 'الطعام العام والوجبات', en: 'General Food & Meals'},
 category: 'food',
 icon: '',
 },

 // Supplements
 {
 id: 'iron',
 aliases: ['iron_zinc'],
 keywordsAr: ['حديد', 'زنك', 'فيروترون', 'فيروجلوبين', 'زنكترون', 'أنيميا', 'انيميا'],
 keywordsEn: ['iron', 'zinc', 'ferrotron', 'feroglobin', 'zinctron', 'ferrous'],
 name: { ar: 'مكملات الحديد والزنك وعلاج فقر الدم', en: 'Iron & Zinc Supplements'},
 category: 'supplement',
 icon: 'pill',
 },
 {
 id: 'calcium_antacids',
 aliases: ['antacids'],
 keywordsAr: ['مضادات الحموضة', 'حموضة', 'كالسيوم', 'ماغنيسيوم', 'مغنيسيوم', 'مالوكس', 'جافيسكون', 'أنتودين', 'أوستيوكير', 'كالسيترون'],
 keywordsEn: ['antacid', 'antacids', 'maalox', 'gaviscon', 'calcium', 'magnesium', 'aluminum', 'osteocare', 'calcitron'],
 name: { ar: 'مكملات الكالسيوم ومضادات الحموضة (الألومنيوم/المغنيسيوم)', en: 'Calcium Supplements & Aluminum/Magnesium Antacids'},
 category: 'supplement',
 icon: 'flaskConical',
 },
 {
 id: 'probiotics',
 aliases: ['yogurt_probiotics'],
 keywordsAr: ['بروبيوتيك', 'خمائر نافعة', 'لاكتيول', 'لينكس', 'زبادي'],
 keywordsEn: ['probiotic', 'probiotics', 'lacteol', 'linex', 'yogurt', 'lactobacillus'],
 name: { ar: 'مكملات البروبيوتيك والزبادي (البكتيريا النافعة)', en: 'Probiotics & Yogurt (Beneficial Flora)'},
 category: 'supplement',
 icon: 'pill',
 },

 // Drugs
 {
 id: 'birth_control',
 aliases: ['contraceptives'],
 keywordsAr: ['منع الحمل', 'ياسمين', 'جينيرا', 'ميكروجينون', 'أقراص منع الحمل'],
 keywordsEn: ['contraceptive', 'contraceptives', 'birth control', 'yasmin', 'gynera', 'microgynon', 'oral contraceptive'],
 name: { ar: 'حبوب منع الحمل الهرمونية', en: 'Oral Contraceptive Pills'},
 category: 'drug',
 icon: 'heartPulse',
 },
 {
 id: 'warfarin',
 aliases: ['anticoagulants'],
 keywordsAr: ['وارفارين', 'ماريفان', 'سيولة', 'مميعات الدم', 'كومادين'],
 keywordsEn: ['warfarin', 'marevan', 'coumadin', 'blood thinner', 'anticoagulant'],
 name: { ar: 'أدوية السيولة ومميعات الدم (الوارفارين/ماريفان)', en: 'Blood Thinners (Warfarin / Marevan)'},
 category: 'drug',
 icon: 'activity',
 },
 {
 id: 'nsaids',
 aliases: ['painkillers_nsaid'],
 keywordsAr: ['مسكنات', 'بروفين', 'إيبوبروفين', 'ايبوبروفين', 'كتافلام', 'فولتارين', 'ديكلوفيناك', 'كيتوفان', 'كيتوبروفين', 'نابروكسين'],
 keywordsEn: ['nsaid', 'nsaids', 'ibuprofen', 'brufen', 'cataflam', 'voltaren', 'diclofenac', 'ketofan', 'ketoprofen', 'naproxen'],
 name: { ar: 'المسكنات ومضادات الالتهاب (بروفين، كتافلام، فولتارين)', en: 'NSAIDs (Ibuprofen, Diclofenac, Ketoprofen)'},
 category: 'drug',
 icon: 'activity',
 },
 {
 id: 'statins',
 aliases: ['cholesterol_statins'],
 keywordsAr: ['كوليسترول', 'ستاتين', 'أتور', 'اتور', 'ليبيتور', 'زوكور', 'سيمفاستاتين', 'أتورفاستاتين', 'روزوفاستاتين', 'كريستور'],
 keywordsEn: ['statin', 'statins', 'simvastatin', 'atorvastatin', 'ator', 'lipitor', 'zocor', 'rosuvastatin', 'crestor'],
 name: { ar: 'أدوية الكوليسترول والدهون (سيمفاستاتين، أتورفاستاتين)', en: 'Statins (Simvastatin, Atorvastatin)'},
 category: 'drug',
 icon: 'heart',
 },
 {
 id: 'allopurinol',
 aliases: ['gout_allopurinol'],
 keywordsAr: ['ألوبيورينول', 'الوبيورينول', 'زيلوريك', 'نويوريك', 'نقرس'],
 keywordsEn: ['allopurinol', 'zyloric', 'no-uric', 'gout'],
 name: { ar: 'أدوية النقرس وحمض اليوريك (ألوبيورينول / زيلوريك)', en: 'Gout Medicine (Allopurinol / Zyloric)'},
 category: 'drug',
 icon: '',
 },
 {
 id: 'paracetamol',
 aliases: ['acetaminophen'],
 keywordsAr: ['باراسيتامول', 'بنادول', 'بانادول', 'سيتال', 'أبيمول', 'ابيمول', 'أدول', 'ادول'],
 keywordsEn: ['paracetamol', 'acetaminophen', 'panadol', 'cetal', 'abimol', 'adol', 'tylenol'],
 name: { ar: 'باراسيتامول (خافض حرارة ومسكن آمن)', en: 'Paracetamol / Acetaminophen'},
 category: 'drug',
 icon: 'thermometer',
 },
 {
 id: 'aspirin',
 aliases: ['acetylsalicylic_acid', 'asa'],
 keywordsAr: ['أسبرين', 'اسبرين', 'أسبيرين', 'ريفو', 'جوسبرين', 'أسيتيل ساليسيليك'],
 keywordsEn: ['aspirin', 'acetylsalicylic', 'jusprin', 'rivo'],
 name: { ar: 'أسبرين (مضاد لتجمع الصفائح / مسكن)', en: 'Aspirin (Antiplatelet / Analgesic)'},
 category: 'drug',
 icon: 'activity',
 },
 {
 id: 'omeprazole',
 aliases: ['ppi_omeprazole'],
 keywordsAr: ['أوميبرازول', 'اوميبرازول', 'أوميز', 'هيبوسيك'],
 keywordsEn: ['omeprazole', 'omez', 'hypo-sec'],
 name: { ar: 'أوميبرازول (مثبط مضخة البروتون للحموضة)', en: 'Omeprazole (Proton Pump Inhibitor)'},
 category: 'drug',
 icon: 'flaskConical',
 },
];

/** Resolves any target ID, PrescriptionRadar co-med ID, or free-text drug/supplement name to a canonical target ID */
export function resolveTargetId(idOrText: string): string | null {
 const clean = (idOrText || '').toLowerCase().trim();
 if (!clean) return null;

 for (const t of TARGETS) {
 if (t.id === clean || t.aliases?.includes(clean)) {
 return t.id;
 }
 }

 for (const t of TARGETS) {
 if (
 t.keywordsEn?.some((k) => clean.includes(k.toLowerCase())) ||
 t.keywordsAr?.some((k) => clean.includes(k))
 ) {
 return t.id;
 }
 }

 return null;
}

export const RULES: InteractionRule[] = [
 // Ciprofloxacin / Fluoroquinolones
 {
 antibioticId: 'ciprofloxacin',
 targetId: 'dairy',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: ارتباط الكالسيوم ومنع الامتصاص', en: 'Moderate: Calcium Chelation Inhibiting Absorption'},
 mechanism: {
 ar: 'يرتبط الكالسيوم الموجود في الحليب والزبادي مع السيبروفلوكساسين في المعدة مكوناً مركباً غير قابل للذوبان، مما يقلل امتصاص المضاد في الدم بنسبة تصل إلى 60% ويفشل العلاج.',
 en: 'Calcium ions bind to ciprofloxacin, forming an insoluble chelate that decreases drug bioavailability by up to 60%.',
 },
 management: {
 ar: 'يجب الفصل التام: تناول السيبروفلوكساسين بساعتين قبل شرب الحليب أو تناول منتجات الألبان، أو بعد تناولها بـ 4 ساعات على الأقل.',
 en: 'Strictly separate: take ciprofloxacin 2 hours before or 4 hours after consuming dairy products.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: نبّه المريض بتناول القرص مع كوب ماء كبير وليس مع كوب حليب أو عصير مدعم بالكالسيوم، واسأله عن وجبات الإفطار.',
 en: 'Nursing Stewardship: Instruct the patient to take the tablet with a full glass of water, never with milk or calcium-fortified juice.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 antibioticId: 'ciprofloxacin',
 targetId: 'iron',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: ارتباط الحديد وإلغاء فاعلية المضاد', en: 'Moderate: Iron Chelation Inhibiting Absorption'},
 mechanism: {
 ar: 'أيونات الحديد الثنائية والزنك ترتبط بجزيئات الفلوروكينولون في الجهاز الهضمي وتمنع امتصاصها بصورة شبه تامة.',
 en: 'Iron and zinc salts chelate with ciprofloxacin in the gut, severely decreasing its clinical efficacy.',
 },
 management: {
 ar: 'افصل بين كبسولات الحديد/الزنك والسيبروفلوكساسين بساعتين على الأقل قبل المضاد أو 4 ساعات بعده.',
 en: 'Separate iron/zinc administration by at least 2 hours before or 4 hours after ciprofloxacin.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: راجع قائمة أدوية المريض بحثاً عن مكملات علاج الأنيميا ونظم جدول إعطائها في مواعيد متباعدة.',
 en: 'Nursing Assessment: Screen the patient for anemia supplements and reschedule medication timing.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 antibioticId: 'ciprofloxacin',
 targetId: 'nsaids',
 severity: 'severe',
 title: { ar: 'تعارض خطير: زيادة خطر التشنجات العصبية والإجهاد الكلوي', en: 'Severe: Elevated Seizure, Neurotoxicity & Renal Risk'},
 mechanism: {
 ar: 'الجمع بين الفلوروكينولونات ومضادات الالتهاب غير الستيرويدية (NSAIDs مثل كتافلام/بروفين) يزيد من تثبيط مستقبلات GABA في الدماغ والإجهاد الكلوي.',
 en: 'Concurrent use increases GABA antagonism in the CNS, significantly lowering the seizure threshold and increasing renal strain.',
 },
 management: {
 ar: 'تجنب تناول المسكنات القوية (كالإيبوبروفين والديكلوفيناك) بالتزامن مع الفلوروكينولونات دون استشارة الطبيب، واستخدم الباراسيتامول كمسكن آمن عند الحاجة.',
 en: 'Avoid concurrent NSAIDs without physician approval; paracetamol is the safer analgesic alternative.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: اسأل المريض إذا كان لديه تاريخ مرضي للتشنجات العصبية ووجهه لاستخدام الباراسيتامول لتسكين الألم.',
 en: 'Nursing Tip: Check patient history for epilepsy and advocate for paracetamol for pain control.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Metronidazole (Flagyl)
 {
 antibioticId: 'metronidazole',
 targetId: 'alcohol',
 severity: 'severe',
 title: { ar: 'تعارض خطير جداً: تفاعل ديسولفيرام الحاد والتسمم الكحولي', en: 'Severe: Severe Disulfiram-like Reaction'},
 mechanism: {
 ar: 'يثبط الميترونيدازول إنزيم ألديهيد ديهيدروجيناز الكبدي، مما يؤدي لتراكم مادة الأسيتالديهيد السامة في الدم مسبباً قيئاً مستمراً، تسارع ضربات القلب، وهبوط ضغط حاد.',
 en: 'Inhibits acetaldehyde dehydrogenase, causing toxic accumulation of acetaldehyde with flushing, vomiting, tachycardia and hypotension.',
 },
 management: {
 ar: 'ممنوع منعاً باتاً تناول أي مشروبات كحولية أو أدوية تحتوي على كحول أثناء العلاج بالميترونيدازول ولمدة 48 ساعة كاملة بعد انتهاء آخر جرعة.',
 en: 'Strictly avoid any alcohol consumption during therapy and for at least 48 hours after discontinuation.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: حذر المريض بوضوح شديد، وتأكد من خلو غسول الفم أو أدوية السعال التي يتناولها من نسب الكحول.',
 en: 'Nursing Alert: Emphasize complete alcohol abstinence, including alcohol-containing mouthwashes and cough syrups.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 antibioticId: 'metronidazole',
 targetId: 'warfarin',
 severity: 'severe',
 title: { ar: 'تعارض خطير: زيادة مفعول الوارفارين وخطر النزيف', en: 'Severe: Potentiation of Warfarin & Hemorrhage Risk'},
 mechanism: {
 ar: 'يثبط الميترونيدازول استقلاب الوارفارين في الكبد (CYP2C9)، مما يؤدي إلى تراكمه وارتفاع حاد في نسبة السيولة (INR) وحدوث نزيف.',
 en: 'Inhibits CYP2C9 metabolism of S-warfarin, dramatically increasing INR and bleeding risk.',
 },
 management: {
 ar: 'يجب مراجعة الطبيب المعالج فوراً لمراقبة تحليل السيولة (INR) بدقة وتعديل الجرعة تحت إشراف طبي.',
 en: 'Requires immediate physician review for frequent INR monitoring and anticoagulant dose adjustment.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: راقب علامات النزيف لدى المريض (نزيف اللثة، كدمات غير مبررة، أو تحول لون البراز للأسود).',
 en: 'Nursing Assessment: Monitor for signs of bleeding (ecchymosis, hematuria, melena).',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Doxycycline
 {
 antibioticId: 'doxycycline',
 targetId: 'dairy',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: ارتباط الكالسيوم وضعف الامتصاص', en: 'Moderate: Calcium Binding & Reduced Bioavailability'},
 mechanism: {
 ar: 'يرتبط التتراسيكلين مع أيونات الكالسيوم في منتجات الألبان مكوناً مركباً مخلبياً يمنع امتصاص الدواء عبر جدار الأمعاء.',
 en: 'Doxycycline chelates with calcium ions in dairy, impairing intestinal absorption.',
 },
 management: {
 ar: 'تناول الدوكسيسيكلين مع كوب ماء كبير بساعتين قبل أو بعد تناول الحليب أو مشتقات الألبان.',
 en: 'Administer doxycycline at least 2 hours before or after dairy ingestion.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: ذكر مريض حب الشباب بعدم تناول الكبسولة مع كوب حليب الإفطار لضمان فاعلية العلاج.',
 en: 'Nursing Tip: Instruct acne patients never to swallow capsules with morning milk.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 antibioticId: 'doxycycline',
 targetId: 'iron',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: ارتباط الحديد وإلغاء امتصاص الدواء', en: 'Moderate: Iron Chelation Inhibiting Efficacy'},
 mechanism: {
 ar: 'مكملات الحديد والزنك ترتبط بشدة مع الدوكسيسيكلين وتقلل تركيزه في مجرى الدم بدرجة كبيرة.',
 en: 'Iron and zinc salts significantly reduce doxycycline absorption through heavy chelation.',
 },
 management: {
 ar: 'افصل بين كبسولة الدوكسيسيكلين وأقراص الحديد بفارق زمني لا يقل عن 2 إلى 3 ساعات.',
 en: 'Space iron supplements and doxycycline by at least 2-3 hours.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: تحقق من أدوية الفيتامينات والحديد التي يتناولها المريض وافصل مواعيدها في كارت المواعيد.',
 en: 'Nursing Stewardship: Review multivitamin/iron intake and reschedule doses.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Amoxicillin / Clavulanate (Augmentin)
 {
 antibioticId: 'amoxicillin-clavulanic-acid',
 targetId: 'birth_control',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: تنبيه بخصوص حبوب منع الحمل (خاصة عند القيء أو الإسهال)', en: 'Moderate: Contraceptive Efficacy Caution (Especially with GI Upset)'},
 mechanism: {
 ar: 'المضادات واسعة المجال قد تؤثر على الفلورا المعوية أو تسبب إسهالاً وقيئاً يقلل امتصاص أقراص منع الحمل الهرمونية.',
 en: 'Broad-spectrum antibiotics may alter gut flora or induce vomiting/diarrhea that impairs oral contraceptive absorption.',
 },
 management: {
 ar: 'يُنصح باستخدام وسيلة حماية إضافية أثناء كورس المضاد الحيوي خاصة في حال حدوث قيء أو إسهال شديد.',
 en: 'Consider additional barrier protection during the course, especially if vomiting or severe diarrhea occurs.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: قدم التثقيف الصحي اللازم للسيدات بشأن الاستمرار على قرص منع الحمل في موعده الثابت.',
 en: 'Nursing Patient Education: Counsel patients on maintaining fixed contraceptive timing and backup precautions if GI upset occurs.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 antibioticId: 'amoxicillin-clavulanic-acid',
 targetId: 'meals',
 severity: 'safe',
 title: { ar: 'آمن وموصى به: تناوله مع بداية الطعام لتقليل اضطراب المعدة', en: 'Safe: Take with Food to Minimize GI Upset'},
 mechanism: {
 ar: 'تناول الأوجمنتين مع بداية وجبة خفيفة يحسن امتصاص حمض الكلافولانيك ويقلل كثيراً من الغثيان والإسهال وآلام المعدة.',
 en: 'Administering at the start of a meal optimizes clavulanate absorption and minimizes GI intolerance.',
 },
 management: {
 ar: 'تناول الجرعة دائماً مع أول لقمة من الوجبة مع كوب ماء كامل.',
 en: 'Take with the first bites of a meal or light snack with water.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: درب المريض أو الأم على إعطاء الجرعة للطفل مع بداية الطعام لمنع القيء والمغص.',
 en: 'Nursing Tip: Instruct parents to give pediatric doses with food to avoid gastric irritation.',
 },
 source: INTERACTION_SOURCES.eda_stewardship,
 },
 {
 antibioticId: 'amoxicillin-clavulanic-acid',
 targetId: 'allopurinol',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: زيادة في خطر الطفح الجلدي الدوائي', en: 'Moderate: Increased Incidence of Drug Rash'},
 mechanism: {
 ar: 'الجمع بين الأموكسيسيلين وألوبيورينول يزيد من احتمالية ظهور طفح جلدي أحمر غير تحسسي أو تحسسي.',
 en: 'Concomitant administration significantly increases the frequency of erythematous skin rashes.',
 },
 management: {
 ar: 'يراقب المريض ظهور أي احمرار أو حكة بالجلد، واستشر الطبيب فوراً لتقييم الحالة إذا ظهر طفح جلدي.',
 en: 'Monitor skin closely; consult physician if rash develops.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: فحص جلد المريض والتأكد من عدم الخلط بين الطفح الدوائي والحساسية المفرطة للبنسلين.',
 en: 'Nursing Assessment: Differentiate between ampicillin-like rash and true penicillin anaphylaxis.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Clarithromycin (Klacid)
 {
 antibioticId: 'clarithromycin',
 targetId: 'statins',
 severity: 'severe',
 title: { ar: 'تعارض خطير جداً (CYP3A4): خطر انحلال العضلات والفشل الكلوي', en: 'Severe CYP3A4 Interaction: High Risk of Rhabdomyolysis'},
 mechanism: {
 ar: 'الكلاريثرومايسين مثبط قوي لإنزيم CYP3A4 الكبدي، مما يؤدي لتراكم أدوية الكوليسترول (سيمفاستاتين وأتورفاستاتين) لدرجات سمية تسبب انحلال العضلات.',
 en: 'Potent CYP3A4 inhibition elevates statin plasma levels, precipitating severe myopathy and rhabdomyolysis.',
 },
 management: {
 ar: 'يجب مراجعة الطبيب المعالج أو الصيدلي قبل تناولهما معاً؛ قد يوجه الطبيب بإيقاف الستاتين مؤقتاً أثناء كورس الكلاريثرومايسين أو تعديل الخطة العلاجية.',
 en: 'Consult your prescribing physician or pharmacist immediately before combining; temporary statin suspension or alternative therapy is typically required.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي حرج: راجع أدوية المريض للتأكد من عدم تناول السيمفاستاتين/الأتورفاستاتين دون مراجعة طبية، ونبهه للإبلاغ الفوري عن أي ألم عضلي.',
 en: 'Critical Nursing Check: Screen patients for statins; advise immediate reporting of unexplained muscle pain or dark urine.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Universal Probiotics Rule
 {
 antibioticId: 'amoxicillin-clavulanic-acid',
 targetId: 'probiotics',
 severity: 'safe',
 title: { ar: 'آمن ومفيد جداً: تعويض البكتيريا النافعة بشرط الفصل ساعتين', en: 'Safe & Recommended: Restoring Gut Flora (Space by 2 Hours)'},
 mechanism: {
 ar: 'تناول البروبيوتيك أو الزبادي يساعد على استعادة توازن ميكروبيوم الأمعاء والوقاية من الإسهال المرتبط بالمضادات، بشرط عدم تناولهما في نفس اللحظة.',
 en: 'Probiotics replenish beneficial intestinal microbiota disrupted by broad-spectrum antibiotic therapy when spaced apart.',
 },
 management: {
 ar: 'يوصى بتناولهما بفارق زمني ساعتين على الأقل عن موعد جرعة المضاد، حتى لا يقتل المضاد الحيوي بكتيريا البروبيوتيك الحية.',
 en: 'Administer probiotics spaced at least 2 hours away from the antibiotic dose.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: انصح المريض بتناول الزبادي الطبيعي الغني بالخمائر النافعة يومياً بعد جرعة المضاد بساعتين.',
 en: 'Nursing Recommendation: Encourage daily yogurt or probiotic intake spaced 2 hours from doses.',
 },
 source: INTERACTION_SOURCES.who_aware,
 },
 {
 antibioticId: 'doxycycline',
 targetId: 'probiotics',
 severity: 'safe',
 title: { ar: 'آمن ومفيد: حماية الجهاز الهضمي بالفصل ساعتين', en: 'Safe: Gastrointestinal Protection (Space 2 Hours)'},
 mechanism: {
 ar: 'يساعد البروبيوتيك في حماية الأمعاء؛ يفصل بساعتين لضمان بقاء البكتيريا النافعة حية وعدم تعارض الكالسيوم في الزبادي مع الدوكسيسيكلين.',
 en: 'Supports digestive health during treatment; space 2 hours away to protect flora and avoid dairy calcium chelation.',
 },
 management: {
 ar: 'افصل بين جرعة المضاد والزبادي أو البروبيوتيك بساعتين على الأقل.',
 en: 'Space probiotic ingestion at least 2 hours apart from the antibiotic.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: تنظيم مواعيد الوجبات والمكملات بدقة.',
 en: 'Nursing Tip: Organize schedule for optimal spacing.',
 },
 source: INTERACTION_SOURCES.who_aware,
 },

 // Nitrofurantoin
 {
 antibioticId: 'nitrofurantoin',
 targetId: 'calcium_antacids',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: مضادات الحموضة تقلل امتصاص الدواء', en: 'Moderate: Antacids Inhibit Absorption'},
 mechanism: {
 ar: 'مضادات الحموضة المحتوية على ثلاثي سيليكات المغنيسيوم ترتبط بالنيتروفورانتوين وتقلل وصوله للمسالك البولية.',
 en: 'Magnesium-containing antacids bind nitrofurantoin, impairing urinary concentration.',
 },
 management: {
 ar: 'تجنب تناول مضادات الحموضة المحتوية على المغنيسيوم أثناء كورس علاج المسالك، أو افصل بـ 2 إلى 3 ساعات.',
 en: 'Avoid magnesium trisilicate antacids or space by at least 2–3 hours.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: شرب كميات وافرة من الماء وتجنب الفوار القلوي دون استشارة.',
 en: 'Nursing Tip: Encourage generous fluid intake and avoid urinary alkalinizers unless prescribed.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 antibioticId: 'nitrofurantoin',
 targetId: 'meals',
 severity: 'safe',
 title: { ar: 'آمن وموصى به بقوة: تناوله مع الطعام يزيد الامتصاص ويمنع الغثيان', en: 'Safe & Recommended: Take with Food'},
 mechanism: {
 ar: 'تناول النيتروفورانتوين مع وجبة طعام يزيد من التوافر الحيوي للدواء بنسبة 40% ويقلل اضطراب المعدة.',
 en: 'Food significantly enhances drug absorption and substantially mitigates nausea.',
 },
 management: {
 ar: 'تناول الكبسولة دائماً في منتصف أو نهاية الوجبة مع كوب ماء كبير.',
 en: 'Always take capsules with food or milk.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: التأكيد على تناول الدواء مع وجبتي الإفطار والعشاء لمنع فقدان الشهية.',
 en: 'Nursing Tip: Align administration with breakfast and dinner to prevent anorexia.',
 },
 source: INTERACTION_SOURCES.eda_stewardship,
 },

 // Co-trimoxazole (Septazole)
 {
 antibioticId: 'co-trimoxazole',
 targetId: 'warfarin',
 severity: 'severe',
 title: { ar: 'تعارض خطير: زيادة حادة في سيولة الدم وخطر النزيف', en: 'Severe: Marked Increase in Bleeding Risk'},
 mechanism: {
 ar: 'يثبط السلفاميثوكسازول استقلاب الوارفارين ويزيحه من بروتينات البلازما، مما يرفع INR لدرجات خطيرة مهددة للحياة.',
 en: 'Inhibits warfarin clearance and displaces it from albumin, risking severe hemorrhage.',
 },
 management: {
 ar: 'يجب مراجعة الطبيب المعالج فوراً لمراقبة تحليل INR وتعديل الجرعة أو اختيار بديل آمن.',
 en: 'Consult prescribing physician immediately for INR monitoring and dose adjustment.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي حرج: تنبيه المريض لمراقبة أي كدمات أو رعاف أو نزيف أثناء غسيل الأسنان.',
 en: 'Critical Nursing Check: Instruct patient to immediately report epistaxis, gingival bleeding, or hematomas.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Ceftriaxone
 {
 antibioticId: 'ceftriaxone',
 targetId: 'calcium_antacids',
 severity: 'severe',
 title: { ar: 'تعارض خطير: ترسبات بلورية غير قابلة للذوبان مع محاليل الكالسيوم الوريدية', en: 'Severe: Calcium-Ceftriaxone IV Particulate Precipitation'},
 mechanism: {
 ar: 'مزج أو إعطاء السيفترياكسون بالتزامن مع محاليل الكالسيوم الوريدية (كالرينجر لاكتات) يؤدي لتكون ترسبات صلبة خطيرة في الرئتين والكلى خاصة لدى حديثي الولادة.',
 en: 'Co-administration with IV calcium forms fatal precipitates in the pulmonary and renal vasculature, especially in neonates.',
 },
 management: {
 ar: 'ممنوع منعاً باتاً خلط أو إعطاء محاليل الكالسيوم الوريدية مع السيفترياكسون عبر نفس الخط الوريدي أو لحديثي الولادة.',
 en: 'Strictly contraindicated with calcium-containing IV solutions in neonates and shared IV lines.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي حرج للمستشفيات: غسل الخط الوريدي جيداً بمحلول ملحي طبيعي (Normal Saline) قبل وبعد تسريب أي مضاد حيوي.',
 en: 'Hospital Nursing Standard: Thoroughly flush lines with normal saline before and after IV antibiotic infusions.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Moxifloxacin
 {
 antibioticId: 'moxifloxacin',
 targetId: 'calcium_antacids',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: مضادات الحموضة تعطل امتصاص الموكسيفلوكساسين', en: 'Moderate: Antacid Chelation Impairing Moxifloxacin'},
 mechanism: {
 ar: 'أيونات الكالسيوم والمغنيسيوم والألومنيوم في مضادات الحموضة ترتبط بالموكسيفلوكساسين وتمنع امتصاصه في الجهاز الهضمي بنسبة تزيد عن 60%.',
 en: 'Polyvalent cations (Mg, Al, Ca) chelate moxifloxacin, reducing bioavailability significantly.',
 },
 management: {
 ar: 'تناول موكسيفلوكساسين قبل أدوية الحموضة بساعتين على الأقل أو بعدها بـ 4 ساعات.',
 en: 'Take moxifloxacin 2 hours before or 4 hours after antacids.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: اسأل المريض إذا كان يتناول فوار أو أقراص لعلاج حرقان المعدة ونبهه لمواعيد الفصل.',
 en: 'Nursing Guidance: Screen for OTC antacid use and educate patient on separated administration times.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Vancomycin
 {
 antibioticId: 'vancomycin',
 targetId: 'nsaids',
 severity: 'severe',
 title: { ar: 'تعارض حرج: سمية كلوية مضاعفة مع المسكنات القوية', en: 'Severe: Synergistic Nephrotoxicity with NSAIDs'},
 mechanism: {
 ar: 'مضادات الالتهاب غير الستيرويدية كالكتافلام والبروفين تقلل تدفق الدم الكلوي وتضاعف خطر القصور الكلوي الحاد الناتج عن الفانكومايسين.',
 en: 'NSAIDs constrict renal afferent arterioles and synergistically exacerbate vancomycin nephrotoxicity.',
 },
 management: {
 ar: 'تجنب استخدام المسكنات غير الستيرويدية بالتزامن مع الفانكومايسين دون استشارة الطبيب واستبدالها بالباراسيتامول الآمن عند الحاجة.',
 en: 'Avoid concurrent NSAIDs without medical supervision; utilize paracetamol for analgesia during vancomycin therapy.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي سريري: مراقبة كمية البول اليومية ومستوى الكرياتينين في الدم بانتظام.',
 en: 'Clinical Nursing Metric: Monitor daily urine output and serum creatinine rigorously.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },

 // Flucloxacillin
 {
 antibioticId: 'flucloxacillin',
 targetId: 'meals',
 severity: 'moderate',
 title: { ar: 'تفاعل متوسط: الطعام يقلل امتصاص الفلوكلوكساسيللين إلى النصف', en: 'Moderate: Food Significantly Reduces Absorption'},
 mechanism: {
 ar: 'وجود الطعام في المعدة يعيق امتصاص فلوكلوكساسيللين (فلوكسامو/فلوسيل) بنسبة تفوق 50% مما يؤدي لفشل القضاء على العدوى.',
 en: 'Food delays gastric emptying and reduces flucloxacillin absorption by over 50%.',
 },
 management: {
 ar: 'تناول الكبسولات أو الأقراص على معدة فارغة تماماً (قبل الأكل بساعة أو بعد الأكل بساعتين).',
 en: 'Take strictly on an empty stomach (1 hour before or 2 hours after meals).',
 },
 nursingTip: {
 ar: 'إرشاد للمريض: لا تتناول الدواء وسط الأكل، بل تناوله مع كوب ماء على معدة فارغة.',
 en: 'Patient Instruction: Always take with a glass of water on an empty stomach, never during meals.',
 },
 source: INTERACTION_SOURCES.eda_stewardship,
 },
];

/**
 * Systemic antibacterial/antiprotozoal ingredient ids only. Generic
 * antibiotic class rules below must NOT fire for non-antibiotic catalog
 * ingredients (e.g. paracetamol or bisoprolol + warfarin is not an
 * "antibiotic + warfarin" interaction).
 */
const ANTIMICROBIAL_IDS = new Set(
 ACTIVE_INGREDIENTS.filter(
 (a) => a.category === 'antibacterial'|| a.category === 'antiprotozoal_antiparasitic'
 ).map((a) => a.id)
);

const QUINOLONE_IDS = new Set(['ciprofloxacin', 'levofloxacin', 'moxifloxacin']);
const TETRACYCLINE_IDS = new Set(['doxycycline']);
const MACROLIDE_IDS = new Set(['azithromycin', 'clarithromycin', 'erythromycin']);
const NITROIMIDAZOLE_IDS = new Set(['metronidazole']);
const AMINOGLYCOSIDE_IDS = new Set(['gentamicin', 'amikacin']);
const PENICILLIN_IDS = new Set([
 'amoxicillin',
 'amoxicillin-clavulanic-acid',
 'ampicillin-sulbactam',
 'flucloxacillin',
 'penicillin-v-potassium',
]);

/** Class/component tokens for catalog ingredients, used by pair-rule matching. */
const INGREDIENT_CLASS_TOKENS: Record<string, string[]> = {
 ibuprofen: ['nsaids'],
 'ibuprofen-pseudoephedrine': ['nsaids', 'pseudoephedrine'],
 'diclofenac-potassium': ['nsaids', 'diclofenac'],
 'diclofenac-sodium': ['nsaids', 'diclofenac'],
 aceclofenac: ['nsaids'],
 celecoxib: ['nsaids'],
 rosuvastatin: ['statins'], atorvastatin: ['statins'], simvastatin: ['statins'], fluoxetine: ['ssri'], paroxetine: ['ssri'], valsartan: ['arb'], enalapril: ['ace'],
 escitalopram: ['ssri'],
 'amlodipine-valsartan': ['amlodipine', 'valsartan', 'arb'],
 'sacubitril-valsartan': ['sacubitril', 'valsartan', 'arb'],
};

/**
 * Expands an ingredient/target/free-text id to the token set pair rules match
 * against. Exact catalog ingredient ids are trusted as-is (never re-resolved
 * by substring, so `esomeprazole` is not misread as `omeprazole`/antacid).
 */
export function expandIngredientTokens(idOrText: string): Set<string> {
 const clean = (idOrText || '').toLowerCase().trim();
 const tokens = new Set<string>();
 if (!clean) return tokens;
 tokens.add(clean);
 for (const t of INGREDIENT_CLASS_TOKENS[clean] || []) tokens.add(t);
 if (!ACTIVE_INGREDIENTS.some((a) => a.id === clean)) {
 const targetId = resolveTargetId(clean);
 if (targetId) tokens.add(targetId);
 }
 return tokens;
}

const BLEEDING_MANAGEMENT: Bi = {
 ar: 'لا تضف ولا توقف أياً منهما من نفسك؛ الجمع بينهما يكون فقط بقرار الطبيب المعالج (مثلاً بعد دعامة أو صمام) مع متابعة علامات النزيف. راجع الطبيب أو الصيدلي قبل الاستخدام، واطلب رعاية عاجلة عند نزيف لا يتوقف أو قيء دموي أو براز أسود.',
 en: 'Do not add or stop either drug on your own; combined use is only by prescriber decision (e.g. after a stent or valve) with bleeding monitoring. Review with your physician or pharmacist before use, and seek urgent care for uncontrolled bleeding, vomiting blood, or black stools.',
};
const BLEEDING_NURSING: Bi = {
 ar: 'إرشاد تمريضي: راقب الكدمات ونزيف اللثة والبول/البراز الدموي، واسأل المريض عن أي مسكنات أو مكملات إضافية تزيد السيولة.',
 en: 'Nursing Alert: Monitor for bruising, gum bleeding, and blood in urine/stool; screen for extra analgesics or supplements that add bleeding risk.',
};

/**
 * Documented active-ingredient pair rules beyond the antibiotic-centric
 * rules above. Each rule names the active ingredients/classes, the clinical
 * effect, and its source. Absence of a rule means the pair is unverified
 * (incomplete check), never proven safe.
 */
export const ACTIVE_INGREDIENT_INTERACTION_RULES: ActiveIngredientInteractionRule[] = [
 // --- Antithrombotic / bleeding combinations ---
 {
 id: 'pair-warfarin-aspirin',
 ingredientsA: ['warfarin'],
 ingredientsB: ['aspirin'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: الوارفارين + الأسبرين يضاعف خطر النزيف الكبير', en: 'Severe: Warfarin + Aspirin Markedly Increases Major Bleeding Risk'},
 mechanism: { ar: 'الوارفارين يمنع عوامل التجلط المعتمدة على فيتامين K، والأسبرين يثبط تجمع الصفائح ويهيج بطانة المعدة، فيجتمع أثران مضادان للإرقاء ويرتفع خطر نزيف الجهاز الهضمي وغيره.', en: 'Warfarin blocks vitamin K-dependent clotting factors while aspirin inhibits platelet aggregation and injures gastric mucosa; the combined anti-hemostatic effect raises GI and other major bleeding risk.'},
 management: BLEEDING_MANAGEMENT,
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_warfarin_label,
 },
 {
 id: 'pair-warfarin-nsaid',
 ingredientsA: ['warfarin'],
 ingredientsB: ['nsaids'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: الوارفارين + مسكنات NSAIDs يزيد خطر النزيف وقرحة المعدة', en: 'Severe: Warfarin + NSAIDs Increases Bleeding and GI Ulceration Risk'},
 mechanism: { ar: 'مسكنات NSAIDs (إيبوبروفين، ديكلوفيناك، كيتوبروفين...) تثبط الصفائح وتضعف حماية بطانة المعدة وقد تغير INR، فتضاعف خطر النزيف مع الوارفارين.', en: 'NSAIDs inhibit platelets, weaken gastric mucosal protection, and may shift INR, synergistically increasing bleeding with warfarin.'},
 management: { ar: 'تجنب مسكنات NSAIDs مع الوارفارين ما لم يوجه الطبيب بغير ذلك؛ الباراسيتامول بالجرعة المقررة هو البديل المعتاد للألم/الحرارة. لا توقف الوارفارين من نفسك.', en: 'Avoid NSAIDs with warfarin unless the prescriber directs otherwise; paracetamol at the prescribed dose is the usual pain/fever alternative. Do not stop warfarin on your own.'},
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_warfarin_label,
 },
 {
 id: 'pair-warfarin-clopidogrel',
 ingredientsA: ['warfarin'],
 ingredientsB: ['clopidogrel'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: الوارفارين + كلوبيدوجريل يضاعف خطر النزيف', en: 'Severe: Warfarin + Clopidogrel Markedly Increases Bleeding Risk'},
 mechanism: { ar: 'مضاد تجلط (وارفارين) مع مضاد صفائح P2Y12 (كلوبيدوجريل) يضعفان الإرقاء من مسارين مختلفين فيرتفع خطر النزيف الكبير.', en: 'An anticoagulant plus a P2Y12 antiplatelet impair hemostasis by two pathways, raising major bleeding risk.'},
 management: BLEEDING_MANAGEMENT,
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_warfarin_label,
 },
 {
 id: 'pair-warfarin-apixaban',
 ingredientsA: ['warfarin'],
 ingredientsB: ['apixaban'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: مضادا تجلط معاً (وارفارين + أبيكسابان) — خطر نزيف مضاعف', en: 'Severe: Two Anticoagulants Together (Warfarin + Apixaban) — Additive Bleeding'},
 mechanism: { ar: 'الجمع بين مضادي تجلط فمويين لا يضيف حماية معتادة ويضاعف خطر النزيف؛ لا يكون إلا لفترة انتقال قصيرة مخططة طبياً عند التبديل بينهما.', en: 'Combining two oral anticoagulants adds no usual protection and multiplies bleeding risk; it is only for a short, medically planned switch-over period.'},
 management: { ar: 'راجع الطبيب أو الصيدلي فوراً للتأكد أن الجمع مقصود كفترة انتقال عند التبديل، ولا توقف أياً منهما من نفسك حتى لا يحدث تجلط.', en: 'Check with your physician or pharmacist promptly that this is an intended switch-over; do not stop either drug on your own because of clotting risk.'},
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_apixaban_label,
 },
 {
 id: 'pair-warfarin-paracetamol',
 ingredientsA: ['warfarin'],
 ingredientsB: ['paracetamol'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: الباراسيتامول المنتظم بجرعات عالية قد يرفع سيولة الدم (INR) مع الوارفارين', en: 'Caution: Regular High-Dose Paracetamol May Raise INR with Warfarin'},
 mechanism: { ar: 'الاستخدام المنتظم المطول للباراسيتامول بجرعات يومية عالية ارتبط بارتفاع INR لدى مرضى الوارفارين، بخلاف الجرعة العرضية المعتادة.', en: 'Sustained regular paracetamol at high daily doses has been associated with INR elevation in warfarin patients, unlike an occasional usual dose.'},
 management: { ar: 'استخدم أقل جرعة فعالة لأقصر مدة دون تجاوز الحد اليومي، وأبلغ الطبيب لمتابعة INR إذا احتجت الباراسيتامول بانتظام عدة أيام.', en: 'Use the lowest effective dose for the shortest time without exceeding the daily limit, and inform your physician for INR monitoring if you need paracetamol regularly for several days.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل عن مستحضرات البرد المركبة المحتوية على باراسيتامول حتى لا تتكرر الجرعة دون انتباه.', en: 'Nursing Note: Screen combination cold products for hidden paracetamol to avoid unintended dose stacking.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-warfarin-ssri',
 ingredientsA: ['warfarin'],
 ingredientsB: ['escitalopram'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: إسيتالوبرام (SSRI) + الوارفارين يزيد خطر النزيف', en: 'Caution: Escitalopram (SSRI) + Warfarin Increases Bleeding Risk'},
 mechanism: { ar: 'مثبطات استرداد السيروتونين تقلل سيروتونين الصفائح فتضعف تجمعها، فيزيد خطر النزيف عند جمعها بمضاد تجلط.', en: 'SSRIs deplete platelet serotonin and impair aggregation, increasing bleeding risk when combined with an anticoagulant.'},
 management: BLEEDING_MANAGEMENT,
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_escitalopram_label,
 },
 {
 id: 'pair-apixaban-aspirin',
 ingredientsA: ['apixaban'],
 ingredientsB: ['aspirin'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: أبيكسابان + أسبرين يزيد خطر النزيف الكبير', en: 'Severe: Apixaban + Aspirin Increases Major Bleeding Risk'},
 mechanism: { ar: 'الأبيكسابان يثبط العامل Xa والأسبرين يثبط الصفائح؛ ووفق نشرة FDA ارتفع النزيف الكبير عند إضافة الأسبرين للأبيكسابان في دراسة ARISTOTLE.', en: 'Apixaban inhibits factor Xa and aspirin inhibits platelets; per the FDA label, adding aspirin to apixaban raised major bleeding in the ARISTOTLE trial.'},
 management: BLEEDING_MANAGEMENT,
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_apixaban_label,
 },
 {
 id: 'pair-apixaban-nsaid',
 ingredientsA: ['apixaban'],
 ingredientsB: ['nsaids'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: أبيكسابان + مسكنات NSAIDs يزيد خطر النزيف', en: 'Severe: Apixaban + NSAIDs Increases Bleeding Risk'},
 mechanism: { ar: 'مسكنات NSAIDs تضعف الصفائح وبطانة المعدة، والاستخدام المزمن لها مع الأبيكسابان يرفع خطر النزيف وفق نشرة FDA.', en: 'NSAIDs impair platelets and gastric mucosa; chronic NSAID use with apixaban increases bleeding risk per the FDA label.'},
 management: { ar: 'تجنب مسكنات NSAIDs مع الأبيكسابان ما لم يوجه الطبيب بغير ذلك؛ اسأل الصيدلي عن بديل غير NSAID للألم.', en: 'Avoid NSAIDs with apixaban unless the prescriber directs otherwise; ask the pharmacist for a non-NSAID pain option.'},
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_apixaban_label,
 },
 {
 id: 'pair-apixaban-clopidogrel',
 ingredientsA: ['apixaban'],
 ingredientsB: ['clopidogrel'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: أبيكسابان + كلوبيدوجريل يضاعف خطر النزيف', en: 'Severe: Apixaban + Clopidogrel Markedly Increases Bleeding Risk'},
 mechanism: { ar: 'مضاد تجلط مع مضاد صفائح يضعفان الإرقاء من مسارين، فيرتفع خطر النزيف الكبير خاصة بعد الدعامات إذا لم تكن الخطة والمدة محددتين طبياً.', en: 'Anticoagulant plus antiplatelet therapy impairs hemostasis by two pathways, raising major bleeding risk unless the plan and duration are prescriber-defined.'},
 management: BLEEDING_MANAGEMENT,
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_apixaban_label,
 },
 {
 id: 'pair-apixaban-ssri',
 ingredientsA: ['apixaban'],
 ingredientsB: ['escitalopram'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: إسيتالوبرام (SSRI) + أبيكسابان يزيد خطر النزيف', en: 'Caution: Escitalopram (SSRI) + Apixaban Increases Bleeding Risk'},
 mechanism: { ar: 'نشرة FDA للأبيكسابان تدرج SSRIs ضمن الأدوية المؤثرة في الإرقاء التي تزيد خطر النزيف عند جمعها به.', en: 'The FDA apixaban label lists SSRIs among hemostasis-affecting drugs that increase bleeding risk when combined with it.'},
 management: BLEEDING_MANAGEMENT,
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_apixaban_label,
 },
 {
 id: 'pair-clopidogrel-ppi',
 ingredientsA: ['clopidogrel'],
 ingredientsB: ['esomeprazole', 'omeprazole'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: أوميبرازول/إيزوميبرازول يضعف مفعول كلوبيدوجريل المضاد للصفائح', en: 'Severe: Omeprazole/Esomeprazole Reduces Clopidogrel Antiplatelet Effect'},
 mechanism: { ar: 'الكلوبيدوجريل يحتاج إنزيم CYP2C19 ليتحول لصورته الفعالة، والأوميبرازول/الإيزوميبرازول يثبطانه فيقل تثبيط الصفائح ويرتفع خطر التجلط خاصة بعد الدعامة.', en: 'Clopidogrel needs CYP2C19 activation; omeprazole/esomeprazole inhibit it, reducing platelet inhibition and raising thrombotic risk, especially after a stent.'},
 management: { ar: 'نشرة FDA تنصح بتجنب الجمع؛ لا توقف الكلوبيدوجريل أبداً من نفسك، وراجع الطبيب/الصيدلي لاختيار بديل لحماية المعدة أقل تأثيراً (مثل بانتوبرازول عند ملاءمته طبياً).', en: 'The FDA label advises avoiding the combination; never stop clopidogrel on your own — ask your physician/pharmacist about a less-interacting gastroprotective alternative (e.g. pantoprazole when clinically suitable).'},
 nursingTip: { ar: 'إرشاد تمريضي: راجع أدوية الحموضة لدى مرضى الدعامات بدقة، فهذا تداخل شائع وسهل الفوات.', en: 'Nursing Alert: Carefully review acid-suppression therapy in stent patients; this interaction is common and easily missed.'},
 source: INTERACTION_SOURCES.fda_clopidogrel_label,
 },
 {
 id: 'pair-clopidogrel-nsaid',
 ingredientsA: ['clopidogrel'],
 ingredientsB: ['nsaids'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: كلوبيدوجريل + مسكنات NSAIDs يزيد خطر نزيف الجهاز الهضمي', en: 'Caution: Clopidogrel + NSAIDs Increases GI Bleeding Risk'},
 mechanism: { ar: 'تثبيط الصفائح بالكلوبيدوجريل مع إضعاف NSAIDs لبطانة المعدة يرفع خطر القرحة والنزيف الهضمي.', en: 'Platelet inhibition from clopidogrel plus NSAID gastric mucosal injury raises ulcer and GI bleeding risk.'},
 management: { ar: 'تجنب مسكنات NSAIDs ما لم يوجه الطبيب بغير ذلك، واسأل الصيدلي عن بديل للألم؛ لا توقف الكلوبيدوجريل من نفسك.', en: 'Avoid NSAIDs unless the prescriber directs otherwise and ask the pharmacist for a pain alternative; do not stop clopidogrel on your own.'},
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-clopidogrel-aspirin',
 ingredientsA: ['clopidogrel'],
 ingredientsB: ['aspirin'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: كلوبيدوجريل + أسبرين (علاج مزدوج للصفائح) يزيد خطر النزيف', en: 'Caution: Clopidogrel + Aspirin (Dual Antiplatelet Therapy) Increases Bleeding Risk'},
 mechanism: { ar: 'مضادا صفائح بآليتين مختلفتين؛ الجمع مقصود غالباً لفترة محددة بعد الدعامة أو الجلطة، لكنه يرفع خطر النزيف طوال مدته.', en: 'Two antiplatelets with different mechanisms; the combination is often intentional for a defined period after a stent or heart attack, but bleeding risk is higher throughout.'},
 management: { ar: 'لا توقف أياً منهما قبل انتهاء المدة التي حددها طبيب القلب حتى لو حدث كدمات بسيطة؛ راجعه عند أي نزيف أو قبل أي إجراء/خلع أسنان.', en: 'Do not stop either drug before the cardiologist-defined duration ends, even for minor bruising; check with them for any bleeding or before procedures/dental extraction.'},
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_clopidogrel_label,
 },
 {
 id: 'pair-ssri-antiplatelet-nsaid',
 ingredientsA: ['escitalopram'],
 ingredientsB: ['nsaids', 'aspirin'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: إسيتالوبرام (SSRI) + أسبرين/مسكنات NSAIDs يزيد خطر نزيف الجهاز الهضمي', en: 'Caution: Escitalopram (SSRI) + Aspirin/NSAIDs Increases GI Bleeding Risk'},
 mechanism: { ar: 'إضعاف SSRI لوظيفة الصفائح يجتمع مع تأثير الأسبرين/NSAIDs على الصفائح وبطانة المعدة فيرتفع خطر النزيف الهضمي.', en: 'SSRI platelet dysfunction combines with aspirin/NSAID platelet and gastric effects, raising GI bleeding risk.'},
 management: { ar: 'راجع الطبيب أو الصيدلي قبل الجمع المنتظم، وفكّر معه في بديل للألم أو حماية للمعدة عند الحاجة؛ اطلب رعاية عاجلة عند قيء دموي أو براز أسود.', en: 'Review regular combined use with your physician or pharmacist, including a pain alternative or gastroprotection if needed; seek urgent care for vomiting blood or black stools.'},
 nursingTip: BLEEDING_NURSING,
 source: INTERACTION_SOURCES.fda_escitalopram_label,
 },
 {
 id: 'pair-dexamethasone-nsaid',
 ingredientsA: ['dexamethasone'],
 ingredientsB: ['nsaids', 'aspirin'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: ديكساميثازون (كورتيزون) + أسبرين/مسكنات NSAIDs يزيد خطر قرحة ونزيف المعدة', en: 'Caution: Dexamethasone (Corticosteroid) + Aspirin/NSAIDs Increases GI Ulcer/Bleeding Risk'},
 mechanism: { ar: 'الكورتيزونات تضعف التئام بطانة المعدة وNSAIDs تضعف حمايتها، فيجتمع خطران على الجهاز الهضمي.', en: 'Corticosteroids impair gastric mucosal healing while NSAIDs weaken its protection, combining GI risks.'},
 management: { ar: 'تجنب الجمع ما لم يوجه الطبيب بغير ذلك مع حماية للمعدة عند الحاجة، ولا توقف الكورتيزون فجأة من نفسك.', en: 'Avoid the combination unless the prescriber directs otherwise with gastroprotection if needed, and do not stop the corticosteroid abruptly on your own.'},
 nursingTip: { ar: 'إرشاد تمريضي: راقب ألم المعدة والبراز الأسود خاصة لدى كبار السن ومرضى القرحة السابقين.', en: 'Nursing Note: Monitor for stomach pain and black stools, especially in older patients and those with prior ulcers.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 // --- Serotonin syndrome / QT / CNS ---
 {
 id: 'pair-linezolid-ssri',
 ingredientsA: ['linezolid'],
 ingredientsB: ['escitalopram'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير ممنوع: لينيزوليد + إسيتالوبرام قد يسبب متلازمة السيروتونين', en: 'Severe/Contraindicated: Linezolid + Escitalopram May Cause Serotonin Syndrome'},
 mechanism: { ar: 'اللينيزوليد مثبط عكوس لإنزيم MAO، وجمعه بـ SSRI يرفع السيروتونين بشدة؛ نشرة FDA للإسيتالوبرام تمنع بدءه أثناء العلاج باللينيزوليد.', en: 'Linezolid is a reversible MAO inhibitor; combining it with an SSRI can sharply raise serotonin. The FDA escitalopram label contraindicates starting escitalopram during linezolid treatment.'},
 management: { ar: 'راجع الطبيب المعالج أو الصيدلي فوراً قبل الجمع؛ لا توقف مضاد الاكتئاب أو المضاد الحيوي من نفسك دون خطة طبية، واطلب رعاية عاجلة عند هياج/رعشة/تيبس عضلي/حرارة عالية/تعرق شديد.', en: 'Review with the prescriber or pharmacist urgently before combining; do not stop either drug without a medical plan, and seek urgent care for agitation, tremor, muscle rigidity, high fever, or heavy sweating.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل كل مريض لينيزوليد عن مضادات الاكتئاب، وراقب علامات متلازمة السيروتونين.', en: 'Nursing Alert: Screen every linezolid patient for antidepressants and monitor for serotonin syndrome signs.'},
 source: INTERACTION_SOURCES.fda_escitalopram_label,
 },
 {
 id: 'pair-linezolid-tca',
 ingredientsA: ['linezolid'],
 ingredientsB: ['clomipramine'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: لينيزوليد + كلوميبرامين قد يسبب متلازمة السيروتونين وارتفاع الضغط', en: 'Severe: Linezolid + Clomipramine May Cause Serotonin Syndrome and Hypertension'},
 mechanism: { ar: 'تثبيط MAO باللينيزوليد مع مضاد اكتئاب ثلاثي سيروتونيني (كلوميبرامين) يرفع السيروتونين والنورأدرينالين بشكل خطير.', en: 'MAO inhibition by linezolid plus a serotonergic tricyclic (clomipramine) dangerously raises serotonin and noradrenaline.'},
 management: { ar: 'راجع الطبيب المعالج أو الصيدلي فوراً قبل الجمع ولا توقف أياً منهما دون خطة طبية؛ اطلب رعاية عاجلة عند هياج/تيبس/حرارة عالية أو صداع شديد.', en: 'Review urgently with the prescriber or pharmacist before combining and do not stop either drug without a medical plan; seek urgent care for agitation, rigidity, high fever, or severe headache.'},
 nursingTip: { ar: 'إرشاد تمريضي: راجع قائمة أدوية الاكتئاب والقلق قبل أول جرعة لينيزوليد.', en: 'Nursing Alert: Review antidepressant/anxiolytic medication lists before the first linezolid dose.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-ssri-tca',
 ingredientsA: ['escitalopram'],
 ingredientsB: ['clomipramine'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: إسيتالوبرام + كلوميبرامين يزيد خطر متلازمة السيروتونين واضطراب نظم القلب', en: 'Severe: Escitalopram + Clomipramine Increases Serotonin Syndrome and Arrhythmia Risk'},
 mechanism: { ar: 'دواءان سيروتونينيان معاً يرفعان خطر متلازمة السيروتونين، وكلاهما قد يطيل فترة QT فيزيد خطر اضطراب النظم.', en: 'Two serotonergic agents raise serotonin syndrome risk, and both can prolong QT, adding arrhythmia risk.'},
 management: { ar: 'الجمع يكون فقط بإشراف طبيب نفسي متخصص؛ لا تبدأ أو توقف أياً منهما من نفسك، واطلب رعاية عاجلة عند هياج/رعشة/تيبس/حرارة أو خفقان/إغماء.', en: 'Combined use only under specialist psychiatric supervision; do not start or stop either drug on your own, and seek urgent care for agitation, tremor, rigidity, fever, palpitations, or fainting.'},
 nursingTip: { ar: 'إرشاد تمريضي: راقب النبض وضغط الدم وعلامات السيروتونين عند أي تغيير جرعة.', en: 'Nursing Note: Monitor pulse, blood pressure, and serotonin signs at any dose change.'},
 source: INTERACTION_SOURCES.fda_escitalopram_label,
 },
 {
 id: 'pair-qt-antibiotic-antidepressant',
 ingredientsA: ['ciprofloxacin', 'levofloxacin', 'moxifloxacin', 'azithromycin', 'clarithromycin', 'erythromycin'],
 ingredientsB: ['escitalopram', 'clomipramine'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: مضاد حيوي مطيل لـ QT + إسيتالوبرام/كلوميبرامين يزيد خطر اضطراب نظم القلب', en: 'Severe: QT-Prolonging Antibiotic + Escitalopram/Clomipramine Increases Arrhythmia Risk'},
 mechanism: { ar: 'الفلوروكينولونات والماكروليدات تطيل فترة QT، وجمعها بمضاد اكتئاب مطيل لـ QT يجمع التأثير على كهربية القلب خاصة مع نقص البوتاسيوم/المغنيسيوم أو مرض قلبي.', en: 'Fluoroquinolones and macrolides prolong QT; combining them with a QT-prolonging antidepressant adds cardiac repolarization risk, especially with low potassium/magnesium or heart disease.'},
 management: { ar: 'راجع الطبيب أو الصيدلي قبل الجمع لتقييم بديل مضاد حيوي وتخطيط القلب والأملاح عند الحاجة؛ اطلب رعاية عاجلة عند خفقان أو إغماء.', en: 'Review with your physician or pharmacist before combining for an alternative antibiotic and ECG/electrolyte assessment if needed; seek urgent care for palpitations or fainting.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل عن تاريخ إطالة QT أو إغماء، وراجع مدرات البول المسببة لنقص البوتاسيوم.', en: 'Nursing Alert: Ask about QT prolongation or syncope history and review potassium-wasting diuretics.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-pregabalin-alcohol',
 ingredientsA: ['pregabalin'],
 ingredientsB: ['alcohol'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: بريجابالين + الكحول يضاعف النعاس وضعف التركيز والتنفس', en: 'Caution: Pregabalin + Alcohol Adds Sedation and Impairs Concentration/Breathing'},
 mechanism: { ar: 'كلاهما مثبط للجهاز العصبي المركزي، فيجتمع النعاس والدوخة وبطء ردود الفعل وخطر تثبيط التنفس خاصة بجرعات عالية.', en: 'Both depress the central nervous system, combining sleepiness, dizziness, slowed reactions, and respiratory depression risk at higher doses.'},
 management: { ar: 'تجنب الكحول أثناء العلاج بالبريجابالين، ولا تقُد إذا شعرت بالنعاس، ولا توقف البريجابالين فجأة من نفسك.', en: 'Avoid alcohol during pregabalin treatment, do not drive if sleepy, and do not stop pregabalin abruptly on your own.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل عن المنومات والمسكنات الأفيونية المرافقة التي تزيد التثبيط العصبي.', en: 'Nursing Note: Screen for co-prescribed sedatives/opioids that add CNS depression.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 // --- Blood pressure / renal / metabolic ---
 {
 id: 'pair-pseudoephedrine-antihypertensive',
 ingredientsA: ['ibuprofen-pseudoephedrine', 'pseudoephedrine'],
 ingredientsB: ['bisoprolol', 'amlodipine-valsartan', 'sacubitril-valsartan'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: سودوإفيدرين (في أدوية البرد) قد يرفع ضغط الدم ويعارض أدوية الضغط', en: 'Caution: Pseudoephedrine (in Cold Medicines) May Raise Blood Pressure and Oppose Antihypertensives'},
 mechanism: { ar: 'السودوإفيدرين منبه أدرينالي يقبض الأوعية ويرفع الضغط والنبض، فيضعف ضبط الضغط لدى مرضى ارتفاع الضغط والقلب.', en: 'Pseudoephedrine is an adrenergic stimulant that constricts vessels and raises blood pressure/pulse, undermining blood-pressure control.'},
 management: { ar: 'اسأل الصيدلي قبل استخدام أدوية برد محتوية على سودوإفيدرين إذا كنت مريض ضغط/قلب، وراقب ضغطك أثناء الاستخدام القصير.', en: 'Ask the pharmacist before using pseudoephedrine cold medicines if you have hypertension/heart disease, and monitor your blood pressure during short-term use.'},
 nursingTip: { ar: 'إرشاد تمريضي: اقرأ مكونات أدوية البرد المركبة؛ كثير منها يخفي سودوإفيدرين ومسكناً معاً.', en: 'Nursing Note: Read combination cold-product ingredients; many hide both pseudoephedrine and an analgesic.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-nsaid-antihypertensive',
 ingredientsA: ['nsaids'],
 ingredientsB: ['amlodipine-valsartan', 'sacubitril-valsartan', 'bisoprolol'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: مسكنات NSAIDs قد تضعف مفعول أدوية الضغط وتجهد الكلى وترفع البوتاسيوم', en: 'Caution: NSAIDs May Blunt Antihypertensives, Strain Kidneys, and Raise Potassium'},
 mechanism: { ar: 'وفق نشرة FDA للـ NSAIDs: قد تقلل مفعول حاصرات ARB وحاصرات بيتا، ومع ARB لدى كبار السن أو ناقصي السوائل أو مرضى الكلى قد تتدهور وظائف الكلى ويرتفع البوتاسيوم.', en: 'Per the FDA NSAID label: NSAIDs may diminish ARB and beta-blocker effect, and with an ARB in elderly, volume-depleted, or renal-impaired patients may worsen renal function and raise potassium.'},
 management: { ar: 'استخدم أقل جرعة لأقصر مدة بعد مراجعة الطبيب/الصيدلي، وراقب ضغط الدم، واطلب تحليل وظائف كلى وبوتاسيوم عند الاستخدام المنتظم أو وجود مرض كلوي.', en: 'Use the lowest dose for the shortest time after physician/pharmacist review, monitor blood pressure, and request kidney function/potassium tests with regular use or kidney disease.'},
 nursingTip: { ar: 'إرشاد تمريضي: انتبه للجفاف وقلة البول وتورم القدمين أثناء الجمع، خاصة لدى كبار السن.', en: 'Nursing Note: Watch for dehydration, reduced urine, and ankle swelling during combined use, especially in older patients.'},
 source: INTERACTION_SOURCES.fda_nsaid_label,
 },
 {
 id: 'pair-cotrimoxazole-arb',
 ingredientsA: ['co-trimoxazole'],
 ingredientsB: ['amlodipine-valsartan', 'sacubitril-valsartan'],
 severity: 'severe',
 effect: { ar: 'تداخل خطير: كوتريموكسازول + حاصر ARB يرفع خطر ارتفاع بوتاسيوم الدم', en: 'Severe: Co-trimoxazole + ARB Raises Hyperkalemia Risk'},
 mechanism: { ar: 'التريميثوبريم يقلل إخراج البوتاسيوم من الكلى وحاصرات ARB تقلله أيضاً، فيرتفع بوتاسيوم الدم وقد يضطرب نظم القلب خاصة لدى كبار السن ومرضى الكلى.', en: 'Trimethoprim reduces renal potassium excretion and ARBs do the same, raising serum potassium and arrhythmia risk, especially in older or renal-impaired patients.'},
 management: { ar: 'راجع الطبيب أو الصيدلي قبل الجمع لبحث بديل مضاد حيوي أو متابعة بوتاسيوم ووظائف كلى قريبة؛ لا توقف دواء الضغط من نفسك.', en: 'Review with your physician or pharmacist before combining for an alternative antibiotic or close potassium/kidney monitoring; do not stop the blood-pressure drug on your own.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل عن مكملات البوتاسيوم وبدائل الملح (كلوريد البوتاسيوم) المرافقة.', en: 'Nursing Alert: Screen for potassium supplements and potassium-based salt substitutes.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-bisoprolol-salbutamol',
 ingredientsA: ['bisoprolol'],
 ingredientsB: ['salbutamol'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: بيسوبرولول (حاصر بيتا) قد يضعف استجابة موسع الشعب سالبوتامول', en: 'Caution: Bisoprolol (Beta-Blocker) May Blunt Salbutamol Bronchodilator Response'},
 mechanism: { ar: 'حاصرات بيتا تعارض مستقبلات بيتا-2 التي يعمل عليها السالبوتامول؛ البيسوبرولول انتقائي لبيتا-1 نسبياً لكن الحذر واجب خاصة في الربو.', en: 'Beta-blockers oppose the beta-2 receptors salbutamol acts on; bisoprolol is relatively beta-1 selective, but caution is needed, especially in asthma.'},
 management: { ar: 'لا توقف أياً منهما من نفسك؛ أبلغ طبيب القلب/الصدر إذا زاد استخدام بخاخ السالبوتامول أو ضاق النفس بعد بدء حاصر البيتا.', en: 'Do not stop either drug on your own; tell your cardiologist/chest physician if salbutamol use increases or breathing worsens after starting the beta-blocker.'},
 nursingTip: { ar: 'إرشاد تمريضي: تابع عدد مرات استخدام البخاخ الإسعافي كمؤشر مبكر لتدهور ضبط الربو.', en: 'Nursing Note: Track rescue-inhaler frequency as an early marker of worsening asthma control.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-bisoprolol-insulin',
 ingredientsA: ['bisoprolol'],
 ingredientsB: ['insulin-glargine'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: بيسوبرولول قد يخفي علامات هبوط السكر (رعشة وخفقان) مع الأنسولين', en: 'Caution: Bisoprolol May Mask Hypoglycemia Warning Signs (Tremor/Palpitations) with Insulin'},
 mechanism: { ar: 'حاصرات بيتا تخفف استجابة الأدرينالين لهبوط السكر، فتختفي الرعشة والخفقان كإنذار مبكر ويبقى التعرق غالباً.', en: 'Beta-blockers blunt the adrenaline response to low glucose, masking tremor/palpitations as early warnings while sweating often remains.'},
 management: { ar: 'راقب سكر الدم بانتظام ولا تعتمد على الرعشة/الخفقان وحدهما؛ احمل مصدر سكر سريع وراجع الطبيب عند تكرار الهبوط.', en: 'Monitor blood glucose regularly and do not rely on tremor/palpitations alone; carry fast-acting sugar and review recurrent lows with your physician.'},
 nursingTip: { ar: 'إرشاد تمريضي: علّم المريض أن التعرق والجوع والتشوش قد تكون العلامات الباقية للهبوط.', en: 'Nursing Education: Teach that sweating, hunger, and confusion may be the remaining low-glucose signs.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-macrolide-amlodipine',
 ingredientsA: ['clarithromycin', 'erythromycin'],
 ingredientsB: ['amlodipine-valsartan'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: كلاريثرومايسين/إريثرومايسين قد يرفع مستوى أملوديبين ويسبب هبوط ضغط وإجهاداً كلوياً', en: 'Caution: Clarithromycin/Erythromycin May Raise Amlodipine Levels, Causing Hypotension and Kidney Strain'},
 mechanism: { ar: 'الماكروليدات القوية تثبط CYP3A4 المسؤول عن تكسير الأملوديبين، فيرتفع تركيزه وينخفض ضغط الدم أكثر من المقصود.', en: 'Strong macrolides inhibit CYP3A4 amlodipine metabolism, raising its levels and lowering blood pressure more than intended.'},
 management: { ar: 'راجع الطبيب أو الصيدلي قبل الجمع لبحث مضاد حيوي بديل أو متابعة ضغط الدم ووظائف الكلى أثناء الكورس.', en: 'Review with your physician or pharmacist before combining for an alternative antibiotic or blood-pressure/kidney monitoring during the course.'},
 nursingTip: { ar: 'إرشاد تمريضي: راقب الدوخة عند الوقوف وتورم القدمين وكمية البول أثناء كورس المضاد.', en: 'Nursing Note: Monitor standing dizziness, ankle swelling, and urine output during the antibiotic course.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-tamsulosin-antihypertensive',
 ingredientsA: ['tamsulosin'],
 ingredientsB: ['amlodipine-valsartan', 'sacubitril-valsartan', 'bisoprolol'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: تامسولوسين + أدوية خفض الضغط قد يسبب هبوط ضغط عند الوقوف ودوخة', en: 'Caution: Tamsulosin + Blood-Pressure Drugs May Cause Postural Hypotension and Dizziness'},
 mechanism: { ar: 'التامسولوسين يرخي العضلات الملساء الوعائية (حاصر ألفا) فيجتمع أثره الخافض للضغط مع أدوية الضغط خاصة في الأيام الأولى أو عند زيادة الجرعة.', en: 'Tamsulosin relaxes vascular smooth muscle (alpha-blockade), adding to antihypertensive effect especially in the first days or after dose increases.'},
 management: { ar: 'انهض ببطء من الجلوس/النوم، وتجنب القيادة عند الدوخة، وراجع الطبيب إذا تكرر الهبوط أو حدث إغماء.', en: 'Rise slowly from sitting/lying, avoid driving when dizzy, and review with your physician if drops recur or fainting occurs.'},
 nursingTip: { ar: 'إرشاد تمريضي: قس الضغط واقفاً وجالساً عند بدء التامسولوسين لدى كبار السن.', en: 'Nursing Note: Measure lying/standing blood pressure when starting tamsulosin in older patients.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-dexamethasone-antidiabetic',
 ingredientsA: ['dexamethasone'],
 ingredientsB: ['insulin-glargine', 'metformin', 'empagliflozin', 'semaglutide', 'tirzepatide'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: ديكساميثازون (كورتيزون) يرفع سكر الدم ويضعف ضبط أدوية السكري', en: 'Caution: Dexamethasone (Corticosteroid) Raises Blood Glucose and Weakens Diabetes Control'},
 mechanism: { ar: 'الكورتيزونات تزيد إنتاج الكبد للجلوكوز ومقاومة الأنسولين، فيرتفع السكر أثناء الكورس وقد ينخفض بعد إيقافه.', en: 'Corticosteroids increase hepatic glucose output and insulin resistance, raising glucose during the course with a fall after stopping.'},
 management: { ar: 'راقب سكر الدم بوتيرة أعلى أثناء الكورس وبعده، وراجع الطبيب لضبط جرعات السكري مؤقتاً؛ لا توقف الكورتيزون فجأة من نفسك.', en: 'Monitor glucose more often during and after the course and review temporary diabetes-dose adjustment with your physician; do not stop the corticosteroid abruptly on your own.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل عن أعراض ارتفاع السكر (عطش، تبول كثير) خاصة مع جرعات كورتيزون عالية.', en: 'Nursing Note: Ask about high-glucose symptoms (thirst, frequent urination), especially at high steroid doses.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-glp1-insulin',
 ingredientsA: ['semaglutide', 'tirzepatide'],
 ingredientsB: ['insulin-glargine'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: سيماجلوتايد/تيرزيباتايد + الأنسولين يزيد خطر هبوط السكر', en: 'Caution: Semaglutide/Tirzepatide + Insulin Increases Hypoglycemia Risk'},
 mechanism: { ar: 'أدوية GLP-1 تحسن ضبط السكر وتقلل الشهية والوزن، فتصبح جرعة الأنسولين السابقة أعلى من الحاجة ما لم تُراجع.', en: 'GLP-1 agents improve glucose control and reduce appetite/weight, so the previous insulin dose may become excessive unless reviewed.'},
 management: { ar: 'راقب سكر الدم عند البدء أو زيادة الجرعة، وراجع الطبيب بشأن خفض جرعة الأنسولين عند الحاجة؛ احمل مصدر سكر سريع.', en: 'Monitor glucose at initiation and dose increases and review insulin dose reduction with your physician if needed; carry fast-acting sugar.'},
 nursingTip: { ar: 'إرشاد تمريضي: علّم المريض علامات الهبوط وخطوات علاجه السريع قبل أول جرعة.', en: 'Nursing Education: Teach hypoglycemia signs and fast-treatment steps before the first dose.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'pair-metformin-alcohol',
 ingredientsA: ['metformin'],
 ingredientsB: ['alcohol'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: ميتفورمين + الكحول يزيد خطر الحماض اللبني وهبوط السكر', en: 'Caution: Metformin + Alcohol Increases Lactic Acidosis and Hypoglycemia Risk'},
 mechanism: { ar: 'الكحول يثبط إنتاج الكبد للجلوكوز ويزيد تراكم اللاكتات، فيرتفع خطر الحماض اللبني النادر والخطير مع الميتفورمين خاصة مع مرض كبد/كلى أو صيام.', en: 'Alcohol suppresses hepatic glucose output and increases lactate accumulation, raising the rare but serious lactic acidosis risk with metformin, especially with liver/kidney disease or fasting.'},
 management: { ar: 'تجنب الكحول أو قلله بشدة أثناء العلاج بالميتفورمين، واطلب رعاية عاجلة عند قيء/ألم بطن/تنفس سريع/إرهاق شديد غير مفسر.', en: 'Avoid or strictly limit alcohol during metformin treatment, and seek urgent care for vomiting, abdominal pain, rapid breathing, or unexplained severe fatigue.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل عن وظائف الكلى والكبد قبل تجديد الميتفورمين لدى من يشرب الكحول.', en: 'Nursing Note: Check kidney/liver function before renewing metformin in patients who drink alcohol.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 // --- Absorption ---
 {
 id: 'pair-levothyroxine-minerals',
 ingredientsA: ['levothyroxine'],
 ingredientsB: ['iron', 'calcium_antacids'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: الحديد/الكالسيوم/مضادات الحموضة تقلل امتصاص ليفوثيروكسين وتضعف ضبط الغدة', en: 'Caution: Iron/Calcium/Antacids Reduce Levothyroxine Absorption and Thyroid Control'},
 mechanism: { ar: 'وفق نشرة FDA: كربونات الكالسيوم تكون مركباً غير ذائب مع الليفوثيروكسين وكبريتات الحديدوز تكون معقداً معه، فيقل الامتصاص وقد يحدث قصور غدة.', en: 'Per the FDA label: calcium carbonate forms an insoluble chelate with levothyroxine and ferrous sulfate forms a complex with it, reducing absorption and potentially causing hypothyroidism.'},
 management: { ar: 'افصل الليفوثيروكسين 4 ساعات على الأقل عن الحديد والكالسيوم ومضادات الحموضة، وتناوله على معدة فارغة قبل الإفطار بـ 30–60 دقيقة.', en: 'Separate levothyroxine by at least 4 hours from iron, calcium, and antacids, and take it on an empty stomach 30–60 minutes before breakfast.'},
 nursingTip: { ar: 'إرشاد تمريضي: راجع الفيتامينات المتعددة ومكملات العظام؛ كثير منها يحتوي حديداً أو كالسيوماً خفياً.', en: 'Nursing Note: Review multivitamins and bone supplements; many hide iron or calcium.'},
 source: INTERACTION_SOURCES.fda_levothyroxine_label,
 },
 {
 id: 'pair-levothyroxine-ppi',
 ingredientsA: ['levothyroxine'],
 ingredientsB: ['esomeprazole', 'pantoprazole', 'omeprazole'],
 severity: 'moderate',
 effect: { ar: 'تنبيه: أدوية الحموضة PPI قد تقلل امتصاص ليفوثيروكسين وترفع TSH', en: 'Caution: PPI Acid Suppressants May Reduce Levothyroxine Absorption and Raise TSH'},
 mechanism: { ar: 'خفض حموضة المعدة بمثبطات مضخة البروتون يقلل ذوبان وامتصاص أقراص الليفوثيروكسين لدى بعض المرضى.', en: 'Reduced gastric acidity from proton pump inhibitors decreases levothyroxine tablet dissolution/absorption in some patients.'},
 management: { ar: 'أبلغ الطبيب عند بدء أو إيقاف دواء حموضة PPI لمتابعة TSH وضبط جرعة الغدة عند الحاجة، وحافظ على ثبات توقيت الجرعة.', en: 'Inform your physician when starting or stopping a PPI for TSH monitoring and thyroid dose adjustment if needed, and keep dose timing consistent.'},
 nursingTip: { ar: 'إرشاد تمريضي: اسأل مرضى الغدة عن أدوية الحموضة الجديدة عند أي تغير في TSH.', en: 'Nursing Note: Ask thyroid patients about new acid-suppression drugs whenever TSH shifts.'},
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 // --- Batch 2026-12-16b: common Egyptian medicines, documented pairs ---
 { id:'pair-metronidazole-alcohol', ingredientsA:['metronidazole'], ingredientsB:['alcohol'], severity:'severe',
  effect:{ar:'تداخل خطير: ميترونيدازول + الكحول يسبب تفاعلاً شبيهاً بالديسلفيرام',en:'Severe: Metronidazole + Alcohol Causes Disulfiram-like Reaction'},
  mechanism:{ar:'الميترونيدازول يثبط تكسير الكحول فيتراكم الأسيتالدهيد مسبباً غثياناً وقيئاً واحمراراً وخفقاناً.',en:'Metronidazole inhibits alcohol metabolism; acetaldehyde accumulates causing nausea, vomiting, flushing, palpitations.'},
  management:{ar:'تجنب الكحول أثناء العلاج ولمدة 48 ساعة على الأقل بعد آخر جرعة.',en:'Avoid alcohol during treatment and for at least 48 hours after the last dose.'},
  nursingTip:{ar:'إرشاد تمريضي: اسأل عن أدوية السعال المحتوية على كحول.',en:'Nursing Note: Screen alcohol-containing cough medicines.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-metronidazole-warfarin', ingredientsA:['metronidazole'], ingredientsB:['warfarin'], severity:'severe',
  effect:{ar:'تداخل خطير: ميترونيدازول يرفع سيولة الوارفارين وخطر النزيف',en:'Severe: Metronidazole Raises Warfarin Effect and Bleeding Risk'},
  mechanism:{ar:'الميترونيدازول يثبط تكسير الوارفارين فيرتفع INR.',en:'Metronidazole inhibits warfarin metabolism, raising INR.'},
  management:BLEEDING_MANAGEMENT, nursingTip:BLEEDING_NURSING, source:INTERACTION_SOURCES.fda_warfarin_label },
 { id:'pair-cotrimoxazole-warfarin', ingredientsA:['co-trimoxazole'], ingredientsB:['warfarin'], severity:'severe',
  effect:{ar:'تداخل خطير: كوتريموكسازول يرفع سيولة الوارفارين وخطر النزيف',en:'Severe: Co-trimoxazole Raises Warfarin Effect and Bleeding Risk'},
  mechanism:{ar:'السلفاميثوكسازول يثبط CYP2C9 ويزيح الوارفارين عن بروتينات الدم فيرتفع INR.',en:'Sulfamethoxazole inhibits CYP2C9 and displaces warfarin, raising INR.'},
  management:BLEEDING_MANAGEMENT, nursingTip:BLEEDING_NURSING, source:INTERACTION_SOURCES.fda_warfarin_label },
 { id:'pair-macrolide-warfarin', ingredientsA:['azithromycin','clarithromycin','erythromycin'], ingredientsB:['warfarin'], severity:'moderate',
  effect:{ar:'تنبيه: الماكروليدات قد ترفع سيولة الوارفارين وخطر النزيف',en:'Caution: Macrolides May Raise Warfarin Effect and Bleeding Risk'},
  mechanism:{ar:'الماكروليدات قد تقلل تكسير الوارفارين وتغير فلورا الأمعاء المنتجة لفيتامين K فيرتفع INR.',en:'Macrolides may reduce warfarin clearance and alter vitamin-K gut flora, raising INR.'},
  management:BLEEDING_MANAGEMENT, nursingTip:BLEEDING_NURSING, source:INTERACTION_SOURCES.fda_warfarin_label },
 { id:'pair-clarithromycin-rosuvastatin', ingredientsA:['clarithromycin','erythromycin'], ingredientsB:['rosuvastatin'], severity:'severe',
  effect:{ar:'تداخل خطير: كلاريثرومايسين/إريثرومايسين + روزوفاستاتين يزيد خطر تلف العضلات',en:'Severe: Clarithromycin/Erythromycin + Rosuvastatin Increases Muscle Injury Risk'},
  mechanism:{ar:'تثبيط ناقلات/إنزيمات تكسير الستاتين يرفع تركيزه فيزيد خطر ألم وتلف العضلات وانحلالها.',en:'Inhibited statin transport/metabolism raises statin levels, increasing myopathy/rhabdomyolysis risk.'},
  management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع لبحث مضاد بديل أو إيقاف الستاتين مؤقتاً بقرار طبي؛ اطلب رعاية عند ألم عضلي شديد أو بول داكن.',en:'Review before combining for an alternative antibiotic or prescriber-directed temporary statin hold; seek care for severe muscle pain or dark urine.'},
  nursingTip:{ar:'إرشاد تمريضي: اسأل عن آلام العضلات والضعف أثناء كورس المضاد.',en:'Nursing Note: Ask about muscle pain/weakness during the antibiotic course.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluoroquinolone-minerals', ingredientsA:['ciprofloxacin','levofloxacin','moxifloxacin'], ingredientsB:['iron','calcium_antacids','dairy'], severity:'moderate',
  effect:{ar:'تنبيه: الحديد/الكالسيوم/الألبان تقلل امتصاص الفلوروكينولونات وتضعف علاج العدوى',en:'Caution: Iron/Calcium/Dairy Reduce Fluoroquinolone Absorption'},
  mechanism:{ar:'الأيونات المعدنية ترتبط بالمضاد مكونة مركباً غير ذائب فيقل الامتصاص بشدة.',en:'Metal cations chelate the antibiotic, markedly reducing absorption.'},
  management:{ar:'افصل المضاد ساعتين قبل أو 4-6 ساعات بعد الحديد والكالسيوم ومضادات الحموضة والألبان.',en:'Separate by 2 hours before or 4-6 hours after iron, calcium, antacids, dairy.'},
  nursingTip:{ar:'إرشاد تمريضي: نبه المريض لتناول القرص بالماء لا بالحليب.',en:'Nursing Note: Take with water, not milk.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-doxycycline-minerals', ingredientsA:['doxycycline'], ingredientsB:['iron','calcium_antacids','dairy'], severity:'moderate',
  effect:{ar:'تنبيه: الحديد/الكالسيوم/الألبان تقلل امتصاص دوكسيسيكلين',en:'Caution: Iron/Calcium/Dairy Reduce Doxycycline Absorption'},
  mechanism:{ar:'الارتباط المعدني يكون مركباً غير ذائب فيقل امتصاص الدوكسيسيكلين.',en:'Metal chelation forms insoluble complex, reducing absorption.'},
  management:{ar:'افصل الدوكسيسيكلين 2-3 ساعات عن الحديد والكالسيوم ومضادات الحموضة والألبان.',en:'Separate doxycycline 2-3 hours from iron, calcium, antacids, dairy.'},
  nursingTip:{ar:'إرشاد تمريضي: راجع الفيتامينات المتعددة المحتوية على معادن.',en:'Nursing Note: Review mineral-containing multivitamins.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluoroquinolone-nsaid', ingredientsA:['ciprofloxacin','levofloxacin','moxifloxacin'], ingredientsB:['nsaids'], severity:'moderate',
  effect:{ar:'تنبيه: الفلوروكينولونات + مسكنات NSAIDs تزيد خطر التشنجات',en:'Caution: Fluoroquinolones + NSAIDs Increase Seizure Risk'},
  mechanism:{ar:'كلاهما قد يحفز الجهاز العصبي المركزي، والجمع يرفع خطر التشنج خاصة لدى مرضى الصرع أو كبار السن.',en:'Both can stimulate CNS; combination raises seizure risk, especially epilepsy/elderly.'},
  management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع خاصة مع تاريخ تشنجات، وفكر في بديل للألم.',en:'Review before combining, especially seizure history; consider pain alternative.'},
  nursingTip:{ar:'إرشاد تمريضي: اسأل عن تاريخ الصرع قبل صرف الفلوروكينولون.',en:'Nursing Note: Ask epilepsy history before fluoroquinolone.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-vancomycin-aminoglycoside', ingredientsA:['vancomycin'], ingredientsB:['gentamicin','amikacin'], severity:'severe',
  effect:{ar:'تداخل خطير: فانكومايسين + أمينوجليكوزيد يضاعف خطر تلف الكلى والسمع',en:'Severe: Vancomycin + Aminoglycoside Multiplies Kidney/Hearing Injury Risk'},
  mechanism:{ar:'كلاهما سام للكلى والأذن الداخلية، والجمع يجمع السميتين.',en:'Both are nephrotoxic/ototoxic; combination adds toxicities.'},
  management:{ar:'الجمع بالمستشفى فقط مع متابعة وظائف كلى ومستويات دواء وسمع؛ أبلغ عن قلة بول أو طنين فوراً.',en:'Hospital-only with kidney, drug-level, hearing monitoring; report low urine/tinnitus promptly.'},
  nursingTip:{ar:'إرشاد تمريضي: راقب كمية البول والكرياتينين يومياً.',en:'Nursing Note: Monitor urine output/creatinine daily.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aminoglycoside-nsaid', ingredientsA:['gentamicin','amikacin'], ingredientsB:['nsaids'], severity:'severe',
  effect:{ar:'تداخل خطير: أمينوجليكوزيد + مسكنات NSAIDs يزيد خطر تلف الكلى',en:'Severe: Aminoglycoside + NSAIDs Increases Kidney Injury Risk'},
  mechanism:{ar:'NSAIDs تقلل تروية الكلى والأمينوجليكوزيد سام لأنابيبها، فيجتمع الخطر.',en:'NSAIDs reduce renal perfusion and aminoglycosides injure tubules.'},
  management:{ar:'تجنب NSAIDs أثناء الأمينوجليكوزيد ما لم يوجه الطبيب بغير ذلك مع متابعة كلى.',en:'Avoid NSAIDs during aminoglycoside unless prescriber directs with renal monitoring.'},
  nursingTip:{ar:'إرشاد تمريضي: حافظ على الترطيب وراقب البول.',en:'Nursing Note: Maintain hydration, monitor urine.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ceftriaxone-calcium', ingredientsA:['ceftriaxone'], ingredientsB:['calcium_antacids'], severity:'severe',
  effect:{ar:'تداخل خطير: سيفترياكسون الوريدي + الكالسيوم الوريدي قد يكون راسباً خطيراً',en:'Severe: IV Ceftriaxone + IV Calcium May Form Dangerous Precipitate'},
  mechanism:{ar:'يتكون ملح سيفترياكسون-كالسيوم غير ذائب قد يترسب في الرئة والكلى، خاصة حديثي الولادة.',en:'Insoluble ceftriaxone-calcium salt may precipitate in lungs/kidneys, especially neonates.'},
  management:{ar:'لا يخلطان ولا يعطيان متزامنين وريدياً؛ بالمستشفى فقط وبفصل وغسل الخط وفق البروتوكول، وممنوع لحديثي الولادة مع كالسيوم وريدي.',en:'Never mix/simultaneous IV; hospital protocol separation/flush only, contraindicated neonates with IV calcium.'},
  nursingTip:{ar:'إرشاد تمريضي: تحقق من محاليل التغذية الوريدية المحتوية على كالسيوم.',en:'Nursing Note: Check calcium-containing IV nutrition.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amoxicillin-allopurinol', ingredientsA:['amoxicillin','ampicillin-sulbactam'], ingredientsB:['allopurinol'], severity:'moderate',
  effect:{ar:'تنبيه: أموكسيسيلين/أمبيسيلين + ألوبيورينول يزيد خطر الطفح الجلدي',en:'Caution: Amoxicillin/Ampicillin + Allopurinol Increases Rash Risk'},
  mechanism:{ar:'الجمع ارتبط بزيادة حدوث طفح جلدي مقارنة بكل دواء وحده.',en:'Combination associated with higher rash incidence.'},
  management:{ar:'راقب الجلد أثناء الكورس وراجع الطبيب عند طفح منتشر أو تورم أو صعوبة تنفس.',en:'Monitor skin; review for widespread rash, swelling, breathing difficulty.'},
  nursingTip:{ar:'إرشاد تمريضي: فرق بين الطفح البسيط وعلامات الحساسية الخطيرة.',en:'Nursing Note: Distinguish simple rash from severe allergy signs.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-nitrofurantoin-antacid', ingredientsA:['nitrofurantoin'], ingredientsB:['calcium_antacids'], severity:'moderate',
  effect:{ar:'تنبيه: مضادات الحموضة تقلل امتصاص نيتروفورانتوين وتضعف علاج التهاب البول',en:'Caution: Antacids Reduce Nitrofurantoin Absorption'},
  mechanism:{ar:'مضادات الحموضة المحتوية على مغنيسيوم/ألومنيوم تقلل امتصاص النيتروفورانتوين.',en:'Magnesium/aluminum antacids reduce nitrofurantoin absorption.'},
  management:{ar:'افصل بينهما ساعتين على الأقل وتناول النيتروفورانتوين مع الطعام كما وجه الطبيب.',en:'Separate at least 2 hours; take nitrofurantoin with food as directed.'},
  nursingTip:{ar:'إرشاد تمريضي: اسأل عن أدوية الحموضة عند فشل علاج التهاب البول.',en:'Nursing Note: Ask antacids if UTI treatment fails.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-bisoprolol-amlodipine', ingredientsA:['bisoprolol'], ingredientsB:['amlodipine-valsartan'], severity:'moderate',
  effect:{ar:'تنبيه: بيسوبرولول + أملوديبين قد يسبب بطء نبض وهبوط ضغط',en:'Caution: Bisoprolol + Amlodipine May Cause Slow Pulse/Hypotension'},
  mechanism:{ar:'كلاهما يخفض الضغط، وحاصر بيتا يبطئ النبض، فيجتمع الأثر خاصة لدى كبار السن.',en:'Both lower BP and beta-blocker slows pulse; effects add, especially elderly.'},
  management:{ar:'راقب النبض والضغط عند البدء أو زيادة الجرعة وراجع الطبيب عند دوخة أو نبض بطيء جداً.',en:'Monitor pulse/BP at start/dose increase; review dizziness/very slow pulse.'},
  nursingTip:{ar:'إرشاد تمريضي: علم المريض قياس النبض قبل الجرعة.',en:'Nursing Note: Teach pulse check before dose.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-arb-duplicate', ingredientsA:['amlodipine-valsartan'], ingredientsB:['sacubitril-valsartan'], severity:'severe',
  effect:{ar:'تداخل خطير: فالسارتان مكرر في دواءين يزيد هبوط الضغط وتلف الكلى وارتفاع البوتاسيوم',en:'Severe: Duplicate Valsartan in Two Products Increases Hypotension/Kidney/Hyperkalemia Risk'},
  mechanism:{ar:'كلا المستحضرين يحتوي فالسارتان (حاصر ARB)، فتتضاعف الجرعة دون قصد.',en:'Both contain valsartan ARB, unintentionally doubling dose.'},
  management:{ar:'راجع الطبيب أو الصيدلي فوراً لاختيار مستحضر واحد؛ لا توقف دواء القلب/الضغط دون خطة طبية.',en:'Review promptly to choose one product; do not stop heart/BP drug without plan.'},
  nursingTip:{ar:'إرشاد تمريضي: اقرأ المادة الفعالة لا الاسم التجاري فقط.',en:'Nursing Note: Read active ingredient, not brand only.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-levothyroxine-warfarin', ingredientsA:['levothyroxine'], ingredientsB:['warfarin'], severity:'moderate',
  effect:{ar:'تنبيه: ليفوثيروكسين قد يزيد مفعول الوارفارين وخطر النزيف عند ضبط الغدة',en:'Caution: Levothyroxine May Increase Warfarin Effect/Bleeding as Thyroid Normalizes'},
  mechanism:{ar:'تصحيح قصور الغدة يزيد تكسير عوامل التجلط فيرتفع أثر الوارفارين وINR.',en:'Correcting hypothyroidism increases clotting-factor turnover, raising warfarin effect/INR.'},
  management:BLEEDING_MANAGEMENT, nursingTip:BLEEDING_NURSING, source:INTERACTION_SOURCES.fda_warfarin_label },
 { id:'pair-escitalopram-omeprazole', ingredientsA:['escitalopram'], ingredientsB:['omeprazole','esomeprazole'], severity:'moderate',
  effect:{ar:'تنبيه: أوميبرازول/إيزوميبرازول يرفع مستوى إسيتالوبرام وخطر إطالة QT',en:'Caution: Omeprazole/Esomeprazole Raises Escitalopram Levels/QT Risk'},
  mechanism:{ar:'تثبيط CYP2C19 يقلل تكسير الإسيتالوبرام فيرتفع تركيزه وتأثيره على كهربية القلب.',en:'CYP2C19 inhibition reduces escitalopram clearance, raising levels/QT effect.'},
  management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع لضبط جرعة الإسيتالوبرام أو بديل حموضة؛ اطلب رعاية عند خفقان/إغماء.',en:'Review before combining for dose adjustment/alternative; seek care palpitations/fainting.'},
  nursingTip:{ar:'إرشاد تمريضي: اسأل عن أدوية الحموضة عند وصف SSRI.',en:'Nursing Note: Ask acid drugs when SSRI prescribed.'},
  source:INTERACTION_SOURCES.fda_escitalopram_label },
 { id:'pair-linezolid-pseudoephedrine', ingredientsA:['linezolid'], ingredientsB:['pseudoephedrine','ibuprofen-pseudoephedrine'], severity:'severe',
  effect:{ar:'تداخل خطير: لينيزوليد + سودوإفيدرين قد يرفع ضغط الدم بشدة',en:'Severe: Linezolid + Pseudoephedrine May Sharply Raise Blood Pressure'},
  mechanism:{ar:'تثبيط MAO باللينيزوليد مع منبه أدرينالي يضاعف أثره الرافع للضغط.',en:'MAO inhibition plus adrenergic stimulant multiplies pressor effect.'},
  management:{ar:'تجنب أدوية البرد المحتوية على سودوإفيدرين أثناء اللينيزوليد واسأل الصيدلي عن بديل؛ اطلب رعاية عند صداع شديد/ألم صدر.',en:'Avoid pseudoephedrine cold medicines during linezolid; seek care severe headache/chest pain.'},
  nursingTip:{ar:'إرشاد تمريضي: اقرأ مكونات أدوية البرد المركبة.',en:'Nursing Note: Read combination cold ingredients.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-empagliflozin-insulin', ingredientsA:['empagliflozin'], ingredientsB:['insulin-glargine'], severity:'moderate',
  effect:{ar:'تنبيه: إمباجليفلوزين + الأنسولين يزيد خطر هبوط السكر',en:'Caution: Empagliflozin + Insulin Increases Hypoglycemia Risk'},
  mechanism:{ar:'خفض السكر بإخراج الجلوكوز في البول يجعل جرعة الأنسولين السابقة أعلى من الحاجة أحياناً.',en:'Urinary glucose lowering may make prior insulin dose excessive.'},
  management:{ar:'راقب السكر عند البدء وراجع الطبيب لضبط جرعة الأنسولين؛ احمل سكراً سريعاً.',en:'Monitor glucose at start, review insulin dose, carry fast sugar.'},
  nursingTip:{ar:'إرشاد تمريضي: علم علامات الهبوط وعلاجه.',en:'Nursing Note: Teach hypoglycemia signs/treatment.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cetirizine-alcohol', ingredientsA:['cetirizine','levocetirizine'], ingredientsB:['alcohol'], severity:'moderate',
  effect:{ar:'تنبيه: سيتيريزين/ليفوسيتيريزين + الكحول يضاعف النعاس وضعف التركيز',en:'Caution: Cetirizine/Levocetirizine + Alcohol Adds Sedation'},
  mechanism:{ar:'كلاهما قد يسبب نعاساً وتثبيطاً عصبياً فيجتمع الأثر على القيادة وردود الفعل.',en:'Both can sedate; effects add on driving/reactions.'},
  management:{ar:'تجنب الكحول ولا تقُد إذا شعرت بالنعاس.',en:'Avoid alcohol; do not drive if sleepy.'},
  nursingTip:{ar:'إرشاد تمريضي: اسأل عن المنومات المرافقة.',en:'Nursing Note: Screen co-sedatives.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-febuxostat-azathioprine', ingredientsA:['febuxostat'], ingredientsB:['allopurinol'], severity:'moderate',
  effect:{ar:'تنبيه: فيبوكسوستات + ألوبيورينول تكرار لعلاج خفض اليوريك دون فائدة معتادة',en:'Caution: Febuxostat + Allopurinol Duplicates Urate-Lowering Therapy'},
  mechanism:{ar:'كلاهما مثبط لإنزيم زانثين أوكسيداز، والجمع لا يضيف فائدة معتادة ويزيد الأعراض الجانبية.',en:'Both xanthine-oxidase inhibitors; combination adds adverse effects without usual benefit.'},
  management:{ar:'راجع الطبيب لاختيار دواء واحد لخفض اليوريك ولا توقف أياً منهما أثناء نوبة نقرس دون توجيه طبي.',en:'Review to choose one urate-lowering drug; do not stop during gout flare without direction.'},
  nursingTip:{ar:'إرشاد تمريضي: تأكد أن التبديل بينهما لم يترك الدواءين معاً.',en:'Nursing Note: Ensure switch did not leave both drugs.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clarithromycin-amlodipine', ingredientsA:['clarithromycin','erythromycin'], ingredientsB:['amlodipine'], severity:'moderate',
  effect:{ar:'كلاريثرومايسين/إريثرومايسين + أملوديبين: هبوط ضغط وتلف كلى',en:'Clarithromycin/Erythromycin + Amlodipine: Hypotension and Kidney Injury'},
  mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى أملوديبين فيزيد توسع الأوعية وهبوط الضغط.',en:'CYP3A4 inhibition raises amlodipine levels, increasing vasodilation and hypotension.'},
  management:{ar:'راجع الطبيب لبديل مضاد أو متابعة الضغط ووظائف الكلى؛ لا توقف دواء الضغط من نفسك.',en:'Review antibiotic choice or monitor BP/renal function; do not stop antihypertensive yourself.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluoroquinolone-warfarin', ingredientsA:['ciprofloxacin','levofloxacin','moxifloxacin'], ingredientsB:['warfarin'], severity:'severe',
  effect:{ar:'فلوروكينولونات + وارفارين: ارتفاع INR ونزيف',en:'Fluoroquinolones + Warfarin: Raised INR and Bleeding'},
  mechanism:{ar:'قد تزيد تأثير الوارفارين وتغير بكتيريا الأمعاء فيرتفع INR.',en:'May potentiate warfarin and alter gut flora, raising INR.'},
  management:{ar:'متابعة INR وعلامات النزيف أثناء الكورس وبعده.',en:'Monitor INR and bleeding signs during/after course.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluoroquinolone-antidiabetic', ingredientsA:['ciprofloxacin','levofloxacin','moxifloxacin'], ingredientsB:['insulin-glargine','metformin'], severity:'moderate',
  effect:{ar:'فلوروكينولونات + أدوية السكر: هبوط أو ارتفاع سكر',en:'Fluoroquinolones + Diabetes Drugs: Hypo/Hyperglycemia'},
  mechanism:{ar:'اضطراب تنظيم الجلوكوز مع الفلوروكينولونات خاصة عند كبار السن.',en:'Glucose dysregulation reported, especially in older patients.'},
  management:{ar:'راقب السكر عن قرب وأبلغ الطبيب عند هبوط متكرر.',en:'Monitor glucose closely; report recurrent lows.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-macrolide-qt', ingredientsA:['azithromycin','clarithromycin','erythromycin'], ingredientsB:['escitalopram','clomipramine'], severity:'severe',
  effect:{ar:'ماكروليدات + مضادات اكتئاب مطيلة QT: اضطراب نظم قلب',en:'Macrolides + QT-Prolonging Antidepressants: Arrhythmia'},
  mechanism:{ar:'جمع أثرين مطيلين لفاصل QT يزيد خطر تورساد.',en:'Additive QT prolongation increases torsades risk.'},
  management:{ar:'تجنب الجمع أو اعمل رسم قلب وصحح البوتاسيوم والمغنيسيوم بقرار طبي.',en:'Avoid combination or ECG/electrolyte correction by prescriber.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluoroquinolone-qt', ingredientsA:['ciprofloxacin','levofloxacin','moxifloxacin'], ingredientsB:['escitalopram','clomipramine'], severity:'severe',
  effect:{ar:'فلوروكينولونات + مضادات اكتئاب مطيلة QT: اضطراب نظم',en:'Fluoroquinolones + QT Antidepressants: Arrhythmia'},
  mechanism:{ar:'إطالة QT إضافية خاصة موكسيفلوكساسين.',en:'Additive QT prolongation, notably moxifloxacin.'},
  management:{ar:'راجع البدائل ورسم القلب عند عوامل خطورة.',en:'Review alternatives and ECG if risk factors.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cotrimoxazole-ace-arb-k', ingredientsA:['co-trimoxazole'], ingredientsB:['arb','valsartan'], severity:'severe',
  effect:{ar:'كوتريموكسازول + ARB: ارتفاع بوتاسيوم وفشل كلى',en:'Co-trimoxazole + ARB: Hyperkalemia and Renal Failure'},
  mechanism:{ar:'تريميثوبريم يقلل إخراج البوتاسيوم ويرفع الكرياتينين مع حاصرات الرينين.',en:'Trimethoprim reduces potassium excretion and raises creatinine with RAAS blockade.'},
  management:{ar:'تحليل بوتاسيوم وكرياتينين ومتابعة قريبة خاصة كبار السن.',en:'Check potassium/creatinine, close follow-up in elderly.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cotrimoxazole-metformin', ingredientsA:['co-trimoxazole'], ingredientsB:['metformin'], severity:'moderate',
  effect:{ar:'كوتريموكسازول + ميتفورمين: تراكم ميتفورمين وحماض لاكتيكي',en:'Co-trimoxazole + Metformin: Accumulation/Lactic Acidosis'},
  mechanism:{ar:'تريميثوبريم ينافس إفراز الميتفورمين كلويًا.',en:'Trimethoprim competes with renal metformin secretion.'},
  management:{ar:'راقب وظائف الكلى والسكر وراجع الطبيب عند مرض حاد.',en:'Monitor renal function/glucose; review during acute illness.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-nsaid-arb-diuretic', ingredientsA:['nsaids'], ingredientsB:['arb','valsartan'], severity:'severe',
  effect:{ar:'NSAIDs + ARB: تدهور كلى وارتفاع بوتاسيوم وضغط',en:'NSAIDs + ARB: Renal Deterioration, Hyperkalemia, BP Rise'},
  mechanism:{ar:'تقليل بروستاجلاندين الكلى مع حصر الرينين يقلل الترشيح.',en:'Renal prostaglandin inhibition plus RAAS blockade reduces filtration.'},
  management:{ar:'تجنب NSAID المنتظم، راقب كرياتينين وبوتاسيوم وضغط.',en:'Avoid regular NSAID; monitor creatinine/potassium/BP.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dexamethasone-fluoroquinolone', ingredientsA:['dexamethasone'], ingredientsB:['ciprofloxacin','levofloxacin','moxifloxacin'], severity:'severe',
  effect:{ar:'كورتيزون + فلوروكينولونات: تمزق وتر',en:'Corticosteroid + Fluoroquinolones: Tendon Rupture'},
  mechanism:{ar:'يزيد خطر التهاب وتمزق الأوتار خاصة كبار السن.',en:'Increased tendinitis/tendon rupture, especially older patients.'},
  management:{ar:'أوقف الجهد واطلب تقييمًا عند ألم وتر؛ راجع بديل المضاد.',en:'Rest and seek assessment for tendon pain; review alternative.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-pregabalin-opioid-sedative', ingredientsA:['pregabalin'], ingredientsB:['clomipramine','cetirizine','levocetirizine'], severity:'moderate',
  effect:{ar:'بريجابالين + مهدئات/مضادات اكتئاب: نعاس ودوخة وسقوط',en:'Pregabalin + Sedatives/TCA: Sedation, Dizziness, Falls'},
  mechanism:{ar:'تثبيط عصبي إضافي يضعف القيادة والتوازن.',en:'Additive CNS depression impairs driving/balance.'},
  management:{ar:'تجنب القيادة عند النعاس وراجع الجرعات تدريجيًا بقرار طبي.',en:'Avoid driving if sleepy; review doses medically.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clomipramine-ssri', ingredientsA:['clomipramine'], ingredientsB:['escitalopram'], severity:'severe',
  effect:{ar:'كلوميبرامين + SSRI: متلازمة سيروتونين وQT',en:'Clomipramine + SSRI: Serotonin Syndrome and QT'},
  mechanism:{ar:'زيادة سيروتونين وتثبيط أيض الكلوميبرامين.',en:'Serotonin excess and inhibited clomipramine metabolism.'},
  management:{ar:'لا تجمع دون إشراف نفسي وفترة غسيل مناسبة.',en:'No combination without psychiatric supervision/washout.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-escitalopram-nsaid', ingredientsA:['escitalopram'], ingredientsB:['nsaids'], severity:'moderate',
  effect:{ar:'SSRI + NSAIDs: نزيف معدة',en:'SSRI + NSAIDs: GI Bleeding'},
  mechanism:{ar:'ضعف صفائح SSRI مع تهيج معدة NSAID.',en:'Platelet impairment plus gastric injury.'},
  management:{ar:'استخدم بديل ألم أو حماية معدة بقرار طبي وراقب براز أسود.',en:'Use alternative analgesic or gastroprotection medically.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-metformin-contrast-aki', ingredientsA:['metformin'], ingredientsB:['nsaids','gentamicin','amikacin','vancomycin'], severity:'moderate',
  effect:{ar:'ميتفورمين + أدوية مجهدة للكلى: حماض لاكتيكي عند تدهور كلى',en:'Metformin + Nephrotoxic Drugs: Lactic Acidosis if AKI'},
  mechanism:{ar:'تدهور الكلى يقلل إخراج الميتفورمين فيتراكم.',en:'AKI reduces metformin clearance causing accumulation.'},
  management:{ar:'راقب كرياتينين وأوقف مؤقتًا عند مرض حاد بقرار طبي.',en:'Monitor creatinine; sick-day hold by prescriber.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-empagliflozin-diuretic-bp', ingredientsA:['empagliflozin'], ingredientsB:['arb','amlodipine','bisoprolol'], severity:'moderate',
  effect:{ar:'إمباجليفلوزين + أدوية ضغط: هبوط ضغط وجفاف',en:'Empagliflozin + Antihypertensives: Hypotension/Dehydration'},
  mechanism:{ar:'إدرار سكري ومائي يضيف لخفض الضغط خاصة كبار السن.',en:'Osmotic diuresis adds BP lowering, especially elderly.'},
  management:{ar:'راقب ضغط وترطيب ووظائف كلى عند البدء.',en:'Monitor BP, hydration, renal function at start.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-semaglutide-insulin', ingredientsA:['semaglutide','tirzepatide'], ingredientsB:['insulin-glargine'], severity:'moderate',
  effect:{ar:'GLP-1 + أنسولين: هبوط سكر',en:'GLP-1 + Insulin: Hypoglycemia'},
  mechanism:{ar:'تحسين السكر قد يحتاج خفض جرعة الأنسولين.',en:'Improved glycemia may require insulin dose reduction.'},
  management:{ar:'راقب السكر وراجع جرعة الأنسولين مع الطبيب.',en:'Monitor glucose; review insulin dose.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-bisoprolol-clomipramine', ingredientsA:['bisoprolol'], ingredientsB:['clomipramine'], severity:'moderate',
  effect:{ar:'بيسوبرولول + كلوميبرامين: بطء نبض وهبوط ضغط',en:'Bisoprolol + Clomipramine: Bradycardia/Hypotension'},
  mechanism:{ar:'أثر إضافي على النبض والضغط وتوصيل القلب.',en:'Additive effects on heart rate, BP, conduction.'},
  management:{ar:'راقب نبض وضغط ورسم قلب عند أعراض.',en:'Monitor pulse/BP; ECG if symptoms.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tamsulosin-pde-amlodipine', ingredientsA:['tamsulosin'], ingredientsB:['amlodipine'], severity:'moderate',
  effect:{ar:'تامسولوسين + أملوديبين: دوخة وهبوط ضغط وقوفي',en:'Tamsulosin + Amlodipine: Orthostatic Hypotension'},
  mechanism:{ar:'توسع أوعية إضافي بحصر ألفا وقنوات كالسيوم.',en:'Additive vasodilation.'},
  management:{ar:'انهض ببطء وراقب الضغط عند البدء أو زيادة جرعة.',en:'Rise slowly; monitor BP on initiation/dose increase.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-rosuvastatin-cyclosporine-fibrate', ingredientsA:['rosuvastatin'], ingredientsB:['clarithromycin','erythromycin'], severity:'severe',
  effect:{ar:'روزوفاستاتين + مثبطات قوية: تلف عضلات',en:'Rosuvastatin + Strong Inhibitors: Muscle Injury'},
  mechanism:{ar:'رفع مستوى الستاتين يزيد اعتلال العضلات.',en:'Raised statin exposure increases myopathy.'},
  management:{ar:'راجع إيقاف مؤقت أو بديل واطلب تقييمًا عند ألم عضلي وبول داكن.',en:'Review temporary hold/alternative; seek care for muscle pain/dark urine.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-doxycycline-warfarin', ingredientsA:['doxycycline'], ingredientsB:['warfarin'], severity:'moderate',
  effect:{ar:'دوكسيسيكلين + وارفارين: ارتفاع INR',en:'Doxycycline + Warfarin: Raised INR'},
  mechanism:{ar:'قد يزيد تأثير مضاد التجلط.',en:'May potentiate anticoagulation.'},
  management:{ar:'متابعة INR وعلامات نزيف.',en:'Monitor INR/bleeding.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cephalosporin-warfarin', ingredientsA:['cefuroxime','cefixime','ceftriaxone','cefepime','cefotaxime'], ingredientsB:['warfarin'], severity:'moderate',
  effect:{ar:'سيفالوسبورينات + وارفارين: نزيف وارتفاع INR',en:'Cephalosporins + Warfarin: Bleeding/Raised INR'},
  mechanism:{ar:'تغير فيتامين K وبكتيريا الأمعاء أثناء العدوى.',en:'Vitamin K/gut flora changes during infection.'},
  management:{ar:'متابعة INR خاصة سوء تغذية أو مرض شديد.',en:'Monitor INR, especially poor intake/severe illness.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clindamycin-warfarin', ingredientsA:['clindamycin'], ingredientsB:['warfarin'], severity:'moderate',
  effect:{ar:'كليندامايسين + وارفارين: ارتفاع INR',en:'Clindamycin + Warfarin: Raised INR'},
  mechanism:{ar:'تقارير ارتفاع INR ونزيف مع الكليندامايسين.',en:'Reports of INR rise/bleeding.'},
  management:{ar:'متابعة INR وعلامات نزيف.',en:'Monitor INR/bleeding.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amoxicillin-warfarin', ingredientsA:['amoxicillin','amoxicillin-clavulanic-acid'], ingredientsB:['warfarin'], severity:'moderate',
  effect:{ar:'أموكسيسيلين/كلافولانيك + وارفارين: ارتفاع INR',en:'Amoxicillin/Clavulanate + Warfarin: Raised INR'},
  mechanism:{ar:'تغير بكتيريا الأمعاء وفيتامين K.',en:'Gut flora/vitamin K changes.'},
  management:{ar:'متابعة INR أثناء الكورس.',en:'Monitor INR during course.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-levetiracetam-sedative', ingredientsA:['levetiracetam'], ingredientsB:['pregabalin','cetirizine','levocetirizine'], severity:'moderate',
  effect:{ar:'ليفيتيراسيتام + مهدئات: نعاس ودوخة',en:'Levetiracetam + Sedatives: Sleepiness/Dizziness'},
  mechanism:{ar:'تثبيط عصبي إضافي.',en:'Additive CNS depression.'},
  management:{ar:'تجنب قيادة عند النعاس وراجع الجرعات.',en:'Avoid driving if sleepy; review doses.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-montelukast-escitalopram', ingredientsA:['montelukast'], ingredientsB:['escitalopram','clomipramine'], severity:'moderate',
  effect:{ar:'مونتيلوكاست + مضادات اكتئاب: يقظة لأعراض نفسية',en:'Montelukast + Antidepressants: Neuropsychiatric Vigilance'},
  mechanism:{ar:'مونتيلوكاست مرتبط بأعراض عصبية نفسية تستدعي متابعة مع تاريخ اكتئاب.',en:'Montelukast linked to neuropsychiatric events; monitor with depression history.'},
  management:{ar:'أبلغ الطبيب عند تغير مزاج أو أفكار إيذاء نفس.',en:'Report mood change/self-harm thoughts promptly.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب عند ظهورها.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate if present.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 // --- Batch 2026-12-16c: oncology/immunity, HIV/TB, epilepsy inducers, rare ---
 { id:'pair-methotrexate-cotrimoxazole', ingredientsA:['methotrexate'], ingredientsB:['co-trimoxazole'], severity:'severe',
  effect:{ar:'ميثوتركسات + كوتريموكسازول: تثبيط نخاع ونقص خلايا دم خطير',en:'Methotrexate + Co-trimoxazole: Severe Myelosuppression'},
  mechanism:{ar:'كلاهما مضاد للفولات، وتريميثوبريم يقلل إخراج الميثوتركسات فيتراكم.',en:'Both antifolate; trimethoprim reduces methotrexate clearance.'},
  management:{ar:'تجنب الجمع إلا بإشراف تخصصي مع صورة دم ووظائف كلى؛ اطلب رعاية عند حرارة أو قرح فم أو نزيف.',en:'Avoid unless specialist-supervised with CBC/renal monitoring; seek care for fever, mouth ulcers, bleeding.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-methotrexate-nsaid', ingredientsA:['methotrexate'], ingredientsB:['nsaids'], severity:'severe',
  effect:{ar:'ميثوتركسات + مسكنات NSAIDs: سمية ميثوتركسات وكلى ونخاع',en:'Methotrexate + NSAIDs: Methotrexate Toxicity, Renal and Marrow Injury'},
  mechanism:{ar:'NSAIDs تقلل إفراز الميثوتركسات كلوياً وترفع مستواه الحر.',en:'NSAIDs reduce renal methotrexate excretion and raise free levels.'},
  management:{ar:'تجنب NSAIDs خاصة جرعات ميثوتركسات العالية أو ضعف الكلى؛ استخدم بديل ألم بقرار طبي.',en:'Avoid NSAIDs especially high-dose methotrexate/renal impairment; use prescriber-chosen alternative.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-methotrexate-ppi', ingredientsA:['methotrexate'], ingredientsB:['omeprazole','esomeprazole','pantoprazole'], severity:'moderate',
  effect:{ar:'ميثوتركسات + أدوية حموضة PPI: تأخر إخراج الميثوتركسات وسمية',en:'Methotrexate + PPIs: Delayed Elimination and Toxicity'},
  mechanism:{ar:'PPI قد تؤخر إخراج الميثوتركسات خاصة الجرعات العالية.',en:'PPIs may delay methotrexate elimination, notably high dose.'},
  management:{ar:'أبلغ فريق الأورام/الروماتيزم قبل بدء أو إيقاف PPI وراقب صورة الدم والكلى.',en:'Inform oncology/rheumatology before PPI start/stop; monitor CBC/renal.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-xanthine-thiopurine', ingredientsA:['allopurinol','febuxostat'], ingredientsB:['azathioprine','mercaptopurine'], severity:'severe',
  effect:{ar:'ألوبيورينول/فيبوكسوستات + آزاثيوبرين/ميركابتوبيورين: تثبيط نخاع مهدد للحياة',en:'Allopurinol/Febuxostat + Azathioprine/Mercaptopurine: Life-Threatening Myelosuppression'},
  mechanism:{ar:'تثبيط زانثين أوكسيداز يمنع تكسير الثيوبيورين فيتراكم لدرجات سمية.',en:'Xanthine-oxidase inhibition blocks thiopurine breakdown causing toxic accumulation.'},
  management:{ar:'لا يجمع إلا بخفض كبير مخطط لجرعة الثيوبيورين وإشراف تخصصي وصورة دم متكررة.',en:'Only with planned major thiopurine dose reduction, specialist supervision, frequent CBC.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-calcineurin-macrolide', ingredientsA:['cyclosporine','tacrolimus'], ingredientsB:['clarithromycin','erythromycin'], severity:'severe',
  effect:{ar:'سيكلوسبورين/تاكروليمس + كلاريثرومايسين/إريثرومايسين: سمية كلى وأعصاب',en:'Cyclosporine/Tacrolimus + Clarithromycin/Erythromycin: Nephro/Neurotoxicity'},
  mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى مثبط المناعة بشدة.',en:'CYP3A4 inhibition sharply raises calcineurin-inhibitor levels.'},
  management:{ar:'راجع فريق الزرع/المناعة قبل المضاد لبديل أو خفض جرعة وقياس مستوى دواء وكرياتينين.',en:'Transplant/immunology review for alternative or dose cut, drug level, creatinine.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-calcineurin-rifampin', ingredientsA:['cyclosporine','tacrolimus','sirolimus','everolimus'], ingredientsB:['rifampin','rifabutin'], severity:'severe',
  effect:{ar:'مثبطات مناعة + ريفامبين: هبوط المستوى وخطر رفض العضو المزروع',en:'Immunosuppressants + Rifampin: Subtherapeutic Levels and Graft Rejection Risk'},
  mechanism:{ar:'ريفامبين محفز قوي CYP3A4/P-gp يسرع تكسير مثبطات المناعة.',en:'Rifampin strongly induces CYP3A4/P-gp, accelerating immunosuppressant clearance.'},
  management:{ar:'لا يبدأ أو يوقف ريفامبين دون فريق الزرع وقياس مستويات متكرر أثناء وبعد العلاج.',en:'Never start/stop rifampin without transplant team and repeated levels during/after.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-calcineurin-azole', ingredientsA:['cyclosporine','tacrolimus','sirolimus','everolimus'], ingredientsB:['fluconazole','itraconazole','voriconazole','posaconazole'], severity:'severe',
  effect:{ar:'مثبطات مناعة + مضادات فطريات آزول: سمية كلى وأعصاب',en:'Immunosuppressants + Azole Antifungals: Nephro/Neurotoxicity'},
  mechanism:{ar:'الآزولات تثبط CYP3A4 فترفع مستوى مثبط المناعة.',en:'Azoles inhibit CYP3A4 raising immunosuppressant levels.'},
  management:{ar:'خفض جرعة مخطط وقياس مستوى وكرياتينين بإشراف تخصصي.',en:'Planned dose reduction, level and creatinine monitoring by specialist.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tamoxifen-cyp2d6', ingredientsA:['tamoxifen'], ingredientsB:['paroxetine','fluoxetine','bupropion'], severity:'moderate',
  effect:{ar:'تاموكسيفين + باروكسيتين/فلوكسيتين/بوبروبيون: ضعف تحويله لصورته الفعالة',en:'Tamoxifen + Paroxetine/Fluoxetine/Bupropion: Reduced Active Metabolite'},
  mechanism:{ar:'تثبيط CYP2D6 يقلل تكوين إندوكسيفين الفعال ضد سرطان الثدي.',en:'CYP2D6 inhibition reduces formation of active endoxifen.'},
  management:{ar:'راجع طبيب الأورام لبديل مضاد اكتئاب أضعف تثبيطاً ولا توقف أياً منهما فجأة.',en:'Oncology review for weaker-inhibitor antidepressant; do not stop abruptly.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-imatinib-inducer', ingredientsA:['imatinib','dasatinib','nilotinib'], ingredientsB:['rifampin','carbamazepine','phenytoin','phenobarbital'], severity:'severe',
  effect:{ar:'أدوية سرطان موجهة + محفزات إنزيمات: فقدان الفاعلية وانتكاس المرض',en:'Targeted Cancer Drugs + Enzyme Inducers: Loss of Efficacy/Relapse'},
  mechanism:{ar:'تحفيز CYP3A4 يخفض مستوى الدواء الموجه دون العلاجي.',en:'CYP3A4 induction lowers targeted-drug exposure below therapeutic.'},
  management:{ar:'تجنب المحفزات وراجع طبيب الأورام لبديل ومتابعة استجابة المرض.',en:'Avoid inducers; oncology alternative and disease-response monitoring.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluoropyrimidine-warfarin', ingredientsA:['fluorouracil','capecitabine'], ingredientsB:['warfarin'], severity:'severe',
  effect:{ar:'فلورويوراسيل/كابيسيتابين + وارفارين: ارتفاع INR ونزيف خطير',en:'Fluorouracil/Capecitabine + Warfarin: Raised INR and Major Bleeding'},
  mechanism:{ar:'يقل تكسير الوارفارين وتتأثر عوامل التجلط أثناء العلاج الكيميائي.',en:'Reduced warfarin clearance and clotting-factor effects during chemotherapy.'},
  management:{ar:'متابعة INR متقاربة جداً بقرار طبيب الأورام وعلامات نزيف.',en:'Very close INR monitoring by oncology; watch bleeding.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cyclophosphamide-allopurinol', ingredientsA:['cyclophosphamide'], ingredientsB:['allopurinol'], severity:'moderate',
  effect:{ar:'سيكلوفوسفاميد + ألوبيورينول: زيادة تثبيط النخاع',en:'Cyclophosphamide + Allopurinol: Increased Myelosuppression'},
  mechanism:{ar:'ألوبيورينول قد يزيد سمية نخاع السيكلوفوسفاميد.',en:'Allopurinol may increase cyclophosphamide marrow toxicity.'},
  management:{ar:'صورة دم متقاربة بإشراف الأورام عند الجمع.',en:'Close CBC monitoring under oncology if combined.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-mycophenolate-rifampin', ingredientsA:['mycophenolate'], ingredientsB:['rifampin'], severity:'severe',
  effect:{ar:'ميكوفينولات + ريفامبين: هبوط التعرض وخطر رفض',en:'Mycophenolate + Rifampin: Reduced Exposure and Rejection Risk'},
  mechanism:{ar:'ريفامبين يقلل إعادة تدوير الميكوفينولات المعوي الكبدي.',en:'Rifampin reduces enterohepatic recirculation of mycophenolate.'},
  management:{ar:'فريق الزرع فقط مع متابعة سريرية ومستويات عند الحاجة.',en:'Transplant team only with clinical/level monitoring.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-rifampin-warfarin', ingredientsA:['rifampin','rifabutin'], ingredientsB:['warfarin'], severity:'severe',
  effect:{ar:'ريفامبين + وارفارين: هبوط INR وخطر جلطات',en:'Rifampin + Warfarin: Falling INR and Clotting Risk'},
  mechanism:{ar:'تحفيز إنزيمات الكبد يسرع تكسير الوارفارين فيضعف السيولة.',en:'Hepatic enzyme induction accelerates warfarin clearance.'},
  management:{ar:'متابعة INR متقاربة ورفع جرعة مخطط ثم خفضها بعد إيقاف ريفامبين بقرار طبي.',en:'Close INR, planned dose increase then reduction after rifampin stops, prescriber-led.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-rifampin-contraceptive', ingredientsA:['rifampin','rifabutin'], ingredientsB:['birth_control'], severity:'severe',
  effect:{ar:'ريفامبين + حبوب منع الحمل: فشل منع الحمل وحمل غير مخطط',en:'Rifampin + Oral Contraceptives: Contraceptive Failure'},
  mechanism:{ar:'تحفيز تكسير هرمونات منع الحمل يخفض مستواها.',en:'Induced hormone metabolism lowers contraceptive levels.'},
  management:{ar:'استخدمي وسيلة غير هرمونية إضافية أثناء العلاج وبعده وفق توجيه الطبيب.',en:'Use additional non-hormonal contraception during and after per prescriber.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-rifampin-apixaban', ingredientsA:['rifampin','carbamazepine','phenytoin'], ingredientsB:['apixaban','rivaroxaban','dabigatran'], severity:'severe',
  effect:{ar:'محفزات قوية + مضادات تجلط حديثة: هبوط الحماية وجلطات',en:'Strong Inducers + DOACs: Loss of Anticoagulation and Clots'},
  mechanism:{ar:'تحفيز CYP3A4/P-gp يخفض مستوى مضاد التجلط.',en:'CYP3A4/P-gp induction lowers DOAC exposure.'},
  management:{ar:'تجنب الجمع وراجع الطبيب لبديل سيولة ومتابعة.',en:'Avoid combination; prescriber alternative anticoagulation.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-isoniazid-phenytoin', ingredientsA:['isoniazid'], ingredientsB:['phenytoin','carbamazepine'], severity:'severe',
  effect:{ar:'أيزونيازيد + فينيتوين/كاربامازيبين: تسمم عصبي وترنح',en:'Isoniazid + Phenytoin/Carbamazepine: Neurotoxicity and Ataxia'},
  mechanism:{ar:'أيزونيازيد يثبط تكسير أدوية الصرع فيرتفع مستواها.',en:'Isoniazid inhibits antiepileptic metabolism raising levels.'},
  management:{ar:'قياس مستوى دواء ومراقبة ترنح ونعاس ورأرأة، وضبط جرعة بقرار طبي.',en:'Drug levels, watch ataxia/sedation/nystagmus, prescriber dose adjustment.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-isoniazid-paracetamol', ingredientsA:['isoniazid'], ingredientsB:['paracetamol'], severity:'moderate',
  effect:{ar:'أيزونيازيد + باراسيتامول: زيادة خطر إصابة الكبد',en:'Isoniazid + Paracetamol: Increased Liver Injury Risk'},
  mechanism:{ar:'كلاهما قد يجهد الكبد، والخطر يزيد مع جرعات عالية أو كحول.',en:'Both can stress liver; risk rises with high dose/alcohol.'},
  management:{ar:'أقل جرعة باراسيتامول فعالة، تجنب الكحول، ومتابعة إنزيمات كبد عند أعراض.',en:'Lowest effective paracetamol, avoid alcohol, LFTs if symptoms.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-isoniazid-alcohol', ingredientsA:['isoniazid'], ingredientsB:['alcohol'], severity:'severe',
  effect:{ar:'أيزونيازيد + الكحول: التهاب كبد واعتلال أعصاب',en:'Isoniazid + Alcohol: Hepatitis and Peripheral Neuropathy'},
  mechanism:{ar:'الكحول يزيد سمية الكبد والأعصاب مع أيزونيازيد.',en:'Alcohol adds hepatic and neuropathic toxicity.'},
  management:{ar:'تجنب الكحول تماماً أثناء علاج السل وتناول بيريدوكسين إن وصفه الطبيب.',en:'Avoid alcohol during TB therapy; pyridoxine if prescribed.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-dolutegravir-minerals', ingredientsA:['dolutegravir','bictegravir','raltegravir'], ingredientsB:['iron','calcium_antacids','dairy'], severity:'moderate',
  effect:{ar:'أدوية HIV مثبطة إنتيجريز + حديد/كالسيوم/ألبان: ضعف الامتصاص وفشل علاج HIV',en:'Integrase Inhibitors + Iron/Calcium/Dairy: Reduced Absorption/HIV Failure'},
  mechanism:{ar:'المعادن ترتبط بالدواء في الأمعاء فتقلل امتصاصه.',en:'Metal cations chelate drug in gut reducing absorption.'},
  management:{ar:'افصل بمواعيد محددة حسب الدواء والطعام وفق فريق HIV، ولا تفوت جرعات.',en:'Separate by drug-specific timing with food per HIV team; do not miss doses.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.liverpool_hiv },
 { id:'pair-ritonavir-statin', ingredientsA:['ritonavir','cobicistat'], ingredientsB:['rosuvastatin','simvastatin','atorvastatin'], severity:'severe',
  effect:{ar:'ريتونافير/كوبيسيستات + ستاتينات: تلف عضلات وانحلالها',en:'Ritonavir/Cobicistat + Statins: Myopathy/Rhabdomyolysis'},
  mechanism:{ar:'تثبيط CYP3A4 القوي يرفع مستوى الستاتين بشدة.',en:'Potent CYP3A4 inhibition markedly raises statin exposure.'},
  management:{ar:'راجع فريق HIV لستاتين وجرعة آمنة أو إيقاف مؤقت بقرار طبي.',en:'HIV team for safe statin/dose or prescriber hold.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.liverpool_hiv },
 { id:'pair-atazanavir-ppi', ingredientsA:['atazanavir'], ingredientsB:['omeprazole','esomeprazole','pantoprazole'], severity:'severe',
  effect:{ar:'أتازانافير + أدوية حموضة PPI: فشل امتصاص وفشل علاج HIV',en:'Atazanavir + PPIs: Absorption Failure/HIV Treatment Failure'},
  mechanism:{ar:'أتازانافير يحتاج حموضة معدة للذوبان والامتصاص.',en:'Atazanavir needs gastric acid for dissolution/absorption.'},
  management:{ar:'تجنب PPI أو التزم بحدود جرعة وتوقيت فريق HIV فقط.',en:'Avoid PPI or strict HIV-team dose/timing limits only.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.liverpool_hiv },
 { id:'pair-tenofovir-nephrotoxic', ingredientsA:['tenofovir'], ingredientsB:['nsaids','vancomycin','gentamicin','amikacin'], severity:'severe',
  effect:{ar:'تينوفوفير + أدوية مجهدة للكلى: قصور كلوي',en:'Tenofovir + Nephrotoxic Drugs: Renal Failure Risk'},
  mechanism:{ar:'سمية أنابيب كلى إضافية خاصة مع جفاف أو ضعف كلى سابق.',en:'Additive renal tubular toxicity, especially dehydration/prior CKD.'},
  management:{ar:'متابعة كرياتينين وفوسفات وبول، وترطيب، وبديل ألم بقرار طبي.',en:'Monitor creatinine/phosphate/urine, hydrate, prescriber pain alternative.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.liverpool_hiv },
 { id:'pair-pyrazinamide-gout', ingredientsA:['pyrazinamide'], ingredientsB:['allopurinol','febuxostat'], severity:'moderate',
  effect:{ar:'بيرازيناميد يعاكس أدوية النقرس ويرفع حمض اليوريك ونوبات نقرس',en:'Pyrazinamide Antagonizes Gout Drugs, Raises Uric Acid/Gout Flares'},
  mechanism:{ar:'يقلل إخراج اليوريك كلوياً أثناء علاج السل.',en:'Reduces renal urate excretion during TB therapy.'},
  management:{ar:'أبلغ طبيب السل عند ألم مفصل، ولا توقف علاج السل أو النقرس من نفسك.',en:'Report joint pain; do not stop TB/gout therapy yourself.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-bedaquiline-rifampin-qt', ingredientsA:['bedaquiline'], ingredientsB:['rifampin','moxifloxacin','clofazimine','escitalopram'], severity:'severe',
  effect:{ar:'بيداكويلين + ريفامبين أو أدوية QT: فشل علاج سل أو اضطراب نظم',en:'Bedaquiline + Rifampin/QT Drugs: TB Failure or Arrhythmia'},
  mechanism:{ar:'ريفامبين يخفض مستوى بيداكويلين، وأدوية QT تجمع إطالة QT.',en:'Rifampin lowers bedaquiline; QT drugs add QT prolongation.'},
  management:{ar:'برنامج سل متخصص فقط مع رسم قلب وبوتاسيوم ومغنيسيوم.',en:'Specialist TB program only with ECG/electrolytes.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.who_tb_hiv },
 { id:'pair-enzyme-inducer-contraceptive', ingredientsA:['carbamazepine','phenytoin','phenobarbital','primidone','topiramate'], ingredientsB:['birth_control'], severity:'severe',
  effect:{ar:'أدوية صرع محفزة للإنزيمات + حبوب منع الحمل: فشل منع الحمل',en:'Enzyme-Inducing Antiepileptics + Oral Contraceptives: Contraceptive Failure'},
  mechanism:{ar:'تحفيز تكسير الهرمونات يخفض مستوى منع الحمل.',en:'Induced hormone metabolism lowers contraceptive exposure.'},
  management:{ar:'وسيلة منع حمل غير متأثرة أو إضافية بقرار طبيب أعصاب ونساء.',en:'Unaffected/additional contraception per neurology/gynecology.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-carbamazepine-macrolide', ingredientsA:['carbamazepine'], ingredientsB:['clarithromycin','erythromycin'], severity:'severe',
  effect:{ar:'كاربامازيبين + كلاريثرومايسين/إريثرومايسين: تسمم وترنح ونعاس',en:'Carbamazepine + Clarithromycin/Erythromycin: Toxicity, Ataxia, Sedation'},
  mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى الكاربامازيبين.',en:'CYP3A4 inhibition raises carbamazepine levels.'},
  management:{ar:'مضاد بديل مثل أزيثرومايسين غالباً بقرار طبي، وقياس مستوى عند أعراض.',en:'Alternative antibiotic often azithromycin by prescriber; level if symptoms.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-valproate-lamotrigine', ingredientsA:['valproate','valproic-acid'], ingredientsB:['lamotrigine'], severity:'severe',
  effect:{ar:'فالبروات + لاموتريجين: طفح خطير وسمية لاموتريجين',en:'Valproate + Lamotrigine: Serious Rash/Lamotrigine Toxicity'},
  mechanism:{ar:'فالبروات يثبط تكسير لاموتريجين فيضاعف مستواه تقريباً.',en:'Valproate inhibits lamotrigine clearance roughly doubling levels.'},
  management:{ar:'جرعة لاموتريجين أبطأ وأقل ومتابعة جلد؛ اطلب رعاية فورية عند طفح أو تقرح.',en:'Slower lower lamotrigine titration, skin monitoring; urgent care for rash/blistering.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-phenytoin-warfarin', ingredientsA:['phenytoin'], ingredientsB:['warfarin'], severity:'severe',
  effect:{ar:'فينيتوين + وارفارين: تقلب INR نزيف أو جلطات',en:'Phenytoin + Warfarin: INR Swings, Bleeding or Clots'},
  mechanism:{ar:'تفاعل ثنائي الاتجاه على البروتينات والإنزيمات يجعل INR غير متوقع.',en:'Bidirectional protein/enzyme interaction makes INR unpredictable.'},
  management:{ar:'متابعة INR ومستوى فينيتوين متقاربة عند بدء أو إيقاف أي منهما.',en:'Close INR and phenytoin levels on starting/stopping either.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-phenytoin-azole-ppi', ingredientsA:['phenytoin'], ingredientsB:['fluconazole','voriconazole','omeprazole','esomeprazole'], severity:'moderate',
  effect:{ar:'فينيتوين + فلوكونازول/أوميبرازول: تسمم فينيتوين',en:'Phenytoin + Fluconazole/Omeprazole: Phenytoin Toxicity'},
  mechanism:{ar:'تثبيط CYP2C9/2C19 يقلل تكسير الفينيتوين.',en:'CYP2C9/2C19 inhibition reduces phenytoin clearance.'},
  management:{ar:'قياس مستوى ومراقبة ترنح ورأرأة ونعاس وضبط جرعة طبياً.',en:'Levels, watch ataxia/nystagmus/sedation, prescriber adjustment.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-inducer-levothyroxine', ingredientsA:['carbamazepine','phenytoin','phenobarbital','rifampin'], ingredientsB:['levothyroxine'], severity:'moderate',
  effect:{ar:'محفزات إنزيمات + ليفوثيروكسين: قصور غدة وحاجة لجرعة أعلى',en:'Enzyme Inducers + Levothyroxine: Hypothyroidism/Higher Dose Need'},
  mechanism:{ar:'تسريع تكسير هرمون الغدة يرفع TSH.',en:'Accelerated thyroid hormone clearance raises TSH.'},
  management:{ar:'متابعة TSH بعد بدء أو إيقاف المحفز وضبط جرعة الغدة طبياً.',en:'TSH after inducer start/stop; prescriber thyroid adjustment.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-topiramate-valproate', ingredientsA:['topiramate'], ingredientsB:['valproate','valproic-acid'], severity:'severe',
  effect:{ar:'توبيرامات + فالبروات: ارتفاع أمونيا وتشوش/غيبوبة',en:'Topiramate + Valproate: Hyperammonemia and Encephalopathy'},
  mechanism:{ar:'اضطراب دورة اليوريا قد يرفع الأمونيا حتى مع كبد طبيعي.',en:'Urea-cycle disruption may raise ammonia despite normal liver tests.'},
  management:{ar:'اطلب رعاية عند خمول أو قيء أو تشوش، وقياس أمونيا بقرار طبي.',en:'Seek care for lethargy/vomiting/confusion; ammonia testing medically.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-lacosamide-bisoprolol', ingredientsA:['lacosamide'], ingredientsB:['bisoprolol','clomipramine'], severity:'moderate',
  effect:{ar:'لاكوساميد + بيسوبرولول/كلوميبرامين: بطء نبض وحصار توصيل قلب',en:'Lacosamide + Bisoprolol/Clomipramine: Bradycardia/Conduction Block'},
  mechanism:{ar:'أثر إضافي على توصيل القلب PR.',en:'Additive PR-interval/conduction effects.'},
  management:{ar:'رسم قلب ونبض عند بدء أو زيادة جرعة خاصة مرضى قلب.',en:'ECG/pulse on initiation/dose increase, especially cardiac patients.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-lithium-nsaid', ingredientsA:['lithium'], ingredientsB:['nsaids'], severity:'severe',
  effect:{ar:'ليثيوم + مسكنات NSAIDs: تسمم ليثيوم رعشة وتشوش وكلى',en:'Lithium + NSAIDs: Lithium Toxicity, Tremor, Confusion, Renal Injury'},
  mechanism:{ar:'NSAIDs تقلل إخراج الليثيوم كلوياً فيرتفع مستواه.',en:'NSAIDs reduce renal lithium excretion raising levels.'},
  management:{ar:'تجنب NSAIDs أو قياس ليثيوم وكرياتينين متقارب بقرار نفسي؛ رعاية عند رعشة شديدة/تشوش.',en:'Avoid NSAIDs or close lithium/creatinine by psychiatry; care for severe tremor/confusion.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-lithium-arb-thiazide', ingredientsA:['lithium'], ingredientsB:['arb','valsartan','hydrochlorothiazide'], severity:'severe',
  effect:{ar:'ليثيوم + ARB/ثيازيد: تسمم ليثيوم',en:'Lithium + ARB/Thiazide: Lithium Toxicity'},
  mechanism:{ar:'تقليل إخراج الليثيوم وزيادة إعادة امتصاصه مع نقص صوديوم/حجم.',en:'Reduced lithium excretion and increased reabsorption with sodium/volume loss.'},
  management:{ar:'قياس ليثيوم وكرياتينين وصوديوم عند بدء أو تغيير جرعة وترطيب ثابت.',en:'Lithium/creatinine/sodium on start/dose change; consistent hydration/salt.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-digoxin-macrolide-amiodarone', ingredientsA:['digoxin'], ingredientsB:['clarithromycin','erythromycin','amiodarone','verapamil'], severity:'severe',
  effect:{ar:'ديجوكسين + كلاريثرومايسين/أميودارون/فيراباميل: تسمم قلب وغثيان واضطراب نظم',en:'Digoxin + Clarithromycin/Amiodarone/Verapamil: Cardiac Toxicity/Arrhythmia'},
  mechanism:{ar:'تقليل إخراج الديجوكسين وP-gp يرفع مستواه.',en:'Reduced digoxin/P-gp clearance raises levels.'},
  management:{ar:'خفض جرعة مخطط وقياس مستوى وبوتاسيوم وكرياتينين ورسم قلب.',en:'Planned dose reduction, level/potassium/creatinine/ECG.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-theophylline-ciprofloxacin', ingredientsA:['theophylline'], ingredientsB:['ciprofloxacin'], severity:'severe',
  effect:{ar:'ثيوفيلين + سيبروفلوكساسين: تشنجات واضطراب نظم قلب',en:'Theophylline + Ciprofloxacin: Seizures and Arrhythmia'},
  mechanism:{ar:'سيبروفلوكساسين يثبط CYP1A2 فيرفع مستوى الثيوفيلين.',en:'Ciprofloxacin inhibits CYP1A2 raising theophylline levels.'},
  management:{ar:'مضاد بديل أو خفض جرعة وقياس مستوى بقرار طبي.',en:'Alternative antibiotic or dose reduction/level by prescriber.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-colchicine-macrolide', ingredientsA:['colchicine'], ingredientsB:['clarithromycin','erythromycin','cyclosporine'], severity:'severe',
  effect:{ar:'كولشيسين + كلاريثرومايسين/سيكلوسبورين: سمية قاتلة نخاع وعضلات وكلى',en:'Colchicine + Clarithromycin/Cyclosporine: Fatal Marrow/Muscle/Renal Toxicity'},
  mechanism:{ar:'تثبيط CYP3A4/P-gp يرفع الكولشيسين بشدة خاصة ضعف كلى/كبد.',en:'CYP3A4/P-gp inhibition sharply raises colchicine, especially renal/hepatic impairment.'},
  management:{ar:'تجنب الجمع خاصة ضعف كلى أو كبد وراجع الطبيب فوراً لبديل نقرس/مضاد.',en:'Avoid especially renal/hepatic impairment; urgent prescriber alternative.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-pde5-nitrate', ingredientsA:['sildenafil','tadalafil','vardenafil'], ingredientsB:['nitroglycerin','isosorbide-mononitrate','isosorbide-dinitrate'], severity:'severe',
  effect:{ar:'أدوية ضعف انتصاب + نترات القلب: هبوط ضغط مهدد للحياة',en:'PDE5 Inhibitors + Nitrates: Life-Threatening Hypotension'},
  mechanism:{ar:'توسع أوعية مضاعف عبر مسار أكسيد النيتريك.',en:'Additive nitric-oxide vasodilation.'},
  management:{ar:'ممنوع الجمع؛ أخبر الإسعاف بآخر جرعة عند ألم صدر ولا تأخذ نترات من نفسك.',en:'Never combine; tell emergency team last dose in chest pain, do not self-take nitrate.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tramadol-serotonergic', ingredientsA:['tramadol'], ingredientsB:['escitalopram','clomipramine','linezolid'], severity:'severe',
  effect:{ar:'ترامادول + مضادات اكتئاب/لينيزوليد: متلازمة سيروتونين وتشنجات',en:'Tramadol + Antidepressants/Linezolid: Serotonin Syndrome and Seizures'},
  mechanism:{ar:'زيادة سيروتونين وخفض عتبة التشنج معاً.',en:'Serotonin excess plus lowered seizure threshold.'},
  management:{ar:'تجنب الجمع أو إشراف طبي؛ رعاية فورية عند هياج وحرارة وتصلب عضلات ورعشة.',en:'Avoid or medical supervision; urgent care for agitation, fever, rigidity, tremor.'},
  nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية المرافقة وراقب الأعراض المذكورة وأبلغ الطبيب فوراً عند ظهورها، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing Note: Document co-medications, monitor listed symptoms, escalate promptly; do not stop chronic therapy yourself.'},
  source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-bisoprolol-verapamil', ingredientsA:['bisoprolol'], ingredientsB:['verapamil'], severity:'severe', effect:{ar:'بيسوبرولول + فيراباميل: بطء قلب وحصار توصيل',en:'Bisoprolol + Verapamil: Bradycardia/Heart Block'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ace-arb-dual', ingredientsA:['enalapril'], ingredientsB:['arb', 'valsartan'], severity:'severe', effect:{ar:'مثبط ACE + ARB: قصور كلى وارتفاع بوتاسيوم',en:'ACE + ARB: Renal Failure/Hyperkalemia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-spironolactone-ace-arb', ingredientsA:['spironolactone'], ingredientsB:['enalapril', 'arb', 'valsartan'], severity:'severe', effect:{ar:'سبيرونولاكتون + ACE/ARB: ارتفاع بوتاسيوم خطير',en:'Spironolactone + ACE/ARB: Dangerous Hyperkalemia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amiodarone-warfarin', ingredientsA:['amiodarone'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'أميودارون + وارفارين: ارتفاع INR ونزيف',en:'Amiodarone + Warfarin: Raised INR/Bleeding'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amiodarone-simvastatin', ingredientsA:['amiodarone'], ingredientsB:['simvastatin'], severity:'moderate', effect:{ar:'أميودارون + سيمفاستاتين: تلف عضلات',en:'Amiodarone + Simvastatin: Myopathy'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-verapamil-simvastatin', ingredientsA:['verapamil'], ingredientsB:['simvastatin'], severity:'moderate', effect:{ar:'فيراباميل + سيمفاستاتين: تلف عضلات',en:'Verapamil + Simvastatin: Myopathy'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-gemfibrozil-statin', ingredientsA:['gemfibrozil'], ingredientsB:['statins'], severity:'severe', effect:{ar:'جمفيبروزيل + ستاتين: انحلال عضلات',en:'Gemfibrozil + Statin: Rhabdomyolysis'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluconazole-warfarin', ingredientsA:['fluconazole'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'فلوكونازول + وارفارين: نزيف',en:'Fluconazole + Warfarin: Bleeding'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluconazole-sulfonylurea', ingredientsA:['fluconazole'], ingredientsB:['glimepiride'], severity:'severe', effect:{ar:'فلوكونازول + جليميبيريد: هبوط سكر شديد',en:'Fluconazole + Glimepiride: Severe Hypoglycemia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ssri-triptan', ingredientsA:['ssri'], ingredientsB:['sumatriptan'], severity:'moderate', effect:{ar:'SSRI + سوماتريبتان: متلازمة سيروتونين',en:'SSRI + Sumatriptan: Serotonin Syndrome'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-isotretinoin-tetracycline', ingredientsA:['isotretinoin'], ingredientsB:['doxycycline'], severity:'severe', effect:{ar:'أيزوتريتينوين + دوكسيسيكلين: ارتفاع ضغط داخل الجمجمة',en:'Isotretinoin + Doxycycline: Intracranial Hypertension'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-valproate-carbapenem', ingredientsA:['valproate'], ingredientsB:['meropenem'], severity:'severe', effect:{ar:'فالبروات + ميروبينيم: هبوط فالبروات ونوبات',en:'Valproate + Meropenem: Seizures'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-lamotrigine-contraceptive', ingredientsA:['lamotrigine'], ingredientsB:['birth_control'], severity:'moderate', effect:{ar:'حبوب منع الحمل تخفض لاموتريجين: نوبات',en:'Contraceptives Lower Lamotrigine: Seizures'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sildenafil-tamsulosin', ingredientsA:['sildenafil', 'tadalafil'], ingredientsB:['tamsulosin'], severity:'moderate', effect:{ar:'أدوية PDE5 + تامسولوسين: هبوط ضغط وإغماء',en:'PDE5 + Tamsulosin: Hypotension'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-nsaid-ssri-bleed', ingredientsA:['nsaids'], ingredientsB:['ssri'], severity:'moderate', effect:{ar:'NSAIDs + SSRI: نزيف معدة',en:'NSAIDs + SSRI: GI Bleeding'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-nsaid-steroid-ulcer', ingredientsA:['nsaids'], ingredientsB:['dexamethasone'], severity:'moderate', effect:{ar:'NSAIDs + كورتيزون: قرحة ونزيف',en:'NSAIDs + Steroid: Ulcer/Bleeding'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-furosemide-aminoglycoside', ingredientsA:['furosemide'], ingredientsB:['gentamicin', 'amikacin'], severity:'severe', effect:{ar:'فيوروسيميد + أمينوجليكوزيد: فقدان سمع وقصور كلى',en:'Furosemide + Aminoglycoside: Hearing/Renal Loss'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-vancomycin-furosemide', ingredientsA:['vancomycin'], ingredientsB:['furosemide'], severity:'moderate', effect:{ar:'فانكومايسين + فيوروسيميد: سمية كلى وأذن',en:'Vancomycin + Furosemide: Renal/Ototoxicity'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-acyclovir-nephrotoxic', ingredientsA:['acyclovir'], ingredientsB:['nsaids', 'vancomycin', 'gentamicin'], severity:'moderate', effect:{ar:'أسيكلوفير + أدوية مجهدة للكلى: قصور كلوي',en:'Acyclovir + Nephrotoxics: Renal Failure'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ondansetron-qt', ingredientsA:['ondansetron'], ingredientsB:['escitalopram', 'azithromycin', 'clarithromycin', 'haloperidol'], severity:'moderate', effect:{ar:'أوندانسيترون + أدوية QT: اضطراب نظم',en:'Ondansetron + QT Drugs: Arrhythmia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-haloperidol-qt', ingredientsA:['haloperidol'], ingredientsB:['azithromycin', 'clarithromycin', 'escitalopram', 'moxifloxacin'], severity:'severe', effect:{ar:'هالوبيريدول + أدوية QT: تورساد قاتل',en:'Haloperidol + QT Drugs: Torsades'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-lithium-ace', ingredientsA:['lithium'], ingredientsB:['enalapril'], severity:'severe', effect:{ar:'ليثيوم + مثبط ACE: تسمم ليثيوم',en:'Lithium + ACE: Lithium Toxicity'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-carbamazepine-valproate', ingredientsA:['carbamazepine'], ingredientsB:['valproate'], severity:'moderate', effect:{ar:'كاربامازيبين + فالبروات: تقلب مستويات وسمية',en:'Carbamazepine + Valproate: Level Swings'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-allopurinol-ace', ingredientsA:['allopurinol'], ingredientsB:['enalapril'], severity:'moderate', effect:{ar:'ألوبيورينول + مثبط ACE: حساسية شديدة',en:'Allopurinol + ACE: Severe Hypersensitivity'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-colchicine-statin', ingredientsA:['colchicine'], ingredientsB:['statins'], severity:'moderate', effect:{ar:'كولشيسين + ستاتين: تلف عضلات',en:'Colchicine + Statin: Myopathy'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-methotrexate-alcohol', ingredientsA:['methotrexate'], ingredientsB:['alcohol'], severity:'severe', effect:{ar:'ميثوتركسات + كحول: فشل كبد',en:'Methotrexate + Alcohol: Liver Failure'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-paracetamol-alcohol', ingredientsA:['paracetamol'], ingredientsB:['alcohol'], severity:'moderate', effect:{ar:'باراسيتامول + كحول منتظم: إصابة كبد',en:'Paracetamol + Alcohol: Liver Injury'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clarithromycin-amlodipine-hypotension', ingredientsA:['clarithromycin'], ingredientsB:['amlodipine'], severity:'moderate', effect:{ar:'كلاريثرومايسين + أملوديبين: هبوط ضغط',en:'Clarithromycin + Amlodipine: Hypotension'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluoroquinolone-steroid-tendon', ingredientsA:['ciprofloxacin', 'levofloxacin', 'moxifloxacin'], ingredientsB:['dexamethasone'], severity:'severe', effect:{ar:'فلوروكينولون + كورتيزون: تمزق وتر',en:'Fluoroquinolone + Steroid: Tendon Rupture'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-digoxin-loop-hypokalemia', ingredientsA:['digoxin'], ingredientsB:['furosemide', 'hydrochlorothiazide'], severity:'severe', effect:{ar:'ديجوكسين + مدرات بول: تسمم قلب بنقص بوتاسيوم',en:'Digoxin + Diuretics: Cardiac Toxicity'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-opioid-benzodiazepine', ingredientsA:['morphine', 'oxycodone', 'tramadol', 'codeine'], ingredientsB:['diazepam', 'alprazolam', 'clonazepam', 'lorazepam'], severity:'severe', effect:{ar:'أفيوني + بنزوديازيبين: تثبيط تنفس ووفاة',en:'Opioid + Benzodiazepine: Respiratory Depression/Death'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-gabapentin-opioid', ingredientsA:['gabapentin', 'pregabalin'], ingredientsB:['morphine', 'oxycodone', 'tramadol'], severity:'severe', effect:{ar:'جابابنتين/بريجابالين + أفيوني: تثبيط تنفس',en:'Gabapentinoid + Opioid: Respiratory Depression'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-benzodiazepine-alcohol', ingredientsA:['diazepam', 'alprazolam', 'clonazepam'], ingredientsB:['alcohol'], severity:'severe', effect:{ar:'بنزوديازيبين + كحول: غيبوبة وتثبيط تنفس',en:'Benzodiazepine + Alcohol: Coma'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clozapine-carbamazepine', ingredientsA:['clozapine'], ingredientsB:['carbamazepine'], severity:'severe', effect:{ar:'كلوزابين + كاربامازيبين: ندرة محببات قاتلة',en:'Clozapine + Carbamazepine: Agranulocytosis'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clozapine-ciprofloxacin', ingredientsA:['clozapine'], ingredientsB:['ciprofloxacin', 'fluvoxamine'], severity:'severe', effect:{ar:'كلوزابين + سيبروفلوكساسين: سمية كلوزابين',en:'Clozapine + Ciprofloxacin: Toxicity'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-antipsychotic-anticholinergic', ingredientsA:['haloperidol', 'risperidone', 'olanzapine'], ingredientsB:['benztropine', 'trihexyphenidyl', 'oxybutynin'], severity:'moderate', effect:{ar:'مضاد ذهان + مضاد كولين: هذيان واحتباس بول',en:'Antipsychotic + Anticholinergic: Delirium'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-metoclopramide-antipsychotic', ingredientsA:['metoclopramide'], ingredientsB:['haloperidol', 'risperidone'], severity:'severe', effect:{ar:'ميتوكلوبراميد + مضاد ذهان: أعراض خارج هرمية/متلازمة خبيثة',en:'Metoclopramide + Antipsychotic: EPS/NMS'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-domperidone-qt', ingredientsA:['domperidone'], ingredientsB:['clarithromycin', 'erythromycin', 'escitalopram', 'haloperidol'], severity:'severe', effect:{ar:'دومبيريدون + أدوية QT: اضطراب نظم قاتل',en:'Domperidone + QT Drugs: Fatal Arrhythmia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-levodopa-antipsychotic', ingredientsA:['levodopa'], ingredientsB:['haloperidol', 'risperidone', 'metoclopramide'], severity:'moderate', effect:{ar:'ليفودوبا + مضاد ذهان: تدهور باركنسون',en:'Levodopa + Antipsychotic: Worsened Parkinsonism'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-levodopa-iron', ingredientsA:['levodopa'], ingredientsB:['iron'], severity:'moderate', effect:{ar:'حديد يخفض امتصاص ليفودوبا',en:'Iron Reduces Levodopa Absorption'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-selegiline-ssri', ingredientsA:['selegiline', 'rasagiline'], ingredientsB:['escitalopram', 'fluoxetine', 'tramadol'], severity:'severe', effect:{ar:'مثبط MAO-B + SSRI: متلازمة سيروتونين',en:'MAO-B Inhibitor + SSRI: Serotonin Syndrome'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sulfonylurea-beta-blocker', ingredientsA:['glimepiride', 'gliclazide'], ingredientsB:['bisoprolol', 'atenolol', 'metoprolol'], severity:'moderate', effect:{ar:'سلفونيل يوريا + حاصر بيتا: إخفاء أعراض هبوط السكر',en:'Sulfonylurea + Beta-Blocker: Masked Hypoglycemia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sulfonylurea-cotrimoxazole', ingredientsA:['glimepiride', 'gliclazide'], ingredientsB:['co-trimoxazole'], severity:'severe', effect:{ar:'سلفونيل يوريا + كوتريموكسازول: هبوط سكر شديد',en:'Sulfonylurea + Co-trimoxazole: Severe Hypoglycemia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-insulin-beta-blocker', ingredientsA:['insulin-glargine'], ingredientsB:['bisoprolol', 'atenolol'], severity:'moderate', effect:{ar:'أنسولين + حاصر بيتا: إخفاء هبوط السكر',en:'Insulin + Beta-Blocker: Masked Hypoglycemia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-doac-azole', ingredientsA:['apixaban', 'rivaroxaban'], ingredientsB:['fluconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'مضاد تجلط حديث + آزول: نزيف',en:'DOAC + Azole: Bleeding'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-doac-macrolide', ingredientsA:['apixaban', 'rivaroxaban', 'dabigatran'], ingredientsB:['clarithromycin', 'erythromycin'], severity:'severe', effect:{ar:'مضاد تجلط حديث + ماكروليد: نزيف',en:'DOAC + Macrolide: Bleeding'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dabigatran-verapamil', ingredientsA:['dabigatran'], ingredientsB:['verapamil', 'amiodarone'], severity:'moderate', effect:{ar:'دابيجاتران + فيراباميل/أميودارون: نزيف',en:'Dabigatran + Verapamil: Bleeding'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-antiarrhythmic-qt', ingredientsA:['amiodarone', 'sotalol', 'flecainide'], ingredientsB:['escitalopram', 'azithromycin', 'moxifloxacin'], severity:'severe', effect:{ar:'مضاد اضطراب نظم + أدوية QT: تورساد',en:'Antiarrhythmic + QT Drugs: Torsades'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sotalol-diuretic', ingredientsA:['sotalol'], ingredientsB:['furosemide', 'hydrochlorothiazide'], severity:'severe', effect:{ar:'سوتالول + مدر بول: تورساد بنقص بوتاسيوم',en:'Sotalol + Diuretic: Torsades'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-theophylline-beta-agonist', ingredientsA:['theophylline'], ingredientsB:['salbutamol'], severity:'moderate', effect:{ar:'ثيوفيلين + سالبوتامول: اضطراب نظم ونقص بوتاسيوم',en:'Theophylline + Salbutamol: Arrhythmia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-theophylline-macrolide', ingredientsA:['theophylline'], ingredientsB:['clarithromycin', 'erythromycin'], severity:'severe', effect:{ar:'ثيوفيلين + ماكروليد: تسمم ثيوفيلين',en:'Theophylline + Macrolide: Toxicity'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ppi-clopidogrel-esomeprazole', ingredientsA:['esomeprazole'], ingredientsB:['clopidogrel'], severity:'moderate', effect:{ar:'إيزوميبرازول يخفض فاعلية كلوبيدوجريل',en:'Esomeprazole Reduces Clopidogrel Effect'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-antacid-levothyroxine-ppi', ingredientsA:['calcium_antacids'], ingredientsB:['omeprazole', 'pantoprazole'], severity:'moderate', effect:{ar:'مضاد حموضة يخفض امتصاص أدوية المعدة',en:'Antacid Reduces Absorption'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-bisphosphonate-minerals', ingredientsA:['alendronate'], ingredientsB:['calcium_antacids', 'iron', 'dairy'], severity:'moderate', effect:{ar:'معادن تبطل امتصاص أليندرونات',en:'Minerals Block Alendronate Absorption'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-iron-levothyroxine-ppi', ingredientsA:['iron'], ingredientsB:['omeprazole', 'pantoprazole'], severity:'moderate', effect:{ar:'مثبط مضخة يخفض امتصاص الحديد',en:'PPI Reduces Iron Absorption'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-methadone-qt', ingredientsA:['methadone'], ingredientsB:['escitalopram', 'azithromycin', 'haloperidol'], severity:'severe', effect:{ar:'ميثادون + أدوية QT: تورساد',en:'Methadone + QT Drugs: Torsades'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-disulfiram-alcohol', ingredientsA:['disulfiram'], ingredientsB:['alcohol', 'metronidazole'], severity:'severe', effect:{ar:'ديسلفيرام + كحول: تفاعل خطير',en:'Disulfiram + Alcohol: Dangerous Reaction'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-naltrexone-opioid', ingredientsA:['naltrexone'], ingredientsB:['morphine', 'tramadol', 'codeine'], severity:'severe', effect:{ar:'نالتريكسون يبطل الأفيوني وقد يسبب انسحاب',en:'Naltrexone Blocks Opioids/Withdrawal'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-bupropion-seizure', ingredientsA:['bupropion'], ingredientsB:['tramadol', 'clomipramine'], severity:'severe', effect:{ar:'بوبروبيون + ترامادول: تشنجات',en:'Bupropion + Tramadol: Seizures'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-mirtazapine-sedative', ingredientsA:['mirtazapine'], ingredientsB:['diazepam', 'cetirizine', 'pregabalin'], severity:'moderate', effect:{ar:'ميرتازابين + مهدئات: نعاس شديد وسقوط',en:'Mirtazapine + Sedatives: Falls'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-quetiapine-macrolide', ingredientsA:['quetiapine'], ingredientsB:['clarithromycin', 'erythromycin'], severity:'severe', effect:{ar:'كويتيابين + ماكروليد: سمية وهبوط ضغط',en:'Quetiapine + Macrolide: Toxicity'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amlodipine-simvastatin', ingredientsA:['amlodipine'], ingredientsB:['simvastatin'], severity:'moderate', effect:{ar:'أملوديبين يرفع سيمفاستاتين: تلف عضلات',en:'Amlodipine Raises Simvastatin: Myopathy'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-diltiazem-statin', ingredientsA:['diltiazem'], ingredientsB:['simvastatin', 'atorvastatin'], severity:'moderate', effect:{ar:'ديلتيازيم + ستاتين: تلف عضلات',en:'Diltiazem + Statin: Myopathy'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-furosemide-nsaid', ingredientsA:['furosemide'], ingredientsB:['nsaids'], severity:'moderate', effect:{ar:'NSAIDs تضعف فيوروسيميد وتجهد الكلى',en:'NSAIDs Blunt Furosemide/Renal Harm'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ace-diuretic-aki', ingredientsA:['enalapril'], ingredientsB:['furosemide', 'hydrochlorothiazide'], severity:'moderate', effect:{ar:'مثبط ACE + مدر بول: قصور كلى وهبوط ضغط',en:'ACE + Diuretic: AKI/Hypotension'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-spironolactone-cotrimoxazole', ingredientsA:['spironolactone'], ingredientsB:['co-trimoxazole'], severity:'severe', effect:{ar:'سبيرونولاكتون + كوتريموكسازول: بوتاسيوم قاتل',en:'Spironolactone + Co-trimoxazole: Fatal Hyperkalemia'}, mechanism:{ar:'تداخل موثق يغير مستوى الدواء أو يجمع سمية العضو المستهدف.',en:'Documented interaction altering drug levels or adding target-organ toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },

 // --- Batch 2026-12-16c: GI/endocrine/immunity/cardio/diabetes documented pairs ---
 { id:'pair-sucralfate-fluoroquinolone', ingredientsA:['sucralfate'], ingredientsB:['ciprofloxacin', 'levofloxacin', 'moxifloxacin'], severity:'moderate', effect:{ar:'سكرالفات يخفض امتصاص الفلوروكينولونات وفعالية علاج العدوى',en:'Sucralfate Reduces Fluoroquinolone Absorption'}, mechanism:{ar:'السكرالفات يرتبط بالمضاد في الجهاز الهضمي ويمنع امتصاصه.',en:'Sucralfate binds the antibiotic in the gut and prevents absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sucralfate-levothyroxine', ingredientsA:['sucralfate'], ingredientsB:['levothyroxine'], severity:'moderate', effect:{ar:'سكرالفات يخفض امتصاص ليفوثيروكسين وضبط الغدة',en:'Sucralfate Reduces Levothyroxine Absorption'}, mechanism:{ar:'الارتباط داخل الأمعاء يقلل كمية هرمون الغدة الممتصة.',en:'Intestinal binding reduces absorbed thyroid hormone.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cholestyramine-warfarin', ingredientsA:['cholestyramine', 'colesevelam'], ingredientsB:['warfarin'], severity:'moderate', effect:{ar:'عازلات أحماض الصفراء تغير امتصاص الوارفارين وINR',en:'Bile-Acid Sequestrants Alter Warfarin Absorption/INR'}, mechanism:{ar:'ربط الدواء وفيتامين K في الأمعاء قد يغير السيولة صعوداً أو هبوطاً.',en:'Gut binding of drug and vitamin K can shift anticoagulation either way.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-orlistat-levothyroxine', ingredientsA:['orlistat'], ingredientsB:['levothyroxine'], severity:'moderate', effect:{ar:'أورليستات قد يضعف ضبط الغدة مع ليفوثيروكسين',en:'Orlistat May Impair Thyroid Control with Levothyroxine'}, mechanism:{ar:'تقليل امتصاص الدهون والدواء قد يخفض هرمون الغدة الممتص.',en:'Reduced fat/drug absorption can lower absorbed thyroid hormone.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-orlistat-cyclosporine', ingredientsA:['orlistat'], ingredientsB:['cyclosporine'], severity:'severe', effect:{ar:'أورليستات يخفض مستوى سيكلوسبورين وخطر رفض العضو',en:'Orlistat Lowers Cyclosporine and Raises Rejection Risk'}, mechanism:{ar:'تقليل امتصاص السيكلوسبورين الدهني الذوبان يخفض تركيزه العلاجي.',en:'Reduced absorption of lipophilic cyclosporine lowers therapeutic levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cimetidine-theophylline', ingredientsA:['cimetidine'], ingredientsB:['theophylline'], severity:'severe', effect:{ar:'سيميتيدين + ثيوفيلين: تسمم وتشنجات واضطراب نظم',en:'Cimetidine + Theophylline: Toxicity, Seizures, Arrhythmia'}, mechanism:{ar:'السيميتيدين يثبط تكسير الثيوفيلين فيرتفع مستواه.',en:'Cimetidine inhibits theophylline clearance, raising levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ciprofloxacin-tizanidine', ingredientsA:['ciprofloxacin'], ingredientsB:['tizanidine'], severity:'severe', effect:{ar:'سيبروفلوكساسين + تيزانيدين: هبوط ضغط ونعاس شديد',en:'Ciprofloxacin + Tizanidine: Severe Hypotension/Sedation'}, mechanism:{ar:'تثبيط CYP1A2 يرفع التيزانيدين بشدة.',en:'CYP1A2 inhibition sharply raises tizanidine.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluvoxamine-tizanidine', ingredientsA:['fluvoxamine'], ingredientsB:['tizanidine'], severity:'severe', effect:{ar:'فلوفوكسامين + تيزانيدين: هبوط ضغط ونعاس شديد',en:'Fluvoxamine + Tizanidine: Severe Hypotension/Sedation'}, mechanism:{ar:'تثبيط CYP1A2 القوي يرفع التيزانيدين بشدة.',en:'Potent CYP1A2 inhibition sharply raises tizanidine.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-probenecid-methotrexate', ingredientsA:['probenecid'], ingredientsB:['methotrexate'], severity:'severe', effect:{ar:'بروبينيسيد + ميثوتركسات: سمية نخاع وكبد',en:'Probenecid + Methotrexate: Marrow/Liver Toxicity'}, mechanism:{ar:'البروبينيسيد يقلل إخراج الميثوتركسات كلوياً فيرتفع مستواه.',en:'Probenecid reduces renal methotrexate clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-penicillin-methotrexate', ingredientsA:['amoxicillin', 'ampicillin', 'piperacillin'], ingredientsB:['methotrexate'], severity:'severe', effect:{ar:'بنسلينات + ميثوتركسات: سمية نخاع',en:'Penicillins + Methotrexate: Marrow Toxicity'}, mechanism:{ar:'المنافسة على الإخراج الكلوي ترفع الميثوتركسات.',en:'Competition for renal secretion raises methotrexate.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-leflunomide-warfarin', ingredientsA:['leflunomide'], ingredientsB:['warfarin'], severity:'moderate', effect:{ar:'ليفلونوميد قد يرفع سيولة الوارفارين وINR',en:'Leflunomide May Raise Warfarin Effect/INR'}, mechanism:{ar:'تغير تكسير الوارفارين والبروتينات قد يزيد السيولة.',en:'Altered warfarin metabolism/protein binding may increase anticoagulation.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-mycophenolate-antacid', ingredientsA:['mycophenolate'], ingredientsB:['calcium_antacids', 'iron'], severity:'moderate', effect:{ar:'مضادات الحموضة/الحديد تخفض امتصاص ميكوفينولات',en:'Antacids/Iron Reduce Mycophenolate Absorption'}, mechanism:{ar:'الارتباط ورفع pH المعدة يقللان الامتصاص وخطر رفض العضو يرتفع.',en:'Binding and raised gastric pH reduce absorption, raising rejection risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-calcineurin-aminoglycoside', ingredientsA:['cyclosporine', 'tacrolimus'], ingredientsB:['gentamicin', 'amikacin', 'tobramycin'], severity:'severe', effect:{ar:'سيكلوسبورين/تاكروليمس + أمينوجليكوزيد: فشل كلوي',en:'Calcineurin Inhibitor + Aminoglycoside: Renal Failure'}, mechanism:{ar:'سمية كلوية تراكمية من الدواءين.',en:'Additive nephrotoxicity from both drugs.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cyclosporine-nsaid', ingredientsA:['cyclosporine'], ingredientsB:['nsaids'], severity:'severe', effect:{ar:'سيكلوسبورين + NSAIDs: تدهور كلى وارتفاع ضغط وبوتاسيوم',en:'Cyclosporine + NSAIDs: Renal Deterioration/Hyperkalemia'}, mechanism:{ar:'تقليل بروستاجلاندين الكلى مع تضييق أوعيتها بالسيكلوسبورين.',en:'Renal prostaglandin inhibition plus cyclosporine vasoconstriction.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sirolimus-macrolide', ingredientsA:['sirolimus', 'everolimus'], ingredientsB:['clarithromycin', 'erythromycin'], severity:'severe', effect:{ar:'سيروليمس/إيفروليمس + ماكروليد: سمية مناعية وكلى',en:'Sirolimus/Everolimus + Macrolide: Immunosuppressant Toxicity'}, mechanism:{ar:'تثبيط CYP3A4/P-gp يرفع مثبط المناعة بشدة.',en:'CYP3A4/P-gp inhibition sharply raises immunosuppressant levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-everolimus-rifampin', ingredientsA:['everolimus', 'sirolimus'], ingredientsB:['rifampin'], severity:'severe', effect:{ar:'ريفامبين يبطل سيروليمس/إيفروليمس وخطر رفض العضو',en:'Rifampin Nullifies Sirolimus/Everolimus: Rejection Risk'}, mechanism:{ar:'تحفيز CYP3A4/P-gp يخفض مستوى مثبط المناعة بشدة.',en:'CYP3A4/P-gp induction sharply lowers immunosuppressant levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-itraconazole-ppi', ingredientsA:['itraconazole', 'ketoconazole'], ingredientsB:['omeprazole', 'esomeprazole', 'pantoprazole'], severity:'moderate', effect:{ar:'مثبطات مضخة البروتون تخفض امتصاص إيتراكونازول وفشل علاج الفطريات',en:'PPIs Reduce Itraconazole Absorption/Antifungal Failure'}, mechanism:{ar:'إيتراكونازول يحتاج حموضة معدة للذوبان والامتصاص.',en:'Itraconazole needs gastric acid for dissolution/absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-griseofulvin-warfarin', ingredientsA:['griseofulvin'], ingredientsB:['warfarin'], severity:'moderate', effect:{ar:'جريزوفولفين يضعف سيولة الوارفارين وخطر تجلط',en:'Griseofulvin Weakens Warfarin: Clotting Risk'}, mechanism:{ar:'تحفيز تكسير الوارفارين يخفض INR.',en:'Induced warfarin metabolism lowers INR.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amphotericin-aminoglycoside', ingredientsA:['amphotericin-b'], ingredientsB:['gentamicin', 'amikacin', 'tobramycin'], severity:'severe', effect:{ar:'أمفوتريسين ب + أمينوجليكوزيد: فشل كلوي',en:'Amphotericin B + Aminoglycoside: Renal Failure'}, mechanism:{ar:'سمية أنبوبية كلوية تراكمية.',en:'Additive renal tubular toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amphotericin-digoxin', ingredientsA:['amphotericin-b'], ingredientsB:['digoxin'], severity:'severe', effect:{ar:'أمفوتريسين ب + ديجوكسين: اضطراب نظم بنقص بوتاسيوم ومغنيسيوم',en:'Amphotericin B + Digoxin: Arrhythmia from Electrolyte Loss'}, mechanism:{ar:'فقد البوتاسيوم والمغنيسيوم كلوياً يزيد حساسية القلب للديجوكسين.',en:'Renal potassium/magnesium wasting sensitizes heart to digoxin.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-atomoxetine-fluoxetine', ingredientsA:['atomoxetine'], ingredientsB:['fluoxetine', 'paroxetine'], severity:'moderate', effect:{ar:'فلوكسيتين/باروكسيتين يرفع أتوموكسيتين: ضغط ونبض ونعاس',en:'Fluoxetine/Paroxetine Raise Atomoxetine: BP/Pulse Effects'}, mechanism:{ar:'تثبيط CYP2D6 يرفع مستوى الأتوموكسيتين.',en:'CYP2D6 inhibition raises atomoxetine levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-donepezil-oxybutynin', ingredientsA:['donepezil', 'rivastigmine', 'galantamine'], ingredientsB:['oxybutynin', 'benztropine', 'trihexyphenidyl'], severity:'moderate', effect:{ar:'أدوية ألزهايمر + مضادات كولين: إبطال متبادل وهذيان',en:'Cholinesterase Inhibitor + Anticholinergic: Mutual Antagonism/Delirium'}, mechanism:{ar:'تأثيران متعاكسان على الإشارات الكولينية.',en:'Opposing cholinergic effects.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-donepezil-beta-blocker', ingredientsA:['donepezil', 'rivastigmine', 'galantamine'], ingredientsB:['bisoprolol', 'atenolol', 'metoprolol'], severity:'severe', effect:{ar:'دونيبيزيل + حاصر بيتا: بطء قلب وإغماء',en:'Donepezil + Beta-Blocker: Bradycardia/Syncope'}, mechanism:{ar:'زيادة الإشارة المبهمية مع حصر بيتا تبطئ القلب.',en:'Increased vagal tone plus beta-blockade slows heart rate.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-baclofen-sedative', ingredientsA:['baclofen'], ingredientsB:['diazepam', 'pregabalin', 'alcohol', 'morphine', 'tramadol'], severity:'severe', effect:{ar:'باكلوفين + مهدئات/أفيونات: تثبيط تنفس ونعاس شديد',en:'Baclofen + Sedatives/Opioids: Respiratory Depression'}, mechanism:{ar:'تثبيط عصبي مركزي تراكمي.',en:'Additive central nervous system depression.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ivabradine-macrolide', ingredientsA:['ivabradine'], ingredientsB:['clarithromycin', 'erythromycin', 'itraconazole'], severity:'severe', effect:{ar:'إيفابرادين + كلاريثرومايسين/آزول: بطء قلب شديد',en:'Ivabradine + Clarithromycin/Azole: Severe Bradycardia'}, mechanism:{ar:'تثبيط CYP3A4 يرفع الإيفابرادين.',en:'CYP3A4 inhibition raises ivabradine.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ivabradine-verapamil', ingredientsA:['ivabradine'], ingredientsB:['verapamil', 'diltiazem'], severity:'severe', effect:{ar:'إيفابرادين + فيراباميل/ديلتيازيم: بطء قلب',en:'Ivabradine + Verapamil/Diltiazem: Bradycardia'}, mechanism:{ar:'رفع مستوى الإيفابرادين مع إبطاء العقدة الجيبية.',en:'Raised ivabradine plus sinus-node slowing.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ranolazine-macrolide', ingredientsA:['ranolazine'], ingredientsB:['clarithromycin', 'erythromycin', 'itraconazole'], severity:'severe', effect:{ar:'رانولازين + كلاريثرومايسين/آزول: إطالة QT واضطراب نظم',en:'Ranolazine + Clarithromycin/Azole: QT Prolongation'}, mechanism:{ar:'تثبيط CYP3A4 يرفع الرانولازين وتأثيره على QT.',en:'CYP3A4 inhibition raises ranolazine and QT effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-eplerenone-macrolide', ingredientsA:['eplerenone'], ingredientsB:['clarithromycin', 'erythromycin', 'itraconazole'], severity:'severe', effect:{ar:'إبليرينون + كلاريثرومايسين/آزول: بوتاسيوم قاتل',en:'Eplerenone + Clarithromycin/Azole: Fatal Hyperkalemia'}, mechanism:{ar:'تثبيط CYP3A4 يرفع الإبليرينون وحبس البوتاسيوم.',en:'CYP3A4 inhibition raises eplerenone and potassium retention.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aliskiren-ace-arb', ingredientsA:['aliskiren'], ingredientsB:['enalapril', 'ramipril', 'valsartan', 'amlodipine-valsartan'], severity:'severe', effect:{ar:'أليسكيرين + ACE/ARB: فشل كلى وبوتاسيوم وهبوط ضغط',en:'Aliskiren + ACE/ARB: Renal Failure/Hyperkalemia'}, mechanism:{ar:'حصار مزدوج لنظام الرينين-أنجيوتنسين.',en:'Dual renin-angiotensin system blockade.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sacubitril-ace', ingredientsA:['sacubitril-valsartan'], ingredientsB:['enalapril', 'ramipril', 'lisinopril'], severity:'severe', effect:{ar:'ساكوبيتريل + مثبط ACE: وذمة وعائية مهددة للتنفس',en:'Sacubitril + ACE Inhibitor: Life-Threatening Angioedema'}, mechanism:{ar:'تراكم البراديكينين بمنع تكسيره من مسارين.',en:'Bradykinin accumulation from dual breakdown blockade.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-desmopressin-ssri', ingredientsA:['desmopressin'], ingredientsB:['escitalopram', 'fluoxetine', 'sertraline'], severity:'severe', effect:{ar:'ديسموبريسين + SSRI: نقص صوديوم وتشنجات',en:'Desmopressin + SSRI: Hyponatremia/Seizures'}, mechanism:{ar:'احتباس ماء مع إفراز هرمون مضاد للبول غير مناسب.',en:'Water retention plus inappropriate antidiuretic effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-bromocriptine-antipsychotic', ingredientsA:['bromocriptine', 'cabergoline'], ingredientsB:['haloperidol', 'risperidone', 'metoclopramide'], severity:'moderate', effect:{ar:'بروموكريبتين/كابيرجولين + مضاد ذهان: إبطال متبادل',en:'Dopamine Agonist + Antipsychotic: Mutual Antagonism'}, mechanism:{ar:'تنشيط وحصر مستقبلات الدوبامين في وقت واحد.',en:'Simultaneous dopamine receptor activation and blockade.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-repaglinide-gemfibrozil', ingredientsA:['repaglinide'], ingredientsB:['gemfibrozil'], severity:'severe', effect:{ar:'ريباجلينيد + جيمفيبروزيل: هبوط سكر شديد مطول',en:'Repaglinide + Gemfibrozil: Severe Prolonged Hypoglycemia'}, mechanism:{ar:'تثبيط CYP2C8 وناقل OATP يرفع الريباجلينيد بشدة.',en:'CYP2C8/OATP inhibition sharply raises repaglinide.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-repaglinide-clopidogrel', ingredientsA:['repaglinide'], ingredientsB:['clopidogrel'], severity:'severe', effect:{ar:'ريباجلينيد + كلوبيدوجريل: هبوط سكر',en:'Repaglinide + Clopidogrel: Hypoglycemia'}, mechanism:{ar:'كلوبيدوجريل يثبط CYP2C8 فيرفع الريباجلينيد.',en:'Clopidogrel inhibits CYP2C8, raising repaglinide.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-pioglitazone-insulin', ingredientsA:['pioglitazone', 'rosiglitazone'], ingredientsB:['insulin-glargine'], severity:'moderate', effect:{ar:'بيوجليتازون + أنسولين: احتباس سوائل وفشل قلب',en:'Pioglitazone + Insulin: Fluid Retention/Heart Failure'}, mechanism:{ar:'احتباس صوديوم وماء تراكمي يجهد القلب.',en:'Additive sodium/water retention strains the heart.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-metformin-cimetidine', ingredientsA:['metformin'], ingredientsB:['cimetidine', 'ranolazine'], severity:'moderate', effect:{ar:'سيميتيدين/رانولازين يرفع ميتفورمين وخطر حماض لبني',en:'Cimetidine/Ranolazine Raise Metformin/Lactic Acidosis Risk'}, mechanism:{ar:'تثبيط ناقلات إخراج الميتفورمين كلوياً.',en:'Inhibition of renal metformin transporters.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },

 { id:'pair-azole-simvastatin', ingredientsA:['itraconazole', 'ketoconazole', 'posaconazole'], ingredientsB:['simvastatin', 'lovastatin'], severity:'severe', effect:{ar:'آزولات + سيمفاستاتين: انحلال عضلات وفشل كلى',en:'Azole + Simvastatin: Rhabdomyolysis and Kidney Failure'}, mechanism:{ar:'تثبيط قوي لإنزيم CYP3A4 يرفع مستوى الستاتين بشدة.',en:'Strong CYP3A4 inhibition markedly raises statin levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cimetidine-warfarin', ingredientsA:['cimetidine'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'سيميتيدين + وارفارين: نزيف وارتفاع INR',en:'Cimetidine + Warfarin: Bleeding and Raised INR'}, mechanism:{ar:'سيميتيدين يثبط أيض الوارفارين فيرفع أثره المضاد للتجلط.',en:'Cimetidine inhibits warfarin metabolism, increasing anticoagulant effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cimetidine-phenytoin', ingredientsA:['cimetidine'], ingredientsB:['phenytoin'], severity:'severe', effect:{ar:'سيميتيدين + فينيتوين: تسمم وترنح',en:'Cimetidine + Phenytoin: Toxicity and Ataxia'}, mechanism:{ar:'تثبيط أيض الفينيتوين يرفع مستواه لحد السمية.',en:'Inhibited phenytoin metabolism raises levels into the toxic range.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluvoxamine-clozapine', ingredientsA:['fluvoxamine'], ingredientsB:['clozapine'], severity:'severe', effect:{ar:'فلوفوكسامين + كلوزابين: تسمم وتشنجات',en:'Fluvoxamine + Clozapine: Toxicity and Seizures'}, mechanism:{ar:'تثبيط CYP1A2 يرفع مستوى الكلوزابين عدة أضعاف.',en:'CYP1A2 inhibition raises clozapine levels several-fold.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluvoxamine-theophylline', ingredientsA:['fluvoxamine'], ingredientsB:['theophylline'], severity:'severe', effect:{ar:'فلوفوكسامين + ثيوفيلين: تسمم وتشنجات واضطراب نظم',en:'Fluvoxamine + Theophylline: Toxicity, Seizures, Arrhythmia'}, mechanism:{ar:'تثبيط CYP1A2 يقلل تصفية الثيوفيلين بشدة.',en:'CYP1A2 inhibition sharply reduces theophylline clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-methotrexate-leflunomide', ingredientsA:['methotrexate'], ingredientsB:['leflunomide'], severity:'severe', effect:{ar:'ميثوتركسات + ليفلونوميد: سمية كبد ونخاع',en:'Methotrexate + Leflunomide: Liver and Marrow Toxicity'}, mechanism:{ar:'سمية كبدية ونخاعية متجمعة من الدواءين المعدلين للمناعة.',en:'Additive hepatotoxicity and myelosuppression from both immunomodulators.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-hydroxychloroquine-macrolide-qt', ingredientsA:['hydroxychloroquine', 'chloroquine'], ingredientsB:['azithromycin', 'clarithromycin', 'erythromycin'], severity:'severe', effect:{ar:'هيدروكسي كلوروكين + ماكروليد: إطالة QT واضطراب نظم',en:'Hydroxychloroquine + Macrolide: QT Prolongation and Arrhythmia'}, mechanism:{ar:'كلاهما يطيل فترة QT فيتجمع خطر تورساد دي بوانت.',en:'Both prolong the QT interval, adding torsades de pointes risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-hydroxychloroquine-digoxin', ingredientsA:['hydroxychloroquine', 'chloroquine'], ingredientsB:['digoxin'], severity:'moderate', effect:{ar:'هيدروكسي كلوروكين يرفع ديجوكسين: اضطراب نظم',en:'Hydroxychloroquine Raises Digoxin: Arrhythmia'}, mechanism:{ar:'يقل تصفية الديجوكسين فيرتفع مستواه الضيق الأمان.',en:'Reduced digoxin clearance raises levels of this narrow-index drug.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-isoniazid-carbamazepine', ingredientsA:['isoniazid'], ingredientsB:['carbamazepine'], severity:'severe', effect:{ar:'أيزونيازيد + كاربامازيبين: تسمم وسمية كبد',en:'Isoniazid + Carbamazepine: Toxicity and Liver Injury'}, mechanism:{ar:'أيزونيازيد يثبط أيض الكاربامازيبين، وكلاهما سام للكبد.',en:'Isoniazid inhibits carbamazepine metabolism and both are hepatotoxic.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-rifampin-methadone', ingredientsA:['rifampin', 'rifabutin'], ingredientsB:['methadone'], severity:'severe', effect:{ar:'ريفامبين + ميثادون: أعراض انسحاب وفقدان ضبط الألم',en:'Rifampin + Methadone: Withdrawal and Loss of Pain Control'}, mechanism:{ar:'تحفيز إنزيمي قوي يخفض مستوى الميثادون بشدة.',en:'Potent enzyme induction markedly lowers methadone levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-rifampin-statin-loss', ingredientsA:['rifampin'], ingredientsB:['simvastatin', 'atorvastatin'], severity:'moderate', effect:{ar:'ريفامبين يضعف الستاتين: فقدان خفض الكوليسترول',en:'Rifampin Weakens Statin: Loss of Cholesterol Lowering'}, mechanism:{ar:'تحفيز CYP3A4 وناقلات الكبد يخفض تعرض الستاتين.',en:'CYP3A4 and hepatic transporter induction lowers statin exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-carbamazepine-warfarin', ingredientsA:['carbamazepine'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'كاربامازيبين يضعف وارفارين: تجلط',en:'Carbamazepine Weakens Warfarin: Thrombosis'}, mechanism:{ar:'تحفيز أيض الوارفارين يخفض INR والأثر المضاد للتجلط.',en:'Induced warfarin metabolism lowers INR and anticoagulant effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-carbamazepine-doxycycline', ingredientsA:['carbamazepine', 'phenytoin'], ingredientsB:['doxycycline'], severity:'moderate', effect:{ar:'كاربامازيبين/فينيتوين يضعف دوكسيسيكلين: فشل علاج العدوى',en:'Carbamazepine/Phenytoin Weakens Doxycycline: Treatment Failure'}, mechanism:{ar:'تحفيز الإنزيمات يسرع تصفية الدوكسيسيكلين ويقصر عمره النصفي.',en:'Enzyme induction accelerates doxycycline clearance and shortens half-life.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-phenytoin-folic-acid', ingredientsA:['phenytoin'], ingredientsB:['folic-acid'], severity:'moderate', effect:{ar:'حمض الفوليك قد يضعف فينيتوين: نوبات',en:'Folic Acid May Weaken Phenytoin: Seizures'}, mechanism:{ar:'الفولات يسرع أيض الفينيتوين فينخفض مستواه عند بعض المرضى.',en:'Folate accelerates phenytoin metabolism, lowering levels in some patients.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-valproate-aspirin', ingredientsA:['valproate', 'valproic-acid'], ingredientsB:['aspirin'], severity:'severe', effect:{ar:'أسبرين + فالبروات: تسمم فالبروات ونزيف',en:'Aspirin + Valproate: Valproate Toxicity and Bleeding'}, mechanism:{ar:'الأسبرين يزاحم الفالبروات عن بروتينات البلازما ويثبط أيضه ويضعف الصفائح.',en:'Aspirin displaces valproate from plasma proteins, inhibits its metabolism, and impairs platelets.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-topiramate-metformin', ingredientsA:['topiramate'], ingredientsB:['metformin'], severity:'moderate', effect:{ar:'توبيرامات + ميتفورمين: حماض لبني',en:'Topiramate + Metformin: Lactic Acidosis Risk'}, mechanism:{ar:'التوبيرامات مثبط كربونيك أنهيدراز يرفع الميتفورمين ويزيد حموضة الدم.',en:'Topiramate carbonic anhydrase inhibition raises metformin and blood acidity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-acetazolamide-aspirin', ingredientsA:['acetazolamide'], ingredientsB:['aspirin'], severity:'severe', effect:{ar:'أسيتازولاميد + أسبرين: تسمم ساليسيلات',en:'Acetazolamide + Aspirin: Salicylate Toxicity'}, mechanism:{ar:'حموضة الدم وقلونة البول تغيران توزيع وإخراج الساليسيلات لحد السمية.',en:'Blood acidosis and urine alkalinization alter salicylate distribution and excretion toward toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-acetazolamide-topiramate', ingredientsA:['acetazolamide'], ingredientsB:['topiramate', 'zonisamide'], severity:'moderate', effect:{ar:'أسيتازولاميد + توبيرامات: حصوات كلى وحماض',en:'Acetazolamide + Topiramate: Kidney Stones and Acidosis'}, mechanism:{ar:'تثبيط كربونيك أنهيدراز متجمع يرفع قلوية البول وخطر الحصوات.',en:'Additive carbonic anhydrase inhibition raises urine alkalinity and stone risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-furosemide-lithium', ingredientsA:['furosemide', 'bumetanide'], ingredientsB:['lithium'], severity:'severe', effect:{ar:'فوروسيميد + ليثيوم: تسمم ليثيوم',en:'Furosemide + Lithium: Lithium Toxicity'}, mechanism:{ar:'نقص الحجم والصوديوم يقلل إخراج الليثيوم كلوياً فيرتفع مستواه.',en:'Volume and sodium depletion reduces renal lithium excretion.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-potassium-ace-arb-spironolactone', ingredientsA:['potassium-supplement', 'potassium-chloride'], ingredientsB:['enalapril', 'ramipril', 'lisinopril', 'valsartan', 'losartan', 'spironolactone', 'eplerenone'], severity:'severe', effect:{ar:'مكمل بوتاسيوم + ACE/ARB/سبيرونولاكتون: بوتاسيوم قاتل',en:'Potassium Supplement + ACE/ARB/Spironolactone: Fatal Hyperkalemia'}, mechanism:{ar:'تقليل إخراج البوتاسيوم مع إضافته خارجياً يرفع بوتاسيوم الدم بشدة.',en:'Reduced potassium excretion plus supplementation sharply raises serum potassium.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aspirin-methotrexate', ingredientsA:['aspirin'], ingredientsB:['methotrexate'], severity:'severe', effect:{ar:'أسبرين + ميثوتركسات: سمية نخاع وكبد وكلى',en:'Aspirin + Methotrexate: Marrow, Liver, Kidney Toxicity'}, mechanism:{ar:'الأسبرين يقلل إخراج الميثوتركسات كلوياً ويزاحمه عن البروتينات.',en:'Aspirin reduces renal methotrexate excretion and displaces it from proteins.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aspirin-probenecid', ingredientsA:['aspirin'], ingredientsB:['probenecid'], severity:'moderate', effect:{ar:'أسبرين يبطل بروبينيسيد: نوبات نقرس',en:'Aspirin Cancels Probenecid: Gout Flares'}, mechanism:{ar:'الساليسيلات تعاكس أثر البروبينيسيد الطارد لحمض اليوريك.',en:'Salicylates oppose the uricosuric effect of probenecid.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tramadol-ondansetron', ingredientsA:['tramadol'], ingredientsB:['ondansetron'], severity:'moderate', effect:{ar:'ترامادول + أوندانسيترون: متلازمة سيروتونين وضعف تسكين',en:'Tramadol + Ondansetron: Serotonin Syndrome and Weak Analgesia'}, mechanism:{ar:'كلاهما سيروتونيني، والأوندانسيترون يعاكس مسار تسكين الترامادول.',en:'Both are serotonergic and ondansetron opposes tramadol analgesic pathways.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-codeine-cyp2d6-inhibitor', ingredientsA:['codeine'], ingredientsB:['fluoxetine', 'paroxetine', 'bupropion'], severity:'moderate', effect:{ar:'فلوكسيتين/باروكسيتين يبطل كودايين: فقدان التسكين',en:'Fluoxetine/Paroxetine Cancels Codeine: Loss of Analgesia'}, mechanism:{ar:'تثبيط CYP2D6 يمنع تحويل الكودايين إلى مورفين الفعال.',en:'CYP2D6 inhibition blocks conversion of codeine to active morphine.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fentanyl-azole-macrolide', ingredientsA:['fentanyl', 'oxycodone'], ingredientsB:['clarithromycin', 'itraconazole', 'ketoconazole'], severity:'severe', effect:{ar:'فنتانيل/أوكسيكودون + كلاريثرومايسين/آزول: تثبيط تنفس',en:'Fentanyl/Oxycodone + Clarithromycin/Azole: Respiratory Depression'}, mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى الأفيون وخطر توقف التنفس.',en:'CYP3A4 inhibition raises opioid levels and respiratory arrest risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-disulfiram-metronidazole', ingredientsA:['disulfiram'], ingredientsB:['metronidazole', 'tinidazole'], severity:'severe', effect:{ar:'ديسلفيرام + ميترونيدازول: ذهان وتشوش',en:'Disulfiram + Metronidazole: Psychosis and Confusion'}, mechanism:{ar:'تداخل مركزي موثق قد يسبب ذهاناً وتشوشاً حاداً.',en:'Documented central interaction can cause acute psychosis and confusion.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-disulfiram-phenytoin', ingredientsA:['disulfiram'], ingredientsB:['phenytoin'], severity:'severe', effect:{ar:'ديسلفيرام + فينيتوين: تسمم وترنح',en:'Disulfiram + Phenytoin: Toxicity and Ataxia'}, mechanism:{ar:'الديسلفيرام يثبط أيض الفينيتوين فيرفع مستواه.',en:'Disulfiram inhibits phenytoin metabolism, raising levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-griseofulvin-contraceptive', ingredientsA:['griseofulvin'], ingredientsB:['birth_control'], severity:'severe', effect:{ar:'جريزوفولفين يضعف حبوب منع الحمل: حمل غير مقصود',en:'Griseofulvin Weakens Contraceptives: Unintended Pregnancy'}, mechanism:{ar:'تحفيز إنزيمي يخفض هرمونات منع الحمل.',en:'Enzyme induction lowers contraceptive hormone levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amphotericin-vancomycin', ingredientsA:['amphotericin-b'], ingredientsB:['vancomycin'], severity:'severe', effect:{ar:'أمفوتريسين ب + فانكومايسين: فشل كلى',en:'Amphotericin B + Vancomycin: Kidney Failure'}, mechanism:{ar:'سمية كلوية متجمعة من الدواءين.',en:'Additive nephrotoxicity from both drugs.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-vancomycin-piperacillin', ingredientsA:['vancomycin'], ingredientsB:['piperacillin', 'piperacillin-tazobactam'], severity:'severe', effect:{ar:'فانكومايسين + بيبيراسيلين: إصابة كلى حادة',en:'Vancomycin + Piperacillin: Acute Kidney Injury'}, mechanism:{ar:'الجمع يرفع خطر إصابة الكلى الحادة مقارنة ببدائل أخرى.',en:'The combination raises acute kidney injury risk versus alternatives.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aminoglycoside-cisplatin', ingredientsA:['gentamicin', 'amikacin', 'tobramycin'], ingredientsB:['cisplatin', 'carboplatin'], severity:'severe', effect:{ar:'أمينوجليكوزيد + سيسبلاتين: تلف سمع وكلى',en:'Aminoglycoside + Cisplatin: Hearing and Kidney Damage'}, mechanism:{ar:'سمية أذنية وكلوية متجمعة قد تكون دائمة.',en:'Additive ototoxicity and nephrotoxicity can be permanent.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-doxorubicin-trastuzumab', ingredientsA:['doxorubicin', 'epirubicin'], ingredientsB:['trastuzumab'], severity:'severe', effect:{ar:'دوكسوروبيسين + تراستوزوماب: فشل قلب',en:'Doxorubicin + Trastuzumab: Heart Failure'}, mechanism:{ar:'سمية قلبية متجمعة من الأنثراسيكلين وحصار HER2.',en:'Additive cardiotoxicity from anthracycline and HER2 blockade.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tamoxifen-warfarin', ingredientsA:['tamoxifen'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'تاموكسيفين + وارفارين: نزيف وارتفاع INR',en:'Tamoxifen + Warfarin: Bleeding and Raised INR'}, mechanism:{ar:'التاموكسيفين يزيد أثر الوارفارين المضاد للتجلط.',en:'Tamoxifen increases warfarin anticoagulant effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-erlotinib-ppi', ingredientsA:['erlotinib', 'gefitinib'], ingredientsB:['omeprazole', 'esomeprazole', 'pantoprazole'], severity:'moderate', effect:{ar:'مثبط مضخة البروتون يضعف إرلوتينيب: فقدان فاعلية السرطان',en:'PPI Weakens Erlotinib: Loss of Cancer Efficacy'}, mechanism:{ar:'رفع حموضة المعدة يخفض ذوبان وامتصاص الإرلوتينيب بشدة.',en:'Raised gastric pH sharply reduces erlotinib dissolution and absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amiodarone-digoxin', ingredientsA:['amiodarone'], ingredientsB:['digoxin'], severity:'severe', effect:{ar:'أميودارون + ديجوكسين: تسمم ديجوكسين واضطراب نظم',en:'Amiodarone + Digoxin: Digoxin Toxicity and Arrhythmia'}, mechanism:{ar:'الأميودارون يقلل تصفية الديجوكسين فيرتفع مستواه الضيق الأمان.',en:'Amiodarone reduces digoxin clearance, raising narrow-index levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amiodarone-beta-blocker', ingredientsA:['amiodarone'], ingredientsB:['bisoprolol', 'atenolol', 'metoprolol', 'propranolol'], severity:'severe', effect:{ar:'أميودارون + حاصر بيتا: بطء قلب وهبوط ضغط',en:'Amiodarone + Beta Blocker: Bradycardia and Hypotension'}, mechanism:{ar:'تثبيط عقدة القلب متجمع يبطئ النبض ويخفض الضغط.',en:'Additive cardiac node suppression slows pulse and lowers blood pressure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 // --- Batch 2026-12-16g: anesthesia, antivirals, cardio, ophthalmic, reversal ---
 { id:'pair-azole-midazolam', ingredientsA:['itraconazole', 'ketoconazole', 'voriconazole', 'posaconazole'], ingredientsB:['midazolam', 'triazolam'], severity:'severe', effect:{ar:'آزول + ميدازولام/تريازولام: نوم عميق وتثبيط تنفس',en:'Azole + Midazolam/Triazolam: Prolonged Sedation and Respiratory Depression'}, mechanism:{ar:'تثبيط CYP3A4 القوي يرفع مستوى البنزوديازيبين بشدة ويطيل أثره.',en:'Strong CYP3A4 inhibition markedly raises benzodiazepine levels and prolongs effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-rifampin-midazolam', ingredientsA:['rifampin', 'carbamazepine', 'phenytoin'], ingredientsB:['midazolam', 'triazolam', 'alprazolam'], severity:'moderate', effect:{ar:'محفز إنزيمات يضعف المهدئات: فشل التهدئة والقلق',en:'Enzyme Inducer Weakens Sedatives: Loss of Sedation/Anxiolysis'}, mechanism:{ar:'تحفيز CYP3A4 يخفض مستوى البنزوديازيبين فتقل فاعليته.',en:'CYP3A4 induction lowers benzodiazepine levels and efficacy.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ticagrelor-strong-cyp3a', ingredientsA:['ticagrelor'], ingredientsB:['clarithromycin', 'itraconazole', 'ketoconazole', 'voriconazole'], severity:'severe', effect:{ar:'تيكاجريلور + مثبط CYP3A4 قوي: نزيف كبير',en:'Ticagrelor + Strong CYP3A Inhibitor: Major Bleeding'}, mechanism:{ar:'تثبيط تكسير التيكاجريلور يرفع أثره المضاد للصفائح وخطر النزيف.',en:'Inhibited ticagrelor clearance raises antiplatelet effect and bleeding risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ticagrelor-inducer', ingredientsA:['ticagrelor'], ingredientsB:['rifampin', 'carbamazepine', 'phenytoin'], severity:'severe', effect:{ar:'محفز إنزيمات يضعف تيكاجريلور: جلطة ودعامة',en:'Enzyme Inducer Weakens Ticagrelor: Thrombosis/Stent Risk'}, mechanism:{ar:'تحفيز CYP3A4 يخفض التيكاجريلور فيقل تثبيط الصفائح.',en:'CYP3A4 induction lowers ticagrelor and platelet inhibition.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-prasugrel-anticoagulant', ingredientsA:['prasugrel'], ingredientsB:['warfarin', 'apixaban', 'rivaroxaban', 'heparin', 'enoxaparin'], severity:'severe', effect:{ar:'براسوجريل + مضاد تجلط: نزيف كبير',en:'Prasugrel + Anticoagulant: Major Bleeding'}, mechanism:{ar:'مضاد صفائح قوي مع مضاد تجلط يضعف الإرقاء من مسارين.',en:'Potent antiplatelet plus anticoagulant impairs hemostasis by two pathways.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-heparin-nsaid-antiplatelet', ingredientsA:['heparin', 'enoxaparin', 'dalteparin'], ingredientsB:['nsaids', 'aspirin', 'clopidogrel'], severity:'severe', effect:{ar:'هيبارين/إينوكسابارين + مسكن/مضاد صفائح: نزيف',en:'Heparin/Enoxaparin + NSAID/Antiplatelet: Bleeding'}, mechanism:{ar:'تجمع مضاد التجلط مع تثبيط الصفائح أو إصابة المعدة يرفع النزيف.',en:'Anticoagulation plus platelet inhibition or gastric injury raises bleeding.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tranexamic-contraceptive', ingredientsA:['tranexamic-acid'], ingredientsB:['birth_control'], severity:'severe', effect:{ar:'حمض الترانيكساميك + حبوب منع الحمل الهرمونية: جلطة',en:'Tranexamic Acid + Hormonal Contraceptive: Thrombosis'}, mechanism:{ar:'منع تكسير الجلطة مع هرمونات رافعة للتجلط يزيد خطر الجلطات.',en:'Antifibrinolysis plus prothrombotic hormones increases clot risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clonidine-beta-blocker', ingredientsA:['clonidine'], ingredientsB:['bisoprolol', 'atenolol', 'metoprolol', 'propranolol'], severity:'severe', effect:{ar:'كلونيدين + حاصر بيتا: بطء قلب وارتفاع ضغط ارتدادي عند الإيقاف',en:'Clonidine + Beta Blocker: Bradycardia and Rebound Hypertension'}, mechanism:{ar:'إبطاء العقدة متجمع، وإيقاف الكلونيدين فجأة مع حاصر بيتا قد يسبب أزمة ضغط.',en:'Additive node slowing; abrupt clonidine stop with beta blockade may cause hypertensive crisis.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-methyldopa-iron', ingredientsA:['methyldopa'], ingredientsB:['iron'], severity:'moderate', effect:{ar:'الحديد يضعف ميثيل دوبا: ارتفاع ضغط الحمل',en:'Iron Weakens Methyldopa: Loss of BP Control in Pregnancy'}, mechanism:{ar:'الحديد يرتبط بالميثيل دوبا ويقلل امتصاصها بشدة.',en:'Iron chelates methyldopa and markedly reduces absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-hydralazine-nsaid', ingredientsA:['hydralazine'], ingredientsB:['nsaids'], severity:'moderate', effect:{ar:'مسكنات NSAIDs تضعف هيدرالازين: احتباس سوائل وارتفاع ضغط',en:'NSAIDs Weaken Hydralazine: Fluid Retention and BP Rise'}, mechanism:{ar:'احتباس الصوديوم والماء يعاكس خفض الضغط.',en:'Sodium/water retention opposes blood-pressure lowering.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-verapamil-digoxin', ingredientsA:['verapamil', 'diltiazem'], ingredientsB:['digoxin'], severity:'severe', effect:{ar:'فيراباميل/ديلتيازيم + ديجوكسين: تسمم وبطء قلب',en:'Verapamil/Diltiazem + Digoxin: Toxicity and Bradycardia'}, mechanism:{ar:'تقليل تصفية الديجوكسين مع إبطاء العقدة الأذينية البطينية.',en:'Reduced digoxin clearance plus AV-node slowing.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-quinidine-digoxin', ingredientsA:['quinidine', 'propafenone'], ingredientsB:['digoxin'], severity:'severe', effect:{ar:'كينيدين/بروبافينون + ديجوكسين: تسمم ديجوكسين',en:'Quinidine/Propafenone + Digoxin: Digoxin Toxicity'}, mechanism:{ar:'تثبيط ناقل P-glycoprotein يرفع مستوى الديجوكسين.',en:'P-glycoprotein inhibition raises digoxin levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-flecainide-amiodarone', ingredientsA:['flecainide'], ingredientsB:['amiodarone', 'fluoxetine', 'paroxetine'], severity:'severe', effect:{ar:'فليكاينيد + أميودارون/SSRI: اضطراب نظم قاتل',en:'Flecainide + Amiodarone/SSRI: Fatal Arrhythmia Risk'}, mechanism:{ar:'تثبيط CYP2D6 أو التصفية يرفع مستوى الفليكاينيد الضيق الأمان.',en:'CYP2D6/clearance inhibition raises narrow-index flecainide levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sofosbuvir-amiodarone', ingredientsA:['sofosbuvir', 'ledipasvir-sofosbuvir'], ingredientsB:['amiodarone'], severity:'severe', effect:{ar:'سوفوسبوفير + أميودارون: بطء قلب شديد',en:'Sofosbuvir + Amiodarone: Severe Bradycardia'}, mechanism:{ar:'الجمع ارتبط ببطء قلب خطير خاصة مع حاصر بيتا.',en:'Combination associated with serious bradycardia, especially with beta blockers.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ribavirin-azathioprine', ingredientsA:['ribavirin'], ingredientsB:['azathioprine', 'mercaptopurine'], severity:'severe', effect:{ar:'ريبافيرين + آزاثيوبرين: تثبيط نخاع شديد',en:'Ribavirin + Azathioprine: Severe Myelosuppression'}, mechanism:{ar:'الريبافيرين يغير أيض الثيوبيورين فيتراكم مستقلب سام للنخاع.',en:'Ribavirin alters thiopurine metabolism, accumulating marrow-toxic metabolite.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ganciclovir-mycophenolate', ingredientsA:['ganciclovir', 'valganciclovir'], ingredientsB:['mycophenolate', 'azathioprine'], severity:'severe', effect:{ar:'جانسيكلوفير + ميكوفينولات: نقص كريات بيضاء وعدوى',en:'Ganciclovir + Mycophenolate: Leukopenia and Infection'}, mechanism:{ar:'تثبيط نخاع متجمع يخفض العدلات بشدة.',en:'Additive marrow suppression markedly lowers neutrophils.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-zidovudine-ribavirin', ingredientsA:['zidovudine'], ingredientsB:['ribavirin'], severity:'severe', effect:{ar:'زيدوفودين + ريبافيرين: أنيميا وفشل علاج HIV',en:'Zidovudine + Ribavirin: Anemia and HIV Treatment Failure'}, mechanism:{ar:'الريبافيرين يثبط تنشيط الزيدوفودين ويجمع سمية الدم.',en:'Ribavirin inhibits zidovudine activation and adds hematologic toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-efavirenz-contraceptive', ingredientsA:['efavirenz', 'nevirapine'], ingredientsB:['birth_control'], severity:'severe', effect:{ar:'إيفافيرينز يضعف حبوب منع الحمل: حمل غير مقصود',en:'Efavirenz Weakens Contraceptives: Unintended Pregnancy'}, mechanism:{ar:'تحفيز إنزيمات الكبد يخفض هرمونات منع الحمل.',en:'Hepatic enzyme induction lowers contraceptive hormones.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-raltegravir-antacid', ingredientsA:['raltegravir', 'dolutegravir', 'bictegravir'], ingredientsB:['calcium_antacids', 'iron'], severity:'moderate', effect:{ar:'مضادات الحموضة/الحديد تضعف مثبطات الإنتيجريز: فشل HIV',en:'Antacids/Iron Weaken Integrase Inhibitors: HIV Failure'}, mechanism:{ar:'الارتباط المعدني يقلل امتصاص مضاد الفيروس بشدة.',en:'Metal chelation markedly reduces antiretroviral absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-linezolid-tyramine', ingredientsA:['linezolid'], ingredientsB:['tyramine'], severity:'severe', effect:{ar:'لينيزوليد + أطعمة غنية بالتيرامين: أزمة ضغط',en:'Linezolid + Tyramine-Rich Foods: Hypertensive Crisis'}, mechanism:{ar:'تثبيط MAO يمنع تكسير التيرامين فيرتفع الضغط بشدة.',en:'MAO inhibition prevents tyramine breakdown, sharply raising BP.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-maoi-tyramine', ingredientsA:['phenelzine', 'tranylcypromine', 'selegiline'], ingredientsB:['tyramine', 'pseudoephedrine'], severity:'severe', effect:{ar:'مثبط MAO + تيرامين/سودوإفيدرين: أزمة ضغط ونزيف مخ',en:'MAOI + Tyramine/Pseudoephedrine: Hypertensive Crisis'}, mechanism:{ar:'تراكم النورأدرينالين يسبب ارتفاع ضغط مفاجئ خطير.',en:'Noradrenaline accumulation causes dangerous sudden hypertension.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-triptan-ergot', ingredientsA:['sumatriptan', 'rizatriptan', 'zolmitriptan'], ingredientsB:['ergotamine', 'dihydroergotamine'], severity:'moderate', effect:{ar:'تريبتان + إرغوتامين: انقباض شرايين وجلطة',en:'Triptan + Ergotamine: Vasospasm and Ischemia'}, mechanism:{ar:'انقباض الأوعية المتجمع قد يسبب إقفار قلب أو أطراف.',en:'Additive vasoconstriction may cause cardiac/limb ischemia.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tramadol-carbamazepine', ingredientsA:['tramadol'], ingredientsB:['carbamazepine', 'rifampin'], severity:'moderate', effect:{ar:'كاربامازيبين يضعف ترامادول: ألم غير مسيطر',en:'Carbamazepine Weakens Tramadol: Uncontrolled Pain'}, mechanism:{ar:'تحفيز التكسير يخفض الترامادول ومستقلبه الفعال.',en:'Induced metabolism lowers tramadol/active metabolite.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-codeine-rifampin', ingredientsA:['codeine', 'morphine'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف الأفيونات: ألم وأعراض انسحاب',en:'Rifampin Weakens Opioids: Pain and Withdrawal'}, mechanism:{ar:'تحفيز إنزيمات وناقلات الأفيون يخفض مستواه.',en:'Induction of opioid enzymes/transporters lowers levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-buprenorphine-azole', ingredientsA:['buprenorphine'], ingredientsB:['clarithromycin', 'itraconazole', 'ketoconazole'], severity:'severe', effect:{ar:'بوبرينورفين + كلاريثرومايسين/آزول: تثبيط تنفس',en:'Buprenorphine + Clarithromycin/Azole: Respiratory Depression'}, mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى البوبرينورفين.',en:'CYP3A4 inhibition raises buprenorphine levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-naloxone-opioid-dependence', ingredientsA:['naloxone'], ingredientsB:['morphine', 'oxycodone', 'fentanyl', 'tramadol'], severity:'moderate', effect:{ar:'نالوكسون + أفيون: انسحاب حاد مفاجئ',en:'Naloxone + Opioid: Acute Withdrawal'}, mechanism:{ar:'حصر مستقبلات الأفيون يعكس أثره فجأة لدى المعتمدين عليه.',en:'Opioid-receptor blockade abruptly reverses opioid effect in dependence.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dantrolene-calcium-channel', ingredientsA:['dantrolene'], ingredientsB:['verapamil', 'diltiazem'], severity:'severe', effect:{ar:'دانترولين + فيراباميل: بوتاسيوم وانهيار قلبي',en:'Dantrolene + Verapamil: Hyperkalemia and Cardiovascular Collapse'}, mechanism:{ar:'الجمع الوريدي ارتبط بفرط بوتاسيوم وتثبيط عضلة القلب.',en:'IV combination linked to hyperkalemia and myocardial depression.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-succinylcholine-aminoglycoside', ingredientsA:['succinylcholine'], ingredientsB:['gentamicin', 'amikacin', 'tobramycin'], severity:'severe', effect:{ar:'سكسينيل كولين + أمينوجليكوزيد: شلل تنفسي مطول',en:'Succinylcholine + Aminoglycoside: Prolonged Respiratory Paralysis'}, mechanism:{ar:'الأمينوجليكوزيد يقوي الحصار العصبي العضلي ويطيل توقف التنفس.',en:'Aminoglycosides potentiate neuromuscular blockade and apnea.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-rocuronium-carbamazepine', ingredientsA:['rocuronium', 'vecuronium'], ingredientsB:['carbamazepine', 'phenytoin'], severity:'moderate', effect:{ar:'محفزات إنزيمات تقاوم مرخيات العضلات: شلل غير كافٍ',en:'Enzyme Inducers Resist Muscle Relaxants: Inadequate Paralysis'}, mechanism:{ar:'زيادة تصفية المرخي ومقاومة المستقبلات تقلل أثره.',en:'Increased relaxant clearance/receptor resistance reduces effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-neostigmine-beta-blocker', ingredientsA:['neostigmine', 'pyridostigmine'], ingredientsB:['bisoprolol', 'atenolol', 'metoprolol'], severity:'severe', effect:{ar:'نيوستيجمين + حاصر بيتا: بطء قلب شديد',en:'Neostigmine + Beta Blocker: Severe Bradycardia'}, mechanism:{ar:'زيادة الأسيتيل كولين مع حصر بيتا تبطئ القلب بشدة.',en:'Increased acetylcholine plus beta blockade markedly slows heart.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-atropine-anticholinergic', ingredientsA:['atropine', 'oxybutynin', 'tolterodine'], ingredientsB:['amitriptyline', 'clomipramine', 'diphenhydramine'], severity:'moderate', effect:{ar:'تجمع مضادات الكولين: احتباس بول وهذيان وجفاف',en:'Additive Anticholinergics: Urinary Retention, Delirium, Dryness'}, mechanism:{ar:'حصار مستقبلات المسكارين من أدوية متعددة يجمع الأعراض خاصة كبار السن.',en:'Muscarinic blockade from multiple drugs adds effects, especially elderly.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-pilocarpine-anticholinergic', ingredientsA:['pilocarpine'], ingredientsB:['atropine', 'oxybutynin', 'amitriptyline'], severity:'moderate', effect:{ar:'مضادات الكولين تعاكس بيلوكاربين: جفاف وفشل علاج الجلوكوما',en:'Anticholinergics Oppose Pilocarpine: Dryness/Glaucoma Failure'}, mechanism:{ar:'تعارض مباشر على مستقبلات المسكارين يلغي أثر البيلوكاربين.',en:'Direct muscarinic opposition cancels pilocarpine effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-timolol-beta-blocker', ingredientsA:['timolol'], ingredientsB:['bisoprolol', 'atenolol', 'metoprolol', 'propranolol'], severity:'severe', effect:{ar:'قطرة تيمولول + حاصر بيتا فموي: بطء قلب وربو',en:'Timolol Eye Drops + Oral Beta Blocker: Bradycardia/Asthma'}, mechanism:{ar:'التيمولول يمتص جهازياً من العين فيجمع حصر بيتا.',en:'Timolol absorbs systemically from eye, adding beta blockade.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-brimonidine-maoi', ingredientsA:['brimonidine'], ingredientsB:['phenelzine', 'tranylcypromine', 'linezolid'], severity:'severe', effect:{ar:'بريمونيدين + مثبط MAO: أزمة ضغط',en:'Brimonidine + MAOI: Hypertensive Crisis'}, mechanism:{ar:'منبه ألفا مع تثبيط MAO قد يرفع الضغط بشدة.',en:'Alpha agonist plus MAO inhibition may sharply raise BP.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cyclosporine-grapefruit', ingredientsA:['cyclosporine', 'tacrolimus', 'simvastatin'], ingredientsB:['grapefruit'], severity:'severe', effect:{ar:'الجريب فروت يرفع سيكلوسبورين/ستاتين: سمية كلى وعضلات',en:'Grapefruit Raises Cyclosporine/Statin: Kidney/Muscle Toxicity'}, mechanism:{ar:'تثبيط CYP3A4 المعوي يرفع امتصاص ومستوى الدواء.',en:'Intestinal CYP3A4 inhibition raises drug absorption/levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-warfarin-vitamin-k', ingredientsA:['warfarin'], ingredientsB:['vitamin-k'], severity:'severe', effect:{ar:'فيتامين K يعاكس وارفارين: جلطة وصمام',en:'Vitamin K Opposes Warfarin: Clot/Valve Thrombosis'}, mechanism:{ar:'فيتامين K يعيد تصنيع عوامل التجلط فيلغي أثر الوارفارين.',en:'Vitamin K restores clotting-factor synthesis, reversing warfarin.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 // --- Batch 2026-12-16h: expanded documented coverage (oncology, cardio, diabetes, psych, epilepsy, GI, anti-infective) ---
 { id:'pair-probenecid-penicillin', ingredientsA:['probenecid'], ingredientsB:['amoxicillin', 'ampicillin'], severity:'moderate', effect:{ar:'بروبنسيد يرفع البنسلين: تشنجات وسمية',en:'Probenecid Raises Penicillins: Seizure/Toxicity'}, mechanism:{ar:'يقلل إخراج الكلى للبنسلين فيرتفع مستواه.',en:'Reduced renal penicillin excretion raises levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-probenecid-nsaid', ingredientsA:['probenecid'], ingredientsB:['nsaids'], severity:'moderate', effect:{ar:'مسكنات NSAIDs تضعف بروبنسيد: نوبة نقرس',en:'NSAIDs Weaken Probenecid: Gout Flare'}, mechanism:{ar:'تنافس إخراج حمض اليوريك يقلل فاعلية البروبنسيد.',en:'Competing urate excretion reduces probenecid efficacy.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-allopurinol-warfarin', ingredientsA:['allopurinol'], ingredientsB:['warfarin'], severity:'moderate', effect:{ar:'ألوبيورينول + وارفارين: نزيف وارتفاع INR',en:'Allopurinol + Warfarin: Bleeding/INR Rise'}, mechanism:{ar:'قد يقلل تكسير الوارفارين فيزيد أثره.',en:'May reduce warfarin clearance and increase effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-azathioprine-warfarin', ingredientsA:['azathioprine', 'mercaptopurine'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'آزاثيوبرين يضعف وارفارين: جلطة',en:'Azathioprine Weakens Warfarin: Thrombosis'}, mechanism:{ar:'يقلل أثر الوارفارين المضاد للتجلط وINR.',en:'Reduces warfarin anticoagulant effect and INR.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cyclophosphamide-warfarin', ingredientsA:['cyclophosphamide'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'سيكلوفوسفاميد + وارفارين: نزيف أو جلطة',en:'Cyclophosphamide + Warfarin: Bleeding or Clot'}, mechanism:{ar:'يغير أيض الوارفارين وعوامل التجلط بشكل غير متوقع.',en:'Unpredictably alters warfarin metabolism and clotting factors.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fluorouracil-phenytoin', ingredientsA:['fluorouracil', 'capecitabine'], ingredientsB:['phenytoin'], severity:'severe', effect:{ar:'فلورويوراسيل يرفع فينيتوين: تسمم عصبي',en:'Fluorouracil Raises Phenytoin: Neurotoxicity'}, mechanism:{ar:'تثبيط CYP2C9 يرفع مستوى الفينيتوين الضيق الأمان.',en:'CYP2C9 inhibition raises narrow-index phenytoin.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cisplatin-furosemide', ingredientsA:['cisplatin'], ingredientsB:['furosemide', 'bumetanide'], severity:'severe', effect:{ar:'سيسبلاتين + مدر حلقي: صمم وفشل كلوي',en:'Cisplatin + Loop Diuretic: Deafness/Renal Failure'}, mechanism:{ar:'سمية أذن وكلى متجمعة من الدواءين.',en:'Additive oto- and nephrotoxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cisplatin-phenytoin', ingredientsA:['cisplatin', 'carboplatin'], ingredientsB:['phenytoin'], severity:'moderate', effect:{ar:'سيسبلاتين يضعف فينيتوين: تشنجات',en:'Cisplatin Weakens Phenytoin: Seizures'}, mechanism:{ar:'يقلل امتصاص ومستوى الفينيتوين.',en:'Reduces phenytoin absorption/levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-vincristine-azole', ingredientsA:['vincristine'], ingredientsB:['itraconazole', 'ketoconazole', 'voriconazole', 'posaconazole'], severity:'severe', effect:{ar:'آزول يرفع فينكريستين: شلل أمعاء وسمية عصبية',en:'Azole Raises Vincristine: Ileus/Neurotoxicity'}, mechanism:{ar:'تثبيط CYP3A4 يقلل تصفية الفينكريستين.',en:'CYP3A4 inhibition reduces vincristine clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-irinotecan-azole', ingredientsA:['irinotecan'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'آزول يرفع إرينوتيكان: إسهال وتثبيط نخاع',en:'Azole Raises Irinotecan: Diarrhea/Marrow Suppression'}, mechanism:{ar:'تثبيط CYP3A4 يرفع المستقلب السام SN-38.',en:'CYP3A4 inhibition raises toxic SN-38 exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-irinotecan-inducer', ingredientsA:['irinotecan'], ingredientsB:['rifampin', 'carbamazepine', 'phenytoin'], severity:'severe', effect:{ar:'محفز إنزيمات يضعف إرينوتيكان: فشل علاج السرطان',en:'Inducer Weakens Irinotecan: Cancer Treatment Failure'}, mechanism:{ar:'تحفيز CYP3A4 يخفض التعرض الفعال.',en:'CYP3A4 induction lowers active exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-etoposide-cyclosporine', ingredientsA:['etoposide'], ingredientsB:['cyclosporine'], severity:'severe', effect:{ar:'سيكلوسبورين يرفع إيتوبوسيد: تثبيط نخاع',en:'Cyclosporine Raises Etoposide: Marrow Suppression'}, mechanism:{ar:'تثبيط الناقلات يقلل تصفية الإيتوبوسيد.',en:'Transporter inhibition reduces etoposide clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-bortezomib-azole', ingredientsA:['bortezomib'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يرفع بورتيزوميب: سمية عصبية ونخاع',en:'Azole Raises Bortezomib: Neuro/Marrow Toxicity'}, mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى البورتيزوميب.',en:'CYP3A4 inhibition raises bortezomib levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ibrutinib-azole-macrolide', ingredientsA:['ibrutinib'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole', 'clarithromycin'], severity:'severe', effect:{ar:'مثبط CYP3A4 يرفع إبروتينيب: نزيف وسمية',en:'CYP3A Inhibitor Raises Ibrutinib: Bleeding/Toxicity'}, mechanism:{ar:'تثبيط التكسير يرفع مستوى الإبروتينيب بشدة.',en:'Inhibited clearance markedly raises ibrutinib.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ibrutinib-anticoagulant', ingredientsA:['ibrutinib'], ingredientsB:['warfarin', 'apixaban', 'rivaroxaban'], severity:'severe', effect:{ar:'إبروتينيب + مضاد تجلط: نزيف كبير',en:'Ibrutinib + Anticoagulant: Major Bleeding'}, mechanism:{ar:'ضعف الصفائح مع مضاد التجلط يضعف الإرقاء.',en:'Platelet dysfunction plus anticoagulation impairs hemostasis.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-venetoclax-azole', ingredientsA:['venetoclax'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole', 'posaconazole'], severity:'severe', effect:{ar:'آزول يرفع فينيتوكلاكس: متلازمة تحلل الورم',en:'Azole Raises Venetoclax: Tumor Lysis Syndrome'}, mechanism:{ar:'تثبيط CYP3A4 يرفع التعرض بشدة.',en:'CYP3A4 inhibition sharply raises exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-venetoclax-inducer', ingredientsA:['venetoclax'], ingredientsB:['rifampin', 'carbamazepine', 'phenytoin'], severity:'severe', effect:{ar:'محفز إنزيمات يضعف فينيتوكلاكس: فشل علاج اللوكيميا',en:'Inducer Weakens Venetoclax: Leukemia Treatment Failure'}, mechanism:{ar:'تحفيز CYP3A4 يخفض مستوى الدواء.',en:'CYP3A4 induction lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-osimertinib-inducer', ingredientsA:['osimertinib', 'alectinib'], ingredientsB:['rifampin', 'carbamazepine', 'phenytoin'], severity:'severe', effect:{ar:'محفز إنزيمات يضعف علاج سرطان الرئة الموجه',en:'Inducer Weakens Targeted Lung-Cancer Therapy'}, mechanism:{ar:'تحفيز CYP3A4 يخفض مستوى الدواء الموجه.',en:'CYP3A4 induction lowers targeted-drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sunitinib-azole', ingredientsA:['sunitinib', 'pazopanib'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'آزول يرفع سونيتنيب: QT وسمية قلب',en:'Azole Raises Sunitinib: QT/Cardiac Toxicity'}, mechanism:{ar:'تثبيط CYP3A4 يرفع التعرض وخطر QT.',en:'CYP3A4 inhibition raises exposure and QT risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-regorafenib-inducer', ingredientsA:['regorafenib', 'enzalutamide'], ingredientsB:['rifampin', 'carbamazepine'], severity:'severe', effect:{ar:'محفز إنزيمات يضعف علاج السرطان الموجه',en:'Inducer Weakens Targeted Cancer Therapy'}, mechanism:{ar:'تحفيز التكسير يخفض مستوى الدواء الفعال.',en:'Induced clearance lowers active drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-enzalutamide-warfarin-contraceptive', ingredientsA:['enzalutamide'], ingredientsB:['warfarin', 'birth_control'], severity:'severe', effect:{ar:'إنزالوتاميد يضعف وارفارين وحبوب منع الحمل',en:'Enzalutamide Weakens Warfarin/Contraceptives'}, mechanism:{ar:'محفز قوي لإنزيمات الكبد يخفض مستوياتهما.',en:'Potent hepatic induction lowers their levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-letrozole-tamoxifen', ingredientsA:['letrozole', 'anastrozole'], ingredientsB:['tamoxifen'], severity:'moderate', effect:{ar:'تاموكسيفين يضعف ليتروزول: فشل علاج سرطان الثدي',en:'Tamoxifen Weakens Letrozole: Breast-Cancer Failure'}, mechanism:{ar:'يخفض مستوى مثبط الأروماتاز وفاعليته.',en:'Lowers aromatase-inhibitor levels/efficacy.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dronedarone-digoxin', ingredientsA:['dronedarone'], ingredientsB:['digoxin'], severity:'severe', effect:{ar:'درونيدارون + ديجوكسين: تسمم وبطء قلب',en:'Dronedarone + Digoxin: Toxicity/Bradycardia'}, mechanism:{ar:'تثبيط P-glycoprotein يرفع الديجوكسين.',en:'P-glycoprotein inhibition raises digoxin.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dronedarone-statin', ingredientsA:['dronedarone'], ingredientsB:['simvastatin', 'atorvastatin'], severity:'severe', effect:{ar:'درونيدارون يرفع الستاتين: تلف عضلات',en:'Dronedarone Raises Statins: Muscle Damage'}, mechanism:{ar:'تثبيط CYP3A4 والناقلات يرفع الستاتين.',en:'CYP3A4/transporter inhibition raises statins.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dronedarone-azole-macrolide', ingredientsA:['dronedarone'], ingredientsB:['ketoconazole', 'itraconazole', 'clarithromycin'], severity:'severe', effect:{ar:'مثبط CYP3A4 + درونيدارون: QT واضطراب نظم',en:'CYP3A Inhibitor + Dronedarone: QT/Arrhythmia'}, mechanism:{ar:'يرفع الدرونيدارون ويطيل فترة QT.',en:'Raises dronedarone and prolongs QT.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ranolazine-azole', ingredientsA:['ranolazine'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'آزول يرفع رانولازين: QT واضطراب نظم',en:'Azole Raises Ranolazine: QT/Arrhythmia'}, mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى الرانولازين.',en:'CYP3A4 inhibition raises ranolazine.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ivabradine-azole', ingredientsA:['ivabradine'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'آزول يرفع إيفابرادين: بطء قلب شديد',en:'Azole Raises Ivabradine: Severe Bradycardia'}, mechanism:{ar:'تثبيط CYP3A4 القوي يرفع التعرض بشدة.',en:'Strong CYP3A4 inhibition sharply raises exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cilostazol-azole-macrolide', ingredientsA:['cilostazol'], ingredientsB:['ketoconazole', 'itraconazole', 'clarithromycin', 'erythromycin'], severity:'severe', effect:{ar:'مثبط CYP3A4 يرفع سيلوستازول: نزيف وخفقان',en:'CYP3A Inhibitor Raises Cilostazol: Bleeding/Palpitations'}, mechanism:{ar:'يقلل تكسير السيلوستازول ومستقلباته الفعالة.',en:'Reduces cilostazol/active-metabolite clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cilostazol-omeprazole', ingredientsA:['cilostazol'], ingredientsB:['omeprazole', 'esomeprazole'], severity:'moderate', effect:{ar:'أوميبرازول يرفع سيلوستازول: نزيف وصداع',en:'Omeprazole Raises Cilostazol: Bleeding/Headache'}, mechanism:{ar:'تثبيط CYP2C19 يرفع المستقلب الفعال.',en:'CYP2C19 inhibition raises active metabolite.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-adenosine-theophylline-caffeine', ingredientsA:['adenosine'], ingredientsB:['theophylline', 'caffeine'], severity:'moderate', effect:{ar:'ثيوفيلين/كافيين يعاكس أدينوسين: فشل علاج اضطراب النظم',en:'Theophylline/Caffeine Oppose Adenosine: Arrhythmia Treatment Failure'}, mechanism:{ar:'حصر مستقبلات الأدينوسين يلغي أثره.',en:'Adenosine-receptor blockade cancels its effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ezetimibe-cyclosporine', ingredientsA:['ezetimibe'], ingredientsB:['cyclosporine'], severity:'moderate', effect:{ar:'سيكلوسبورين يرفع إيزيتيميب: سمية عضلات وكبد',en:'Cyclosporine Raises Ezetimibe: Muscle/Liver Toxicity'}, mechanism:{ar:'تثبيط الناقلات يرفع تعرض الإيزيتيميب.',en:'Transporter inhibition raises ezetimibe exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ezetimibe-fibrate', ingredientsA:['ezetimibe'], ingredientsB:['fenofibrate', 'gemfibrozil'], severity:'moderate', effect:{ar:'إيزيتيميب + فيبرات: حصوات مرارة وعضلات',en:'Ezetimibe + Fibrate: Gallstones/Muscle Effects'}, mechanism:{ar:'زيادة إفراز الكوليسترول في العصارة وخطر العضلات.',en:'Increased biliary cholesterol and muscle risk.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fenofibrate-warfarin', ingredientsA:['fenofibrate'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'فينوفيبرات + وارفارين: نزيف وارتفاع INR',en:'Fenofibrate + Warfarin: Bleeding/INR Rise'}, mechanism:{ar:'يزيد أثر الوارفارين المضاد للتجلط.',en:'Potentiates warfarin anticoagulation.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fenofibrate-statin', ingredientsA:['fenofibrate'], ingredientsB:['simvastatin', 'atorvastatin', 'rosuvastatin'], severity:'moderate', effect:{ar:'فينوفيبرات + ستاتين: تلف عضلات وكلى',en:'Fenofibrate + Statin: Muscle/Kidney Damage'}, mechanism:{ar:'سمية عضلية وكلوية متجمعة خاصة قصور الكلى.',en:'Additive muscle/kidney toxicity, especially renal impairment.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-niacin-statin', ingredientsA:['niacin'], ingredientsB:['simvastatin', 'atorvastatin', 'rosuvastatin'], severity:'moderate', effect:{ar:'نياسين + ستاتين: تلف عضلات',en:'Niacin + Statin: Muscle Damage'}, mechanism:{ar:'خطر اعتلال العضلات يزيد مع الجمع.',en:'Myopathy risk increases with combination.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cholestyramine-levothyroxine', ingredientsA:['cholestyramine', 'colesevelam'], ingredientsB:['levothyroxine'], severity:'moderate', effect:{ar:'راتنجات خفض الكوليسترول تضعف ليفوثيروكسين: قصور درقية',en:'Bile-Acid Resins Weaken Levothyroxine: Hypothyroidism'}, mechanism:{ar:'الارتباط المعوي يمنع امتصاص الهرمون.',en:'Intestinal binding prevents hormone absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cholestyramine-digoxin', ingredientsA:['cholestyramine', 'colesevelam'], ingredientsB:['digoxin'], severity:'moderate', effect:{ar:'راتنجات الكوليسترول تضعف ديجوكسين: فشل قلب',en:'Bile-Acid Resins Weaken Digoxin: Heart Failure'}, mechanism:{ar:'الارتباط المعوي يقلل امتصاص الديجوكسين.',en:'Intestinal binding reduces digoxin absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-metformin-alcohol', ingredientsA:['metformin'], ingredientsB:['alcohol'], severity:'severe', effect:{ar:'ميتفورمين + كحول: حماض لاكتيكي',en:'Metformin + Alcohol: Lactic Acidosis'}, mechanism:{ar:'الكحول يزيد تراكم اللاكتات خاصة قصور الكلى/الكبد.',en:'Alcohol increases lactate accumulation, especially renal/hepatic impairment.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sulfonylurea-alcohol', ingredientsA:['gliclazide', 'glimepiride'], ingredientsB:['alcohol'], severity:'severe', effect:{ar:'سلفونيل يوريا + كحول: هبوط سكر مطول',en:'Sulfonylurea + Alcohol: Prolonged Hypoglycemia'}, mechanism:{ar:'الكحول يثبط إنتاج الجلوكوز الكبدي.',en:'Alcohol inhibits hepatic glucose production.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clarithromycin-sulfonylurea', ingredientsA:['clarithromycin'], ingredientsB:['gliclazide', 'glimepiride'], severity:'severe', effect:{ar:'كلاريثرومايسين + دواء سكر: هبوط سكر شديد',en:'Clarithromycin + Sulfonylurea: Severe Hypoglycemia'}, mechanism:{ar:'تثبيط التكسير يرفع دواء السكر.',en:'Inhibited clearance raises sulfonylurea levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-repaglinide-azole', ingredientsA:['repaglinide'], ingredientsB:['ketoconazole', 'itraconazole', 'fluconazole'], severity:'severe', effect:{ar:'آزول يرفع ريباجلينيد: هبوط سكر',en:'Azole Raises Repaglinide: Hypoglycemia'}, mechanism:{ar:'تثبيط CYP3A4/2C8 يرفع مستوى الدواء.',en:'CYP3A4/2C8 inhibition raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-pioglitazone-inducer', ingredientsA:['pioglitazone'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف بيوجليتازون: ارتفاع سكر',en:'Rifampin Weakens Pioglitazone: Hyperglycemia'}, mechanism:{ar:'تحفيز CYP2C8 يخفض مستوى الدواء.',en:'CYP2C8 induction lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-pioglitazone-gemfibrozil', ingredientsA:['pioglitazone'], ingredientsB:['gemfibrozil'], severity:'moderate', effect:{ar:'جيمفيبروزيل يرفع بيوجليتازون: تورم وهبوط سكر',en:'Gemfibrozil Raises Pioglitazone: Edema/Hypoglycemia'}, mechanism:{ar:'تثبيط CYP2C8 يرفع التعرض.',en:'CYP2C8 inhibition raises exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-saxagliptin-azole', ingredientsA:['saxagliptin'], ingredientsB:['ketoconazole', 'itraconazole', 'clarithromycin'], severity:'moderate', effect:{ar:'مثبط CYP3A4 يرفع ساكساجليبتين: هبوط سكر',en:'CYP3A Inhibitor Raises Saxagliptin: Hypoglycemia'}, mechanism:{ar:'تثبيط التكسير يرفع مستوى الدواء.',en:'Inhibited clearance raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-linagliptin-inducer', ingredientsA:['linagliptin'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف ليناجليبتين: ارتفاع سكر',en:'Rifampin Weakens Linagliptin: Hyperglycemia'}, mechanism:{ar:'تحفيز CYP3A4 والناقلات يخفض التعرض.',en:'CYP3A4/transporter induction lowers exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-acarbose-digoxin', ingredientsA:['acarbose'], ingredientsB:['digoxin'], severity:'moderate', effect:{ar:'أكاربوز يضعف ديجوكسين: فشل قلب',en:'Acarbose Weakens Digoxin: Heart Failure'}, mechanism:{ar:'يقلل امتصاص الديجوكسين من الأمعاء.',en:'Reduces intestinal digoxin absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-miconazole-sulfonylurea', ingredientsA:['miconazole'], ingredientsB:['gliclazide', 'glimepiride'], severity:'severe', effect:{ar:'ميكونازول + دواء سكر: هبوط سكر مهدد للحياة',en:'Miconazole + Sulfonylurea: Life-Threatening Hypoglycemia'}, mechanism:{ar:'تثبيط CYP2C9 القوي يرفع دواء السكر بشدة.',en:'Strong CYP2C9 inhibition sharply raises sulfonylurea.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-insulin-alcohol', ingredientsA:['insulin-glargine', 'insulin'], ingredientsB:['alcohol'], severity:'severe', effect:{ar:'أنسولين + كحول: هبوط سكر مطول',en:'Insulin + Alcohol: Prolonged Hypoglycemia'}, mechanism:{ar:'الكحول يثبط إنتاج الجلوكوز ويخفي الأعراض.',en:'Alcohol inhibits glucose production and masks symptoms.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-insulin-ace-aspirin', ingredientsA:['insulin-glargine', 'insulin'], ingredientsB:['enalapril', 'lisinopril', 'ramipril', 'aspirin'], severity:'moderate', effect:{ar:'مثبط ACE/أسبرين يقوي الأنسولين: هبوط سكر',en:'ACE Inhibitor/Aspirin Potentiate Insulin: Hypoglycemia'}, mechanism:{ar:'زيادة حساسية الأنسولين أو أثر الساليسيلات.',en:'Increased insulin sensitivity or salicylate effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-levothyroxine-estrogen', ingredientsA:['levothyroxine'], ingredientsB:['birth_control', 'estrogen'], severity:'moderate', effect:{ar:'الإستروجين يزيد احتياج ليفوثيروكسين: قصور درقية',en:'Estrogen Increases Levothyroxine Need: Hypothyroidism'}, mechanism:{ar:'رفع بروتين ربط الهرمون يقلل الحر الفعال.',en:'Raised binding protein lowers free hormone.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-levothyroxine-amiodarone', ingredientsA:['levothyroxine'], ingredientsB:['amiodarone'], severity:'moderate', effect:{ar:'أميودارون يخل بليفوثيروكسين: اضطراب درقية وقلب',en:'Amiodarone Disrupts Levothyroxine: Thyroid/Cardiac Disorder'}, mechanism:{ar:'يود الأميودارون وتثبيط تحويل T4 يغيران الحاجة.',en:'Amiodarone iodine and T4-conversion inhibition alter needs.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-antithyroid-warfarin', ingredientsA:['carbimazole', 'methimazole', 'propylthiouracil'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'دواء فرط الدرقية + وارفارين: نزيف أو جلطة',en:'Antithyroid Drug + Warfarin: Bleeding or Clot'}, mechanism:{ar:'تغير حالة الدرقية يغير أيض عوامل التجلط وINR.',en:'Changing thyroid state alters clotting-factor metabolism/INR.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-desmopressin-nsaid-carbamazepine', ingredientsA:['desmopressin'], ingredientsB:['nsaids', 'carbamazepine'], severity:'severe', effect:{ar:'ديسموبريسين + NSAID/كاربامازيبين: نقص صوديوم وتشنجات',en:'Desmopressin + NSAID/Carbamazepine: Hyponatremia/Seizures'}, mechanism:{ar:'احتباس الماء المتجمع يخفض صوديوم الدم.',en:'Additive water retention lowers serum sodium.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-octreotide-cyclosporine', ingredientsA:['octreotide'], ingredientsB:['cyclosporine'], severity:'severe', effect:{ar:'أوكتريوتيد يضعف سيكلوسبورين: رفض عضو مزروع',en:'Octreotide Weakens Cyclosporine: Graft Rejection'}, mechanism:{ar:'يقلل امتصاص السيكلوسبورين بشدة.',en:'Markedly reduces cyclosporine absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-octreotide-insulin-sulfonylurea', ingredientsA:['octreotide'], ingredientsB:['insulin-glargine', 'gliclazide', 'glimepiride'], severity:'moderate', effect:{ar:'أوكتريوتيد يخل بسكر الدم مع الأنسولين',en:'Octreotide Disrupts Glucose With Insulin/Sulfonylureas'}, mechanism:{ar:'يثبط هرمونات البنكرياس والجلوكاجون.',en:'Suppresses pancreatic hormones/glucagon.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dopamine-agonist-macrolide', ingredientsA:['bromocriptine', 'cabergoline'], ingredientsB:['clarithromycin', 'erythromycin'], severity:'severe', effect:{ar:'ماكروليد يرفع بروموكريبتين/كابيرجولين: هبوط ضغط',en:'Macrolide Raises Bromocriptine/Cabergoline: Hypotension'}, mechanism:{ar:'تثبيط CYP3A4 يرفع منبه الدوبامين.',en:'CYP3A4 inhibition raises dopamine agonist.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-dutasteride-azole', ingredientsA:['dutasteride'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يرفع دوتاستيريد: آثار جانبية هرمونية',en:'Azole Raises Dutasteride: Hormonal Adverse Effects'}, mechanism:{ar:'تثبيط CYP3A4 يقلل تصفيته.',en:'CYP3A4 inhibition reduces clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-alfuzosin-silodosin-azole', ingredientsA:['alfuzosin', 'silodosin'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'آزول يرفع ألفوزوسين/سيلودوسين: هبوط ضغط وإغماء',en:'Azole Raises Alfuzosin/Silodosin: Hypotension/Syncope'}, mechanism:{ar:'تثبيط CYP3A4 القوي يرفع حاصر ألفا بشدة.',en:'Strong CYP3A4 inhibition sharply raises alpha blocker.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tamsulosin-azole', ingredientsA:['tamsulosin'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يرفع تامسولوسين: هبوط ضغط',en:'Azole Raises Tamsulosin: Hypotension'}, mechanism:{ar:'تثبيط CYP3A4/2D6 يرفع مستوى الدواء.',en:'CYP3A4/2D6 inhibition raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clozapine-contraceptive', ingredientsA:['clozapine'], ingredientsB:['birth_control'], severity:'severe', effect:{ar:'حبوب منع الحمل ترفع كلوزابين: تشنجات وسمية',en:'Contraceptives Raise Clozapine: Seizures/Toxicity'}, mechanism:{ar:'تثبيط CYP1A2 يرفع مستوى الكلوزابين.',en:'CYP1A2 inhibition raises clozapine levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clozapine-valproate', ingredientsA:['clozapine'], ingredientsB:['valproate', 'valproic-acid'], severity:'severe', effect:{ar:'كلوزابين + فالبروات: نقص عدلات والتهاب عضلة قلب',en:'Clozapine + Valproate: Neutropenia/Myocarditis'}, mechanism:{ar:'سمية نخاع وقلب متجمعة محتملة.',en:'Potential additive marrow/cardiac toxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-olanzapine-fluvoxamine', ingredientsA:['olanzapine'], ingredientsB:['fluvoxamine'], severity:'moderate', effect:{ar:'فلوفوكسامين يرفع أولانزابين: نوم وسمية',en:'Fluvoxamine Raises Olanzapine: Sedation/Toxicity'}, mechanism:{ar:'تثبيط CYP1A2 يرفع مستوى الدواء.',en:'CYP1A2 inhibition raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-olanzapine-inducer', ingredientsA:['olanzapine'], ingredientsB:['carbamazepine', 'rifampin'], severity:'moderate', effect:{ar:'كاربامازيبين يضعف أولانزابين: انتكاس ذهان',en:'Carbamazepine Weakens Olanzapine: Psychosis Relapse'}, mechanism:{ar:'تحفيز الإنزيمات يخفض مستوى الدواء.',en:'Enzyme induction lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-quetiapine-inducer', ingredientsA:['quetiapine'], ingredientsB:['rifampin', 'carbamazepine', 'phenytoin'], severity:'severe', effect:{ar:'محفز إنزيمات يضعف كويتيابين: انتكاس ذهان',en:'Inducer Weakens Quetiapine: Psychosis Relapse'}, mechanism:{ar:'تحفيز CYP3A4 يخفض التعرض بشدة.',en:'CYP3A4 induction sharply lowers exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-risperidone-cyp2d6-inhibitor', ingredientsA:['risperidone'], ingredientsB:['fluoxetine', 'paroxetine'], severity:'moderate', effect:{ar:'فلوكسيتين/باروكسيتين يرفع ريسبيريدون: أعراض حركية',en:'Fluoxetine/Paroxetine Raise Risperidone: Movement Effects'}, mechanism:{ar:'تثبيط CYP2D6 يرفع مستوى الدواء.',en:'CYP2D6 inhibition raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-risperidone-inducer', ingredientsA:['risperidone'], ingredientsB:['carbamazepine', 'rifampin'], severity:'moderate', effect:{ar:'كاربامازيبين يضعف ريسبيريدون: انتكاس ذهان',en:'Carbamazepine Weakens Risperidone: Psychosis Relapse'}, mechanism:{ar:'تحفيز التكسير يخفض الدواء ومستقلبه.',en:'Induced clearance lowers drug/metabolite.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aripiprazole-inhibitor', ingredientsA:['aripiprazole'], ingredientsB:['ketoconazole', 'itraconazole', 'fluoxetine', 'paroxetine'], severity:'moderate', effect:{ar:'مثبط CYP يرفع أريبيبرازول: أعراض حركية ونوم',en:'CYP Inhibitor Raises Aripiprazole: Movement/Sedation'}, mechanism:{ar:'تثبيط CYP3A4/2D6 يرفع مستوى الدواء.',en:'CYP3A4/2D6 inhibition raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aripiprazole-inducer', ingredientsA:['aripiprazole'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'محفز إنزيمات يضعف أريبيبرازول: انتكاس ذهان',en:'Inducer Weakens Aripiprazole: Psychosis Relapse'}, mechanism:{ar:'تحفيز CYP3A4 يخفض التعرض.',en:'CYP3A4 induction lowers exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-haloperidol-inducer', ingredientsA:['haloperidol'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف هالوبيريدول: انتكاس ذهان',en:'Rifampin Weakens Haloperidol: Psychosis Relapse'}, mechanism:{ar:'تحفيز إنزيمات الكبد يخفض مستوى الدواء.',en:'Hepatic induction lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-chlorpromazine-azole', ingredientsA:['chlorpromazine'], ingredientsB:['ketoconazole', 'itraconazole', 'fluconazole'], severity:'severe', effect:{ar:'كلوربرومازين + آزول: QT واضطراب نظم',en:'Chlorpromazine + Azole: QT/Arrhythmia'}, mechanism:{ar:'استطالة QT متجمعة وارتفاع مستوى الدواء.',en:'Additive QT prolongation and raised levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tricyclic-cyp2d6-inhibitor', ingredientsA:['amitriptyline', 'nortriptyline', 'clomipramine'], ingredientsB:['fluoxetine', 'paroxetine', 'bupropion'], severity:'severe', effect:{ar:'مثبط CYP2D6 يرفع مضاد اكتئاب ثلاثي: سمية قلب وتشنجات',en:'CYP2D6 Inhibitor Raises Tricyclic: Cardiac Toxicity/Seizures'}, mechanism:{ar:'تثبيط التكسير يرفع مستوى ضيق الأمان.',en:'Inhibited clearance raises narrow-index levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-venlafaxine-azole', ingredientsA:['venlafaxine'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يرفع فينلافاكسين: ضغط وQT',en:'Azole Raises Venlafaxine: Hypertension/QT'}, mechanism:{ar:'تثبيط CYP3A4/2D6 يرفع التعرض.',en:'CYP3A4/2D6 inhibition raises exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-duloxetine-fluvoxamine-cipro', ingredientsA:['duloxetine'], ingredientsB:['fluvoxamine', 'ciprofloxacin'], severity:'severe', effect:{ar:'فلوفوكسامين/سيبرو يرفع دولوكسيتين: متلازمة سيروتونين',en:'Fluvoxamine/Cipro Raise Duloxetine: Serotonin Syndrome'}, mechanism:{ar:'تثبيط CYP1A2 القوي يرفع مستوى الدواء بشدة.',en:'Strong CYP1A2 inhibition sharply raises levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-trazodone-azole', ingredientsA:['trazodone'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يرفع ترازودون: هبوط ضغط ونوم وQT',en:'Azole Raises Trazodone: Hypotension/Sedation/QT'}, mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى الدواء.',en:'CYP3A4 inhibition raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-buspirone-azole', ingredientsA:['buspirone'], ingredientsB:['ketoconazole', 'itraconazole', 'erythromycin'], severity:'moderate', effect:{ar:'آزول يرفع بوسبيرون: نوم ودوخة',en:'Azole Raises Buspirone: Sedation/Dizziness'}, mechanism:{ar:'تثبيط CYP3A4 يرفع التعرض بشدة.',en:'CYP3A4 inhibition sharply raises exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-buspirone-inducer', ingredientsA:['buspirone'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف بوسبيرون: فشل علاج القلق',en:'Rifampin Weakens Buspirone: Anxiety Treatment Failure'}, mechanism:{ar:'تحفيز CYP3A4 يخفض مستوى الدواء.',en:'CYP3A4 induction lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-zolpidem-azole', ingredientsA:['zolpidem'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يرفع زولبيديم: نوم مطول وسقوط',en:'Azole Raises Zolpidem: Prolonged Sedation/Falls'}, mechanism:{ar:'تثبيط CYP3A4 يطيل أثر المنوم.',en:'CYP3A4 inhibition prolongs hypnotic effect.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-zolpidem-inducer', ingredientsA:['zolpidem'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف زولبيديم: أرق مستمر',en:'Rifampin Weakens Zolpidem: Persistent Insomnia'}, mechanism:{ar:'تحفيز التكسير يخفض مستوى المنوم.',en:'Induced clearance lowers hypnotic levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-suvorexant-azole', ingredientsA:['suvorexant'], ingredientsB:['ketoconazole', 'itraconazole', 'clarithromycin'], severity:'severe', effect:{ar:'مثبط CYP3A4 يرفع سوفوريكسانت: نوم وتثبيط تنفس',en:'CYP3A Inhibitor Raises Suvorexant: Sedation/Respiratory Depression'}, mechanism:{ar:'تثبيط التكسير يرفع التعرض بشدة.',en:'Inhibited clearance sharply raises exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-melatonin-fluvoxamine', ingredientsA:['melatonin'], ingredientsB:['fluvoxamine'], severity:'moderate', effect:{ar:'فلوفوكسامين يرفع ميلاتونين: نوم نهاري',en:'Fluvoxamine Raises Melatonin: Daytime Sedation'}, mechanism:{ar:'تثبيط CYP1A2 يرفع مستوى الميلاتونين.',en:'CYP1A2 inhibition raises melatonin levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ramelteon-fluvoxamine', ingredientsA:['ramelteon'], ingredientsB:['fluvoxamine'], severity:'severe', effect:{ar:'فلوفوكسامين يرفع راميلتيون: نوم شديد',en:'Fluvoxamine Raises Ramelteon: Severe Sedation'}, mechanism:{ar:'تثبيط CYP1A2 يرفع التعرض عشرات المرات.',en:'CYP1A2 inhibition raises exposure many-fold.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-stimulant-maoi', ingredientsA:['methylphenidate', 'lisdexamfetamine', 'atomoxetine'], ingredientsB:['phenelzine', 'tranylcypromine', 'selegiline', 'linezolid'], severity:'severe', effect:{ar:'منبه + مثبط MAO: أزمة ضغط',en:'Stimulant + MAOI: Hypertensive Crisis'}, mechanism:{ar:'زيادة النورأدرينالين مع منع تكسيره ترفع الضغط بشدة.',en:'Increased noradrenaline plus blocked breakdown sharply raises BP.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-modafinil-contraceptive-cyclosporine', ingredientsA:['modafinil'], ingredientsB:['birth_control', 'cyclosporine'], severity:'severe', effect:{ar:'مودافينيل يضعف منع الحمل وسيكلوسبورين',en:'Modafinil Weakens Contraceptives/Cyclosporine'}, mechanism:{ar:'تحفيز CYP3A4 يخفض مستوياتهما.',en:'CYP3A4 induction lowers their levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-lamotrigine-inducer', ingredientsA:['lamotrigine'], ingredientsB:['rifampin', 'carbamazepine', 'phenytoin'], severity:'moderate', effect:{ar:'محفز إنزيمات يضعف لاموتريجين: تشنجات',en:'Inducer Weakens Lamotrigine: Seizures'}, mechanism:{ar:'تحفيز الجلوكورونيد يخفض مستوى الدواء.',en:'Induced glucuronidation lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-levetiracetam-methotrexate', ingredientsA:['levetiracetam'], ingredientsB:['methotrexate'], severity:'severe', effect:{ar:'ليفيتيراسيتام يرفع ميثوتركسات: سمية نخاع وكبد',en:'Levetiracetam Raises Methotrexate: Marrow/Liver Toxicity'}, mechanism:{ar:'يقلل تصفية الميثوتركسات الكلوية.',en:'Reduces renal methotrexate clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-topiramate-contraceptive', ingredientsA:['topiramate'], ingredientsB:['birth_control'], severity:'moderate', effect:{ar:'توبيرامات يضعف حبوب منع الحمل: حمل غير مقصود',en:'Topiramate Weakens Contraceptives: Unintended Pregnancy'}, mechanism:{ar:'تحفيز إنزيمات بجرعات عالية يخفض الإستروجين.',en:'High-dose enzyme induction lowers estrogen.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-perampanel-inducer', ingredientsA:['perampanel'], ingredientsB:['carbamazepine', 'phenytoin', 'rifampin'], severity:'moderate', effect:{ar:'كاربامازيبين يضعف بيرامبانيل: تشنجات',en:'Carbamazepine Weakens Perampanel: Seizures'}, mechanism:{ar:'تحفيز CYP3A4 يخفض مستوى الدواء بشدة.',en:'CYP3A4 induction sharply lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-brivaracetam-inducer', ingredientsA:['brivaracetam'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف بريفاراسيتام: تشنجات',en:'Rifampin Weakens Brivaracetam: Seizures'}, mechanism:{ar:'تحفيز التكسير يخفض مستوى الدواء.',en:'Induced clearance lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cannabidiol-clobazam', ingredientsA:['cannabidiol'], ingredientsB:['clobazam'], severity:'moderate', effect:{ar:'كانابيديول يرفع كلوبازام: نوم شديد',en:'Cannabidiol Raises Clobazam: Severe Sedation'}, mechanism:{ar:'تثبيط CYP2C19 يرفع المستقلب الفعال.',en:'CYP2C19 inhibition raises active metabolite.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-stiripentol-carbamazepine', ingredientsA:['stiripentol'], ingredientsB:['carbamazepine', 'clobazam'], severity:'moderate', effect:{ar:'ستيريبنتول يرفع كاربامازيبين/كلوبازام: سمية عصبية',en:'Stiripentol Raises Carbamazepine/Clobazam: Neurotoxicity'}, mechanism:{ar:'تثبيط إنزيمات الكبد يرفع مستوياتهما.',en:'Hepatic enzyme inhibition raises their levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-felbamate-phenytoin', ingredientsA:['felbamate'], ingredientsB:['phenytoin'], severity:'severe', effect:{ar:'فيلبامات يرفع فينيتوين: تسمم عصبي',en:'Felbamate Raises Phenytoin: Neurotoxicity'}, mechanism:{ar:'تثبيط CYP2C19 يرفع مستوى الفينيتوين.',en:'CYP2C19 inhibition raises phenytoin levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-vigabatrin-phenytoin', ingredientsA:['vigabatrin'], ingredientsB:['phenytoin'], severity:'moderate', effect:{ar:'فيجاباترين يضعف فينيتوين: تشنجات',en:'Vigabatrin Weakens Phenytoin: Seizures'}, mechanism:{ar:'يخفض مستوى الفينيتوين بآلية غير كاملة الفهم.',en:'Lowers phenytoin levels by incompletely understood mechanism.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-omeprazole-diazepam', ingredientsA:['omeprazole', 'esomeprazole'], ingredientsB:['diazepam'], severity:'moderate', effect:{ar:'أوميبرازول يرفع ديازيبام: نوم مطول',en:'Omeprazole Raises Diazepam: Prolonged Sedation'}, mechanism:{ar:'تثبيط CYP2C19 يقلل تصفية الديازيبام.',en:'CYP2C19 inhibition reduces diazepam clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-esomeprazole-tacrolimus', ingredientsA:['esomeprazole', 'omeprazole'], ingredientsB:['tacrolimus'], severity:'severe', effect:{ar:'أوميبرازول يرفع تاكروليمس: سمية كلى',en:'Omeprazole Raises Tacrolimus: Kidney Toxicity'}, mechanism:{ar:'تثبيط CYP2C19/3A يرفع مستوى التاكروليمس.',en:'CYP2C19/3A inhibition raises tacrolimus levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-cimetidine-lidocaine', ingredientsA:['cimetidine'], ingredientsB:['lidocaine'], severity:'moderate', effect:{ar:'سيميتيدين يرفع ليدوكايين: تشنجات واضطراب نظم',en:'Cimetidine Raises Lidocaine: Seizures/Arrhythmia'}, mechanism:{ar:'تقليل تدفق الكبد وتثبيط التكسير يرفعان المستوى.',en:'Reduced hepatic flow/clearance raises levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-metoclopramide-levodopa', ingredientsA:['metoclopramide'], ingredientsB:['levodopa'], severity:'moderate', effect:{ar:'ميتوكلوبراميد يعاكس ليفودوبا: تفاقم باركنسون',en:'Metoclopramide Opposes Levodopa: Worse Parkinsonism'}, mechanism:{ar:'حصر الدوبامين يعاكس علاج باركنسون.',en:'Dopamine blockade opposes Parkinson treatment.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ondansetron-apomorphine', ingredientsA:['ondansetron'], ingredientsB:['apomorphine'], severity:'severe', effect:{ar:'أوندانسيترون + أبومورفين: هبوط ضغط وإغماء',en:'Ondansetron + Apomorphine: Hypotension/Syncope'}, mechanism:{ar:'هبوط ضغط شديد موثق مع الجمع.',en:'Severe hypotension reported with combination.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-loperamide-azole-quinidine', ingredientsA:['loperamide'], ingredientsB:['ketoconazole', 'itraconazole', 'quinidine'], severity:'severe', effect:{ar:'آزول/كينيدين يرفع لوبيراميد: QT وتوقف قلب',en:'Azole/Quinidine Raise Loperamide: QT/Cardiac Arrest'}, mechanism:{ar:'تثبيط CYP3A4 وP-gp يرفع مستوى اللوبيراميد.',en:'CYP3A4/P-gp inhibition raises loperamide levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sucralfate-digoxin-phenytoin', ingredientsA:['sucralfate'], ingredientsB:['digoxin', 'phenytoin'], severity:'moderate', effect:{ar:'سوكرالفات يضعف ديجوكسين/فينيتوين',en:'Sucralfate Weakens Digoxin/Phenytoin'}, mechanism:{ar:'الارتباط المعوي يقلل امتصاصهما.',en:'Intestinal binding reduces their absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-antacid-digoxin-isoniazid', ingredientsA:['calcium_antacids'], ingredientsB:['digoxin', 'isoniazid'], severity:'moderate', effect:{ar:'مضادات الحموضة تضعف ديجوكسين/أيزونيازيد',en:'Antacids Weaken Digoxin/Isoniazid'}, mechanism:{ar:'تغير حموضة المعدة والارتباط يقللان الامتصاص.',en:'Altered gastric pH/binding reduce absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-orlistat-warfarin', ingredientsA:['orlistat'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'أورليستات + وارفارين: نزيف وارتفاع INR',en:'Orlistat + Warfarin: Bleeding/INR Rise'}, mechanism:{ar:'تقليل امتصاص فيتامين K يزيد أثر الوارفارين.',en:'Reduced vitamin K absorption potentiates warfarin.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-orlistat-antiepileptic', ingredientsA:['orlistat'], ingredientsB:['valproate', 'lamotrigine', 'levetiracetam'], severity:'severe', effect:{ar:'أورليستات يضعف أدوية الصرع: تشنجات',en:'Orlistat Weakens Antiepileptics: Seizures'}, mechanism:{ar:'تقليل امتصاص الأدوية الدهنية الذوبان يخفض مستوياتها.',en:'Reduced lipophilic-drug absorption lowers levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-theophylline-inducer', ingredientsA:['theophylline'], ingredientsB:['rifampin', 'phenobarbital', 'carbamazepine'], severity:'moderate', effect:{ar:'محفز إنزيمات يضعف ثيوفيلين: نوبة ربو',en:'Inducer Weakens Theophylline: Asthma Attack'}, mechanism:{ar:'تحفيز CYP1A2 يخفض مستوى الثيوفيلين.',en:'CYP1A2 induction lowers theophylline levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-montelukast-inducer', ingredientsA:['montelukast'], ingredientsB:['rifampin', 'phenobarbital'], severity:'moderate', effect:{ar:'ريفامبين يضعف مونتيلوكاست: تفاقم ربو',en:'Rifampin Weakens Montelukast: Worse Asthma'}, mechanism:{ar:'تحفيز التكسير يخفض التعرض بشدة.',en:'Induced clearance sharply lowers exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-salbutamol-beta-blocker', ingredientsA:['salbutamol'], ingredientsB:['bisoprolol', 'atenolol', 'metoprolol', 'propranolol'], severity:'severe', effect:{ar:'حاصر بيتا يعاكس سالبوتامول: ضيق شعب شديد',en:'Beta Blocker Opposes Salbutamol: Severe Bronchospasm'}, mechanism:{ar:'حصر مستقبلات بيتا-2 يلغي توسع الشعب.',en:'Beta-2 blockade cancels bronchodilation.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-salbutamol-diuretic', ingredientsA:['salbutamol'], ingredientsB:['furosemide', 'hydrochlorothiazide'], severity:'moderate', effect:{ar:'سالبوتامول + مدر بول: نقص بوتاسيوم واضطراب نظم',en:'Salbutamol + Diuretic: Hypokalemia/Arrhythmia'}, mechanism:{ar:'دفع البوتاسيوم داخل الخلايا مع فقدانه بالبول.',en:'Intracellular potassium shift plus urinary loss.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-formoterol-azole', ingredientsA:['formoterol', 'salmeterol'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يرفع فورموتيرول/سالمترول: QT وخفقان',en:'Azole Raises Formoterol/Salmeterol: QT/Palpitations'}, mechanism:{ar:'تثبيط CYP3A4 يرفع مستوى منبه بيتا.',en:'CYP3A4 inhibition raises beta-agonist levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fexofenadine-inhibitor', ingredientsA:['fexofenadine'], ingredientsB:['erythromycin', 'ketoconazole'], severity:'moderate', effect:{ar:'إريثرومايسين/كيتوكونازول يرفع فيكسوفينادين',en:'Erythromycin/Ketoconazole Raise Fexofenadine'}, mechanism:{ar:'تثبيط P-gp يزيد امتصاص ومستوى الدواء.',en:'P-gp inhibition increases absorption/levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fexofenadine-antacid', ingredientsA:['fexofenadine'], ingredientsB:['calcium_antacids'], severity:'moderate', effect:{ar:'مضادات الحموضة تضعف فيكسوفينادين: استمرار الحساسية',en:'Antacids Weaken Fexofenadine: Persistent Allergy'}, mechanism:{ar:'الارتباط المعوي يقلل الامتصاص.',en:'Intestinal binding reduces absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-hydroxyzine-azole-alcohol', ingredientsA:['hydroxyzine'], ingredientsB:['ketoconazole', 'itraconazole', 'alcohol'], severity:'severe', effect:{ar:'هيدروكسيزين + آزول/كحول: QT ونوم شديد',en:'Hydroxyzine + Azole/Alcohol: QT/Severe Sedation'}, mechanism:{ar:'ارتفاع المستوى مع استطالة QT وتثبيط الجهاز العصبي.',en:'Raised levels with QT prolongation/CNS depression.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-nitrofurantoin-probenecid', ingredientsA:['nitrofurantoin'], ingredientsB:['probenecid'], severity:'moderate', effect:{ar:'بروبنسيد يضعف نيتروفورانتوين ويرفع سميته',en:'Probenecid Weakens Nitrofurantoin and Raises Toxicity'}, mechanism:{ar:'يقلل إخراجه في البول حيث يعمل ويرفع مستواه بالدم.',en:'Reduces urinary excretion where it acts and raises blood levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-nitrofurantoin-fluoroquinolone', ingredientsA:['nitrofurantoin'], ingredientsB:['ciprofloxacin', 'levofloxacin'], severity:'moderate', effect:{ar:'نيتروفورانتوين يعاكس فلوروكينولون: فشل علاج البول',en:'Nitrofurantoin Antagonizes Fluoroquinolones: UTI Failure'}, mechanism:{ar:'تضاد مضاد بكتيري موثق مخبرياً وسريرياً.',en:'Documented antibacterial antagonism.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-fosfomycin-metoclopramide', ingredientsA:['fosfomycin'], ingredientsB:['metoclopramide'], severity:'moderate', effect:{ar:'ميتوكلوبراميد يضعف فوسفومايسين: فشل علاج البول',en:'Metoclopramide Weakens Fosfomycin: UTI Failure'}, mechanism:{ar:'تسريع حركة الأمعاء يقلل الامتصاص.',en:'Accelerated gut motility reduces absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-linezolid-ssri', ingredientsA:['linezolid'], ingredientsB:['sertraline', 'escitalopram', 'fluoxetine', 'paroxetine'], severity:'severe', effect:{ar:'لينيزوليد + SSRI: متلازمة سيروتونين',en:'Linezolid + SSRI: Serotonin Syndrome'}, mechanism:{ar:'تثبيط MAO مع منع إعادة امتصاص السيروتونين يراكمه.',en:'MAO inhibition plus reuptake blockade accumulates serotonin.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-daptomycin-statin', ingredientsA:['daptomycin'], ingredientsB:['simvastatin', 'atorvastatin', 'rosuvastatin'], severity:'moderate', effect:{ar:'دابتومايسين + ستاتين: تلف عضلات',en:'Daptomycin + Statin: Muscle Damage'}, mechanism:{ar:'سمية عضلية متجمعة ترفع CPK.',en:'Additive muscle toxicity raises CPK.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-tigecycline-warfarin', ingredientsA:['tigecycline'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'تيجيسيكلين + وارفارين: نزيف وارتفاع INR',en:'Tigecycline + Warfarin: Bleeding/INR Rise'}, mechanism:{ar:'يقلل تصفية الوارفارين ويغير فلورا الأمعاء.',en:'Reduces warfarin clearance and alters gut flora.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-chloramphenicol-warfarin-phenytoin', ingredientsA:['chloramphenicol'], ingredientsB:['warfarin', 'phenytoin'], severity:'severe', effect:{ar:'كلورامفينيكول يرفع وارفارين/فينيتوين: نزيف وتسمم',en:'Chloramphenicol Raises Warfarin/Phenytoin: Bleeding/Toxicity'}, mechanism:{ar:'تثبيط إنزيمات الكبد يقلل تصفيتهما.',en:'Hepatic enzyme inhibition reduces their clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-isoniazid-rifampin-hepatotoxicity', ingredientsA:['isoniazid'], ingredientsB:['rifampin'], severity:'severe', effect:{ar:'أيزونيازيد + ريفامبين: التهاب كبد شديد',en:'Isoniazid + Rifampin: Severe Hepatitis'}, mechanism:{ar:'سمية كبد متجمعة خاصة كبار السن والكحول.',en:'Additive hepatotoxicity, especially elderly/alcohol.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-pyrazinamide-rifampin', ingredientsA:['pyrazinamide'], ingredientsB:['rifampin'], severity:'severe', effect:{ar:'بيرازيناميد + ريفامبين: التهاب كبد',en:'Pyrazinamide + Rifampin: Hepatitis'}, mechanism:{ar:'سمية كبد متجمعة من علاج السل.',en:'Additive hepatotoxicity from TB therapy.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-ethambutol-antacid', ingredientsA:['ethambutol'], ingredientsB:['calcium_antacids'], severity:'moderate', effect:{ar:'مضادات الحموضة تضعف إيثامبوتول: فشل علاج السل',en:'Antacids Weaken Ethambutol: TB Treatment Failure'}, mechanism:{ar:'الارتباط المعوي يقلل الامتصاص.',en:'Intestinal binding reduces absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-clindamycin-neuromuscular', ingredientsA:['clindamycin'], ingredientsB:['rocuronium', 'vecuronium', 'succinylcholine'], severity:'severe', effect:{ar:'كليندامايسين يقوي مرخيات العضلات: شلل تنفسي مطول',en:'Clindamycin Potentiates Muscle Relaxants: Prolonged Paralysis'}, mechanism:{ar:'حصار عصبي عضلي متجمع يطيل توقف التنفس.',en:'Additive neuromuscular blockade prolongs apnea.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-aminoglycoside-neuromuscular', ingredientsA:['gentamicin', 'amikacin', 'tobramycin'], ingredientsB:['rocuronium', 'vecuronium'], severity:'severe', effect:{ar:'أمينوجليكوزيد يقوي مرخيات العضلات: شلل تنفسي',en:'Aminoglycoside Potentiates Muscle Relaxants: Respiratory Paralysis'}, mechanism:{ar:'يقلل إطلاق الأسيتيل كولين ويقوي الحصار.',en:'Reduces acetylcholine release and potentiates blockade.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-polymyxin-nephrotoxic', ingredientsA:['polymyxin-b', 'colistin'], ingredientsB:['gentamicin', 'amikacin', 'vancomycin'], severity:'severe', effect:{ar:'بوليميكسين/كوليستين + أمينوجليكوزيد/فانكومايسين: فشل كلوي',en:'Polymyxin/Colistin + Aminoglycoside/Vancomycin: Renal Failure'}, mechanism:{ar:'سمية كلى متجمعة شديدة.',en:'Severe additive nephrotoxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amphotericin-cyclosporine', ingredientsA:['amphotericin-b'], ingredientsB:['cyclosporine', 'tacrolimus'], severity:'severe', effect:{ar:'أمفوتريسين + سيكلوسبورين: فشل كلوي',en:'Amphotericin + Cyclosporine: Renal Failure'}, mechanism:{ar:'سمية كلى متجمعة من الدواءين.',en:'Additive nephrotoxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-amphotericin-azole', ingredientsA:['amphotericin-b'], ingredientsB:['fluconazole', 'itraconazole', 'voriconazole'], severity:'moderate', effect:{ar:'آزول يعاكس أمفوتريسين: فشل علاج الفطريات',en:'Azole Antagonizes Amphotericin: Antifungal Failure'}, mechanism:{ar:'تقليل الإرغوستيرول يقلل هدف الأمفوتريسين.',en:'Reduced ergosterol lowers amphotericin target.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-voriconazole-omeprazole', ingredientsA:['voriconazole'], ingredientsB:['omeprazole', 'esomeprazole'], severity:'moderate', effect:{ar:'فوريكونازول وأوميبرازول يرفعان بعضهما: سمية كبد وبصر',en:'Voriconazole/Omeprazole Raise Each Other: Liver/Vision Toxicity'}, mechanism:{ar:'تثبيط CYP2C19 المتبادل يرفع مستوياتهما.',en:'Mutual CYP2C19 inhibition raises levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-posaconazole-ppi', ingredientsA:['posaconazole'], ingredientsB:['omeprazole', 'esomeprazole', 'pantoprazole'], severity:'moderate', effect:{ar:'مثبط مضخة البروتون يضعف بوساكونازول: فشل علاج الفطريات',en:'PPI Weakens Posaconazole: Antifungal Failure'}, mechanism:{ar:'رفع حموضة المعدة يقلل امتصاص المعلّق.',en:'Raised gastric pH reduces suspension absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-terbinafine-inducer', ingredientsA:['terbinafine'], ingredientsB:['rifampin', 'carbamazepine'], severity:'moderate', effect:{ar:'ريفامبين يضعف تيربينافين: فشل علاج الفطريات',en:'Rifampin Weakens Terbinafine: Antifungal Failure'}, mechanism:{ar:'تحفيز التكسير يخفض مستوى الدواء.',en:'Induced clearance lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-terbinafine-warfarin', ingredientsA:['terbinafine'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'تيربينافين + وارفارين: نزيف وارتفاع INR',en:'Terbinafine + Warfarin: Bleeding/INR Rise'}, mechanism:{ar:'يغير أيض الوارفارين وINR.',en:'Alters warfarin metabolism/INR.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-griseofulvin-alcohol', ingredientsA:['griseofulvin'], ingredientsB:['alcohol'], severity:'moderate', effect:{ar:'جريسيوفولفين + كحول: احمرار وخفقان وغثيان',en:'Griseofulvin + Alcohol: Flushing/Palpitations/Nausea'}, mechanism:{ar:'تفاعل شبيه بالديسلفيرام موثق.',en:'Documented disulfiram-like reaction.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-acyclovir-mycophenolate', ingredientsA:['acyclovir', 'valacyclovir'], ingredientsB:['mycophenolate'], severity:'moderate', effect:{ar:'أسيكلوفير وميكوفينولات يرفعان بعضهما: سمية نخاع وكلى',en:'Acyclovir/Mycophenolate Raise Each Other: Marrow/Kidney Toxicity'}, mechanism:{ar:'تنافس الإخراج الكلوي يرفع مستوياتهما.',en:'Competing renal excretion raises levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-valacyclovir-nephrotoxic', ingredientsA:['valacyclovir', 'acyclovir'], ingredientsB:['tacrolimus', 'cyclosporine', 'gentamicin'], severity:'severe', effect:{ar:'أسيكلوفير + دواء مجهد للكلى: فشل كلوي',en:'Acyclovir + Nephrotoxic Drug: Renal Failure'}, mechanism:{ar:'ترسب بلورات مع سمية كلى متجمعة.',en:'Crystal precipitation plus additive nephrotoxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-oseltamivir-probenecid', ingredientsA:['oseltamivir'], ingredientsB:['probenecid'], severity:'moderate', effect:{ar:'بروبنسيد يرفع أوسيلتاميفير: غثيان وسمية',en:'Probenecid Raises Oseltamivir: Nausea/Toxicity'}, mechanism:{ar:'تقليل الإخراج الكلوي يرفع المستقلب الفعال.',en:'Reduced renal excretion raises active metabolite.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-atazanavir-antacid', ingredientsA:['atazanavir'], ingredientsB:['calcium_antacids'], severity:'severe', effect:{ar:'مضادات الحموضة تضعف أتازانافير: فشل HIV',en:'Antacids Weaken Atazanavir: HIV Failure'}, mechanism:{ar:'رفع حموضة المعدة يقلل ذوبان وامتصاص الدواء.',en:'Raised gastric pH reduces dissolution/absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-protease-inhibitor-azole', ingredientsA:['darunavir', 'lopinavir-ritonavir', 'atazanavir'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'مثبط بروتياز وآزول يرفعان بعضهما: سمية كبد وQT',en:'Protease Inhibitor/Azole Raise Each Other: Liver/QT Toxicity'}, mechanism:{ar:'تثبيط CYP3A4 المتبادل يرفع مستوياتهما.',en:'Mutual CYP3A4 inhibition raises levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-maraviroc-inducer', ingredientsA:['maraviroc'], ingredientsB:['rifampin', 'carbamazepine', 'efavirenz'], severity:'severe', effect:{ar:'محفز إنزيمات يضعف مارافيروك: فشل HIV',en:'Inducer Weakens Maraviroc: HIV Failure'}, mechanism:{ar:'تحفيز CYP3A4 يخفض مستوى الدواء بشدة.',en:'CYP3A4 induction sharply lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-maraviroc-azole', ingredientsA:['maraviroc'], ingredientsB:['ketoconazole', 'itraconazole', 'clarithromycin'], severity:'moderate', effect:{ar:'مثبط CYP3A4 يرفع مارافيروك: هبوط ضغط وكبد',en:'CYP3A Inhibitor Raises Maraviroc: Hypotension/Liver Effects'}, mechanism:{ar:'تثبيط التكسير يرفع مستوى الدواء.',en:'Inhibited clearance raises drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-isotretinoin-vitamin-a', ingredientsA:['isotretinoin'], ingredientsB:['vitamin-a'], severity:'severe', effect:{ar:'إيزوتريتينوين + فيتامين A: سمية وارتفاع ضغط المخ',en:'Isotretinoin + Vitamin A: Toxicity/Intracranial Hypertension'}, mechanism:{ar:'تجمع الريتينويد يسبب فرط فيتامين A.',en:'Additive retinoid causes hypervitaminosis A.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-acitretin-methotrexate', ingredientsA:['acitretin'], ingredientsB:['methotrexate'], severity:'severe', effect:{ar:'أسيتريتين + ميثوتركسات: التهاب كبد شديد',en:'Acitretin + Methotrexate: Severe Hepatitis'}, mechanism:{ar:'سمية كبد متجمعة من الدواءين.',en:'Additive hepatotoxicity.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-acitretin-tetracycline', ingredientsA:['acitretin'], ingredientsB:['doxycycline', 'tetracycline'], severity:'severe', effect:{ar:'أسيتريتين + تتراسيكلين: ارتفاع ضغط المخ وفقدان بصر',en:'Acitretin + Tetracycline: Intracranial Hypertension/Vision Loss'}, mechanism:{ar:'كلاهما يرفع ضغط السائل المخي.',en:'Both raise intracranial pressure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sirolimus-everolimus-azole', ingredientsA:['sirolimus', 'everolimus'], ingredientsB:['ketoconazole', 'itraconazole', 'voriconazole'], severity:'severe', effect:{ar:'آزول يرفع سيروليمس/إيفيروليمس: سمية كلى ونخاع',en:'Azole Raises Sirolimus/Everolimus: Kidney/Marrow Toxicity'}, mechanism:{ar:'تثبيط CYP3A4 القوي يرفع التعرض بشدة.',en:'Strong CYP3A4 inhibition sharply raises exposure.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-leflunomide-inducer', ingredientsA:['leflunomide'], ingredientsB:['rifampin'], severity:'moderate', effect:{ar:'ريفامبين يرفع مستقلب ليفلونوميد: سمية كبد ونخاع',en:'Rifampin Raises Leflunomide Metabolite: Liver/Marrow Toxicity'}, mechanism:{ar:'يزيد تكوين المستقلب الفعال تيريفلونوميد.',en:'Increases active teriflunomide formation.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sulfasalazine-warfarin', ingredientsA:['sulfasalazine'], ingredientsB:['warfarin'], severity:'severe', effect:{ar:'سلفاسالازين + وارفارين: نزيف وارتفاع INR',en:'Sulfasalazine + Warfarin: Bleeding/INR Rise'}, mechanism:{ar:'تثبيط أيض الوارفارين وفلورا الأمعاء يرفعان INR.',en:'Inhibited warfarin metabolism/gut flora raise INR.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-sulfasalazine-methotrexate', ingredientsA:['sulfasalazine'], ingredientsB:['methotrexate'], severity:'severe', effect:{ar:'سلفاسالازين + ميثوتركسات: تثبيط نخاع وكبد',en:'Sulfasalazine + Methotrexate: Marrow/Liver Suppression'}, mechanism:{ar:'سمية نخاع وكبد ونقص فولات متجمعة.',en:'Additive marrow/liver toxicity and folate depletion.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-hydroxychloroquine-insulin', ingredientsA:['hydroxychloroquine'], ingredientsB:['insulin-glargine', 'gliclazide', 'glimepiride'], severity:'moderate', effect:{ar:'هيدروكسي كلوروكين يقوي أدوية السكر: هبوط سكر',en:'Hydroxychloroquine Potentiates Diabetes Drugs: Hypoglycemia'}, mechanism:{ar:'يزيد حساسية الأنسولين ويقلل تكسيره.',en:'Increases insulin sensitivity and reduces degradation.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-hydroxychloroquine-cyclosporine', ingredientsA:['hydroxychloroquine'], ingredientsB:['cyclosporine'], severity:'severe', effect:{ar:'هيدروكسي كلوروكين يرفع سيكلوسبورين: سمية كلى',en:'Hydroxychloroquine Raises Cyclosporine: Kidney Toxicity'}, mechanism:{ar:'يقلل تصفية السيكلوسبورين.',en:'Reduces cyclosporine clearance.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-penicillamine-iron-antacid', ingredientsA:['penicillamine'], ingredientsB:['iron', 'calcium_antacids'], severity:'moderate', effect:{ar:'الحديد/مضادات الحموضة تضعف بنيسيلامين',en:'Iron/Antacids Weaken Penicillamine'}, mechanism:{ar:'الارتباط المعوي يقلل الامتصاص بشدة.',en:'Intestinal binding sharply reduces absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-deferoxamine-vitamin-c', ingredientsA:['deferoxamine'], ingredientsB:['vitamin-c'], severity:'severe', effect:{ar:'ديفيروكسامين + فيتامين C بجرعة عالية: فشل قلب',en:'Deferoxamine + High-Dose Vitamin C: Heart Failure'}, mechanism:{ar:'زيادة الحديد الحر السام لعضلة القلب.',en:'Increased free iron toxic to myocardium.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-deferasirox-inducer', ingredientsA:['deferasirox'], ingredientsB:['rifampin', 'carbamazepine', 'phenytoin'], severity:'moderate', effect:{ar:'محفز إنزيمات يضعف ديفيراسيروكس: تراكم حديد',en:'Inducer Weakens Deferasirox: Iron Accumulation'}, mechanism:{ar:'تحفيز الجلوكورونيد يخفض مستوى الدواء.',en:'Induced glucuronidation lowers drug levels.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-eltrombopag-minerals', ingredientsA:['eltrombopag'], ingredientsB:['iron', 'calcium_antacids', 'dairy'], severity:'moderate', effect:{ar:'المعادن تضعف إلترومبوباج: استمرار نقص الصفائح',en:'Minerals Weaken Eltrombopag: Persistent Thrombocytopenia'}, mechanism:{ar:'الارتباط المعدني يقلل الامتصاص بشدة.',en:'Metal chelation sharply reduces absorption.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-epoetin-ace', ingredientsA:['epoetin-alfa', 'darbepoetin'], ingredientsB:['enalapril', 'lisinopril', 'ramipril'], severity:'moderate', effect:{ar:'إيبويتين + مثبط ACE: بوتاسيوم وضغط ومقاومة علاج',en:'Epoetin + ACE Inhibitor: Potassium/BP/Treatment Resistance'}, mechanism:{ar:'مثبط ACE قد يضعف الاستجابة ويرفع البوتاسيوم والضغط.',en:'ACE inhibition may blunt response and raise potassium/BP.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
 { id:'pair-filgrastim-lithium', ingredientsA:['filgrastim'], ingredientsB:['lithium'], severity:'moderate', effect:{ar:'فيلجراستيم + ليثيوم: ارتفاع شديد لكريات الدم البيضاء',en:'Filgrastim + Lithium: Marked Leukocytosis'}, mechanism:{ar:'تحفيز نخاع متجمع يرفع العدلات بشدة.',en:'Additive marrow stimulation sharply raises neutrophils.'}, management:{ar:'راجع الطبيب أو الصيدلي قبل الجمع، وراقب الأعراض والتحاليل المناسبة، ولا توقف دواءً مزمناً من نفسك.',en:'Prescriber/pharmacist review before combining; monitor symptoms/labs; do not stop chronic therapy yourself.'}, nursingTip:{ar:'إرشاد تمريضي: وثق الأدوية وراقب الأعراض وأبلغ الطبيب فوراً، ولا توقف دواءً مزمناً من نفسك.',en:'Nursing: Document co-medications, monitor, escalate; do not stop chronic therapy yourself.'}, source:INTERACTION_SOURCES.medlineplus_fda },
];

/**
 * Symmetric lookup of a documented active-ingredient pair rule.
 * Returns `undefined` when no rule is documented — callers must treat that
 * pair as unknown/incomplete, never as proven safe.
 */
export function findActiveIngredientInteractionRule(
 idA: string,
 idB: string
): ActiveIngredientInteractionRule | undefined {
 const tokensA = expandIngredientTokens(idA);
 const tokensB = expandIngredientTokens(idB);
 if (tokensA.size === 0 || tokensB.size === 0) return undefined;
 return ACTIVE_INGREDIENT_INTERACTION_RULES.find((rule) => {
 const aMatches = rule.ingredientsA.some((t) => tokensA.has(t));
 const bMatches = rule.ingredientsB.some((t) => tokensB.has(t));
 const aMatchesReverse = rule.ingredientsA.some((t) => tokensB.has(t));
 const bMatchesReverse = rule.ingredientsB.some((t) => tokensA.has(t));
 return (aMatches && bMatches) || (aMatchesReverse && bMatchesReverse);
 });
}

/**
 * Resolves an evidence-supported interaction rule for an antibiotic + target substance/co-medication.
 * First checks exact rules in `RULES`, then checks validated class-based pharmacokinetic/pharmacodynamic rules.
 * Returns `undefined`when no rule is documented for the pair (never fabricates interactions).
 */
export function findInteractionRule(
 antibioticId: string,
 targetIdOrAlias: string
): InteractionRule | undefined {
 const abx = (antibioticId || '').toLowerCase().trim();
 const targetId = resolveTargetId(targetIdOrAlias) || (targetIdOrAlias || '').toLowerCase().trim();
 if (!abx || !targetId) return undefined;

 // 1. Direct exact rule lookup
 const exact = RULES.find((r) => r.antibioticId === abx && r.targetId === targetId);
 if (exact) {
 return {
 ...exact,
 source: exact.source || INTERACTION_SOURCES.medlineplus_fda,
 };
 }

 // 2. Validated class-level rules shared across Interactions and PrescriptionRadar
 const isQuinolone = QUINOLONE_IDS.has(abx);
 const isTetracycline = TETRACYCLINE_IDS.has(abx);
 const isMacrolide = MACROLIDE_IDS.has(abx);
 const isMetro = NITROIMIDAZOLE_IDS.has(abx);
 const isAminoglycoside = AMINOGLYCOSIDE_IDS.has(abx);
 const isPenicillin = PENICILLIN_IDS.has(abx);

 if (targetId === 'dairy') {
 if (isQuinolone || isTetracycline) {
 return {
 antibioticId: abx,
 targetId,
 severity: 'moderate',
 title: {
 ar: 'تفاعل متوسط: تعارض امتصاص قوي مع الكالسيوم ومنتجات الألبان (Chelation)',
 en: 'Moderate: Major Absorption Chelation with Dairy & Calcium — Separate by 2 Hours',
 },
 mechanism: {
 ar: 'أيونات الكالسيوم في الحليب ومنتجات الألبان ترتبط بالمضاد الحيوي في المعدة وتقلل امتصاصه بنسبة تصل إلى 50%.',
 en: 'Calcium ions in dairy bind to this antibiotic in the gut, reducing systemic absorption by up to 50%.',
 },
 management: {
 ar: 'افصل بين جرعة المضاد الحيوي ومنتجات الألبان أو الكالسيوم بساعتين على الأقل قبلها أو 4 ساعات بعدها.',
 en: 'Separate this antibiotic from dairy products by at least 2 hours before or 4 hours after.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: يُبلع القرص مع كوب ماء كامل وليس مع الحليب.',
 en: 'Nursing Stewardship: Administer with a full glass of water, never with milk.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 }

 if (targetId === 'iron') {
 if (isQuinolone || isTetracycline || abx === 'cefdinir') {
 return {
 antibioticId: abx,
 targetId,
 severity: 'moderate',
 title: {
 ar: 'تفاعل متوسط: فصل زمني إلزامي عن مكملات الحديد والزنك (2–4 ساعات)',
 en: 'Moderate: Mandatory 2–4 Hour Separation from Iron & Zinc Supplements',
 },
 mechanism: {
 ar: 'أيونات الحديد والزنك ترتبط كيميائياً بالمضاد الحيوي في الجهاز الهضمي وتمنع امتصاصه.',
 en: 'Iron and zinc ions strongly chelate this antibiotic in the GI tract, markedly reducing bioavailability.',
 },
 management: {
 ar: 'تناول مكملات الحديد أو الزنك بعد جرعة المضاد الحيوي بـ 3 إلى 4 ساعات على الأقل (أو قبلها بساعتين).',
 en: 'Take iron or zinc supplements at least 3–4 hours after (or 2 hours before) your antibiotic dose.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: راجع مكملات الأنيميا والفيتامينات المتعددة واضبط جدول إعطائها بعيداً عن المضاد.',
 en: 'Nursing Assessment: Screen for multivitamins/iron and separate administration times.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 }

 if (targetId === 'calcium_antacids') {
 if (isQuinolone || isTetracycline || isMacrolide || abx === 'cefuroxime') {
 return {
 antibioticId: abx,
 targetId,
 severity: 'moderate',
 title: {
 ar: 'تفاعل متوسط: مضادات الحموضة ومكملات الكالسيوم تقلل امتصاص المضاد الحيوي',
 en: 'Moderate: Antacids & Calcium Supplements Reduce Antibiotic Absorption',
 },
 mechanism: {
 ar: 'أملاح الألومنيوم والمغنيسيوم والكالسيوم تقلل امتصاص هذا المضاد الحيوي وتضعف تركيزه العلاجي في الدم.',
 en: 'Aluminum, magnesium, and calcium salts reduce the gastrointestinal bioavailability of this antibiotic.',
 },
 management: {
 ar: 'يجب الفصل ساعتين على الأقل قبل أو 4 ساعات بعد جرعة المضاد الحيوي.',
 en: 'Separate antacids/calcium by at least 2 hours before or 4 hours after the antibiotic dose.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: اسأل المريض عن استخدام أدوية الحموضة أو الفوار ونظم مواعيدها بعيداً عن المضاد.',
 en: 'Nursing Guidance: Check for OTC antacids and schedule them away from antibiotic doses.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 }

 if (targetId === 'nsaids') {
 if (isQuinolone || isAminoglycoside || abx === 'vancomycin') {
 return {
 antibioticId: abx,
 targetId,
 severity: 'severe',
 title: {
 ar: 'تعارض خطير: تجنب الجمع مع المسكنات المضادة للالتهاب (NSAIDs)',
 en: 'Severe Warning: Avoid Combining with NSAID Painkillers',
 },
 mechanism: {
 ar: isQuinolone
 ? 'الجمع بين الفلوروكينولونات والمسكنات (كتافلام/بروفين) يزيد خطر تنبيه الجهاز العصبي والتشنجات والإجهاد الكلوي.'
 : 'الجمع بين هذا المضاد الحيوي والمسكنات غير الستيرويدية يضاعف خطر السمية الكلوية والقصور الكلوي الحاد.',
 en: isQuinolone
 ? 'Combining fluoroquinolones with NSAIDs increases CNS excitation/seizure risk and renal strain.'
 : 'Combining this antibiotic with NSAIDs synergistically increases nephrotoxicity risk.',
 },
 management: {
 ar: 'راجع الطبيب المعالج أو الصيدلي قبل الجمع بينهما؛ يُفضل استخدام الباراسيتامول لتسكين الألم أو الحرارة عند اللزوم.',
 en: 'Consult your prescribing doctor or pharmacist before combining; paracetamol is preferred for pain/fever if needed.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: تجنب إعطاء المسكنات غير الستيرويدية روتينياً وراقب وظائف الكلى.',
 en: 'Nursing Alert: Avoid routine NSAID co-administration and monitor renal function.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 }

 if (targetId === 'warfarin') {
 if (isMetro || isMacrolide || isQuinolone || abx === 'co-trimoxazole'|| abx === 'cefoperazone-sulbactam') {
 return {
 antibioticId: abx,
 targetId,
 severity: 'severe',
 title: {
 ar: 'تفاعل خطير: يرفع سيولة الدم (INR) ويضاعف خطر النزيف',
 en: 'Severe Interaction: Elevates INR & Bleeding Risk with Warfarin',
 },
 mechanism: {
 ar: 'يثبط هذا المضاد الحيوي تكسير الوارفارين في الكبد أو يؤثر على عوامل التجلط، مما يضاعف خطر النزيف الحاد.',
 en: 'This antibiotic inhibits hepatic warfarin metabolism or alters coagulation flora, sharply increasing bleeding risk.',
 },
 management: {
 ar: 'يجب مراجعة الطبيب المعالج فوراً لقياس سيولة الدم (INR) وضبط الجرعة تحت إشراف طبي دقيق.',
 en: 'Consult your physician promptly for close INR monitoring and potential anticoagulant adjustment.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: راقب أي علامات نزيف باللثة أو كدمات بالجلد وأبلغ الطبيب فوراً.',
 en: 'Nursing Assessment: Monitor closely for bruising, gum bleeding, or melena.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 // General antibiotic + warfarin caution
 if (ANTIMICROBIAL_IDS.has(abx)) {
 return {
 antibioticId: abx,
 targetId,
 severity: 'moderate',
 title: {
 ar: 'تنبيه: راقب تحليل السيولة (INR) عند استخدام أي مضاد حيوي مع الوارفارين',
 en: 'Moderate Caution: Monitor INR During Any Antibiotic Course with Warfarin',
 },
 mechanism: {
 ar: 'المضادات الحيوية قد تقلل البكتيريا المعوية المنتجة لفيتامين K مما قد يغير مستوى سيولة الدم (INR).',
 en: 'Antibiotics can alter gut vitamin K-producing flora and infection itself can shift INR levels.',
 },
 management: {
 ar: 'أبلغ الطبيب المعالج لمتابعة تحليل السيولة (INR) أثناء الكورس العلاجي.',
 en: 'Inform your prescribing physician so INR can be monitored during therapy.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: راجع أحدث تحليل INR للمريض وراقب علامات النزيف.',
 en: 'Nursing Note: Verify recent INR values and observe for bleeding signs.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 }

 if (targetId === 'statins') {
 if (abx === 'clarithromycin'|| abx === 'erythromycin') {
 return {
 antibioticId: abx,
 targetId,
 severity: 'severe',
 title: {
 ar: 'تفاعل خطير (CYP3A4): خطر انحلال العضلات مع أدوية الكوليسترول',
 en: 'Severe CYP3A4 Interaction: Myopathy & Rhabdomyolysis Risk with Statins',
 },
 mechanism: {
 ar: 'كلاريثرومايسين وإريثرومايسين يثبطان بشدة إنزيم CYP3A4 المسؤول عن تكسير أدوية الكوليسترول (مثل سيمفاستاتين وأتورفاستاتين).',
 en: 'Clarithromycin and erythromycin strongly inhibit CYP3A4 statin metabolism, risking severe myopathy.',
 },
 management: {
 ar: 'استشر الطبيب المعالج أو الصيدلي قبل تناولهما معاً؛ غالباً يلزم إيقاف الستاتين مؤقتاً أثناء كورس المضاد.',
 en: 'Consult your prescribing doctor or pharmacist before combining; temporary statin hold is often required.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: نبه المريض لمراجعة الطبيب فوراً عند الشعور بألم أو ضعف غير مبرر بالعضلات.',
 en: 'Nursing Alert: Instruct patient to report muscle pain, tenderness, or dark urine immediately.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 }

 if (targetId === 'allopurinol') {
 if (isPenicillin && (abx === 'amoxicillin'|| abx === 'amoxicillin-clavulanic-acid'|| abx === 'ampicillin-sulbactam')) {
 return {
 antibioticId: abx,
 targetId,
 severity: 'moderate',
 title: {
 ar: 'تفاعل متوسط: زيادة احتمالية ظهور الطفح الجلدي مع ألوبيورينول',
 en: 'Moderate: Increased Risk of Skin Rash with Allopurinol',
 },
 mechanism: {
 ar: 'الجمع بين مركبات الأمينوبنسلين (أموكسيسيلين/أمبيسيلين) وألوبيورينول يزيد من معدل حدوث الطفح الجلدي.',
 en: 'Concurrent use of aminopenicillins and allopurinol increases the incidence of skin rashes.',
 },
 management: {
 ar: 'راقب الجلد وأبلغ الطبيب المعالج إذا ظهر أي طفح جلدي أو حكة.',
 en: 'Monitor skin and consult your physician if a rash develops.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: تابع حالة الجلد لدى مرضى النقرس الذين يتناولون الأموكسيسيلين أو الأمبيسيلين.',
 en: 'Nursing Assessment: Monitor skin integrity in patients taking allopurinol with aminopenicillins.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 };
 }
 }

 if (targetId === 'probiotics'&& ANTIMICROBIAL_IDS.has(abx)) {
 return {
 antibioticId: abx,
 targetId,
 severity: 'safe',
 title: {
 ar: 'إرشاد: ممتاز لحماية الأمعاء — بشرط الفصل ساعتين عن جرعة المضاد',
 en: 'Guidance: Beneficial for Gut Flora — Must Separate by 2 Hours',
 },
 mechanism: {
 ar: 'تناول البروبيوتيك في نفس لحظة المضاد الحيوي يؤدي لقتل البكتيريا النافعة قبل استفادة الأمعاء منها.',
 en: 'Taking probiotics simultaneously with the antibiotic inactivates the live beneficial bacteria.',
 },
 management: {
 ar: 'تناول البروبيوتيك أو الزبادي بعد جرعة المضاد الحيوي بساعتين على الأقل.',
 en: 'Take probiotics or yogurt at least 2 hours after your antibiotic dose.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: جدولة البروبيوتيك في منتصف المسافة بين جرعات المضاد.',
 en: 'Nursing Tip: Schedule probiotics midway between antibiotic doses.',
 },
 source: INTERACTION_SOURCES.who_aware,
 };
 }

 if (targetId === 'paracetamol'&& ANTIMICROBIAL_IDS.has(abx)) {
 return {
 antibioticId: abx,
 targetId,
 severity: 'safe',
 title: {
 ar: 'لا يوجد تداخل دوائي معروف مع الباراسيتامول عند الاستخدام بالجرعة المقررة',
 en: 'No Known Direct Interaction with Paracetamol at Recommended Doses',
 },
 mechanism: {
 ar: 'لا يتعارض الباراسيتامول مع امتصاص هذا المضاد الحيوي عند استخدامه وفق إرشادات الطبيب أو الصيدلي.',
 en: 'Paracetamol does not block the absorption of this antibiotic when used as directed by a clinician.',
 },
 management: {
 ar: 'يُستخدم عند اللزوم فقط وفق تعليمات الطبيب أو الصيدلي مع عدم تجاوز الجرعة اليومية الآمنة.',
 en: 'Use only as directed by your doctor or pharmacist without exceeding safe daily limits.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: تأكد من عدم تكرار تناول أكثر من مستحضر لنزلات البرد يحتوي على الباراسيتامول.',
 en: 'Nursing Note: Ensure patient is not taking multiple OTC cold products containing paracetamol.',
 },
 source: INTERACTION_SOURCES.eda_stewardship,
 };
 }

 if (targetId === 'birth_control'&& ANTIMICROBIAL_IDS.has(abx)) {
 return {
 antibioticId: abx,
 targetId,
 severity: 'moderate',
 title: {
 ar: 'تنبيه: الحذر في حال حدوث قيء أو إسهال شديد مع أقراص منع الحمل',
 en: 'Caution: Backup Advice if Severe Vomiting or Diarrhea Occurs',
 },
 mechanism: {
 ar: 'المضادات الحيوية غير الريفامايسينية لا تبطل مفعول أقراص منع الحمل مباشرة، لكن القيء أو الإسهال الشديد قد يمنع امتصاص القرص.',
 en: 'Non-rifamycin antibiotics do not directly induce contraceptive metabolism, but severe GI upset can impair pill absorption.',
 },
 management: {
 ar: 'استمري على قرص منع الحمل في موعده الثابت، واستشيري الطبيب أو الصيدلي بشأن وسيلة إضافية إذا حدث قيء أو إسهال شديد.',
 en: 'Continue taking your pill at its fixed time and consult your clinician regarding backup protection if severe vomiting/diarrhea occurs.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: طمأنة المريضة وتوضيح أهمية ثبات الموعد ومراقبة الأعراض الهضمية.',
 en: 'Nursing Education: Counsel on adherence and GI absorption precautions.',
 },
 source: INTERACTION_SOURCES.who_aware,
 };
 }

 // 3. Documented active-ingredient pair rules (non-antibiotic combinations,
 // e.g. warfarin + aspirin). Symmetric: either argument order matches.
 const pairRule = findActiveIngredientInteractionRule(abx, targetId);
 if (pairRule) {
 return {
 antibioticId: abx,
 targetId,
 severity: pairRule.severity,
 title: pairRule.effect,
 mechanism: pairRule.mechanism,
 management: pairRule.management,
 nursingTip: pairRule.nursingTip,
 source: pairRule.source,
 };
 }

 // No documented rule: unknown pair. Callers must report this as an
 // incomplete/unverified check, never as proven safe.
 return undefined;
}

/**
 * Validated antibiotic–antibiotic interaction rules when two systemic antibiotics are combined.
 */
export const ANTIBIOTIC_PAIR_RULES: AntibioticPairInteractionRule[] = [
 {
 id: 'abx-pair-qt-macrolide-quinolone',
 appliesTo: (a, b) =>
 (MACROLIDE_IDS.has(a) && QUINOLONE_IDS.has(b)) ||
 (QUINOLONE_IDS.has(a) && MACROLIDE_IDS.has(b)),
 severity: 'severe',
 title: {
 ar: 'تداخل دوائي خطير: خطر مضاعف لاضطراب كهرباء القلب (استطالة فترة QT)',
 en: 'Severe Drug–Drug Interaction: Additive QT Interval Prolongation Risk',
 },
 mechanism: {
 ar: 'الجمع بين مضاد من عائلة الماكروليد (مثل أزيثرومايسين/كلاريثرومايسين) ومضاد من عائلة الفلوروكينولون (مثل سيبروفلوكساسين/ليفوفلوكساسين/موكسيفلوكساسين) يزيد من خطر استطالة فترة QT واضطراب نظم القلب.',
 en: 'Combining a macrolide with a fluoroquinolone produces additive cardiac repolarization delay (QT prolongation), increasing arrhythmia risk.',
 },
 management: {
 ar: 'يجب مراجعة الطبيب المعالج أو الصيدلي فوراً قبل تناول هذين المضادين معاً لتقييم الضرورة السريرية وتخطيط القلب.',
 en: 'Consult the prescribing physician or pharmacist promptly before combining these two antibiotics.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: راقب نبض المريض وتأكد من مراجعة الطبيب خاصة لدى مرضى القلب أو نقص البوتاسيوم.',
 en: 'Nursing Alert: Check baseline cardiac history/electrolytes and verify dual-antibiotic order with prescriber.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'abx-pair-nephro-aminoglycoside-vanco-ceph',
 appliesTo: (a, b) =>
 (AMINOGLYCOSIDE_IDS.has(a) && (b === 'vancomycin'|| b === 'cephalexin'|| b === 'cefuroxime'|| b === 'ceftriaxone'|| b === 'cefotaxime'|| b === 'cefepime')) ||
 (AMINOGLYCOSIDE_IDS.has(b) && (a === 'vancomycin'|| a === 'cephalexin'|| a === 'cefuroxime'|| a === 'ceftriaxone'|| a === 'cefotaxime'|| a === 'cefepime')),
 severity: 'severe',
 title: {
 ar: 'تداخل دوائي خطير: زيادة خطر السمية الكلوية والسمعية (Nephrotoxicity)',
 en: 'Severe Drug–Drug Interaction: Additive Nephrotoxicity Risk',
 },
 mechanism: {
 ar: 'الجمع بين الأمينوجليكوزيدات (جنتامايسين/أميكاسين) والفانكومايسين أو السيفالوسبورينات الوريدية يزيد من الإجهاد الكلوي التراكمي.',
 en: 'Concomitant administration of aminoglycosides with vancomycin or cephalosporins increases cumulative nephrotoxicity risk.',
 },
 management: {
 ar: 'يُعطى فقط تحت إشراف طبي دقيق بالمستشفيات مع المراقبة المستمرة لوظائف الكلى (الكرياتينين) ومستوى الدواء.',
 en: 'Requires strict clinical supervision with serial serum creatinine and therapeutic drug monitoring.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: لا تخلط الأمينوجليكوزيدات مع مضادات بيتا-لاكتام في نفس المحلول الوريدي، وراقب كمية البول.',
 en: 'Nursing Standard: Never mix aminoglycosides and beta-lactams in the same IV bag/line; monitor urine output.',
 },
 source: INTERACTION_SOURCES.medlineplus_fda,
 },
 {
 id: 'abx-pair-antagonism-tetracycline-penicillin',
 appliesTo: (a, b) =>
 (TETRACYCLINE_IDS.has(a) && PENICILLIN_IDS.has(b)) ||
 (PENICILLIN_IDS.has(a) && TETRACYCLINE_IDS.has(b)),
 severity: 'moderate',
 title: {
 ar: 'تعارض دوائي محتمل: تضاد بين مضاد قاتل للبكتيريا ومضاد مثبط لنموها',
 en: 'Moderate Drug–Drug Caution: Potential Bacteriostatic–Bactericidal Antagonism',
 },
 mechanism: {
 ar: 'التتراسيكلينات (كالدوكسيسيكلين) تثبط تكاثر البكتيريا بينما تحتاج البنسلينات إلى بكتيريا في طور الانقسام النشط لتدمير جدارها الخلوي.',
 en: 'Bacteriostatic tetracyclines can theoretically antagonize the cell-wall bactericidal activity of penicillins in certain infections.',
 },
 management: {
 ar: 'راجع الطبيب المعالج أو الصيدلي للتأكد مما إذا كان الجمع بينهما مقصوداً لحالة خاصة أم يجب الاكتفاء بأحدهما.',
 en: 'Verify with the prescribing physician or pharmacist whether concurrent use is intended.',
 },
 nursingTip: {
 ar: 'إرشاد تمريضي: تأكد من عدم تناول المريض لمضاد قديم متبقٍ بالمنزل مع الروشتة الجديدة.',
 en: 'Nursing Check: Ensure the patient is not self-medicating with leftover antibiotics alongside a new prescription.',
 },
 source: INTERACTION_SOURCES.eda_stewardship,
 },
];

export const COMMON_QUICK_CHECKS = [
 { antibioticId: 'ciprofloxacin', targetId: 'dairy', label: { ar: 'سيبروفلوكساسين + الحليب ومنتجات الألبان', en: 'Ciprofloxacin + Dairy'} },
 { antibioticId: 'metronidazole', targetId: 'alcohol', label: { ar: 'فلاجيل (ميترونيدازول) + المشروبات الكحولية', en: 'Flagyl + Alcohol'} },
 { antibioticId: 'amoxicillin-clavulanic-acid', targetId: 'birth_control', label: { ar: 'أوجمنتين + حبوب منع الحمل', en: 'Augmentin + Birth Control'} },
 { antibioticId: 'doxycycline', targetId: 'iron', label: { ar: 'دوكسيسيكلين + مكملات الحديد', en: 'Doxycycline + Iron'} },
 { antibioticId: 'clarithromycin', targetId: 'statins', label: { ar: 'كلاسيد + أدوية الكوليسترول (الستاتينات)', en: 'Klacid + Statins'} },
 { antibioticId: 'amoxicillin-clavulanic-acid', targetId: 'probiotics', label: { ar: 'أوجمنتين + الزبادي والبروبيوتيك', en: 'Augmentin + Probiotics'} },
 { antibioticId: 'warfarin', targetId: 'aspirin', label: { ar: 'وارفارين (ماريفان) + أسبرين', en: 'Warfarin + Aspirin'} },
 { antibioticId: 'clopidogrel', targetId: 'omeprazole', label: { ar: 'كلوبيدوجريل (بلافيكس) + أوميبرازول', en: 'Clopidogrel + Omeprazole'} },
];
