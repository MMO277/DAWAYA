/**
 * Core interaction types, sources, targets and antibiotic rules.
 * The large documented active-ingredient pair rules live in
 * `interactionsRulesShard*.ts` so each shard is its own cached chunk;
 * `interactionsData.ts` is the facade that recombines them.
 */
import { Bi, Source } from './types';
import { ACTIVE_INGREDIENTS } from './egyptianDrugDatabase';
import { resolveInteractionIngredientCode } from './interactionCatalogMap';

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
export const ANTIMICROBIAL_IDS = new Set(
 ACTIVE_INGREDIENTS.filter(
 (a) => a.category === 'antibacterial'|| a.category === 'antiprotozoal_antiparasitic'
 ).map((a) => a.id)
);

export const QUINOLONE_IDS = new Set(['ciprofloxacin', 'levofloxacin', 'moxifloxacin']);
export const TETRACYCLINE_IDS = new Set(['doxycycline']);
export const MACROLIDE_IDS = new Set(['azithromycin', 'clarithromycin', 'erythromycin']);
export const NITROIMIDAZOLE_IDS = new Set(['metronidazole']);
export const AMINOGLYCOSIDE_IDS = new Set(['gentamicin', 'amikacin']);
export const PENICILLIN_IDS = new Set([
 'amoxicillin',
 'amoxicillin-clavulanic-acid',
 'ampicillin-sulbactam',
 'flucloxacillin',
 'penicillin-v-potassium',
]);

/** Class/component tokens for catalog ingredients, used by pair-rule matching. */
export const INGREDIENT_CLASS_TOKENS: Record<string, string[]> = {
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
const SALT_SUFFIXES = [' sodium',' potassium',' hydrochloride',' hydrobromide',' mesylate',' fumarate',' maleate',' besylate',' phosphate',' sulfate',' sulphate',' calcium',' tartrate',' succinate',' valerate',' dipropionate',' propionate',' acetate',' nitrate',' bromide',' chloride'];
export function expandIngredientTokens(idOrText: string): Set<string> {
 const clean = (idOrText || '').toLowerCase().trim();
 const tokens = new Set<string>();
 if (!clean) return tokens;
 tokens.add(clean);
 tokens.add(clean.replace(/\s+/g, '-'));
 // Exact generic/trade-name catalog mapping (700 rule tokens vs 119 core catalog)
 const mapped = resolveInteractionIngredientCode(clean);
 if (mapped) tokens.add(mapped);
 // Salt forms resolve to the base ingredient (e.g. warfarin sodium -> warfarin)
 for (const suffix of SALT_SUFFIXES) {
  if (clean.endsWith(suffix)) {
   const base = clean.slice(0, -suffix.length).trim();
   tokens.add(base); tokens.add(base.replace(/\s+/g, '-'));
   const baseMapped = resolveInteractionIngredientCode(base);
   if (baseMapped) tokens.add(baseMapped);
  }
 }
 for (const token of [...tokens]) {
  for (const t of INGREDIENT_CLASS_TOKENS[token] || []) tokens.add(t);
 }
 if (!ACTIVE_INGREDIENTS.some((a) => a.id === clean)) {
 const targetId = resolveTargetId(clean);
 if (targetId) tokens.add(targetId);
 }
 return tokens;
}

export const BLEEDING_MANAGEMENT: Bi = {
 ar: 'لا تضف ولا توقف أياً منهما من نفسك؛ الجمع بينهما يكون فقط بقرار الطبيب المعالج (مثلاً بعد دعامة أو صمام) مع متابعة علامات النزيف. راجع الطبيب أو الصيدلي قبل الاستخدام، واطلب رعاية عاجلة عند نزيف لا يتوقف أو قيء دموي أو براز أسود.',
 en: 'Do not add or stop either drug on your own; combined use is only by prescriber decision (e.g. after a stent or valve) with bleeding monitoring. Review with your physician or pharmacist before use, and seek urgent care for uncontrolled bleeding, vomiting blood, or black stools.',
};
export const BLEEDING_NURSING: Bi = {
 ar: 'إرشاد تمريضي: راقب الكدمات ونزيف اللثة والبول/البراز الدموي، واسأل المريض عن أي مسكنات أو مكملات إضافية تزيد السيولة.',
 en: 'Nursing Alert: Monitor for bruising, gum bleeding, and blood in urine/stool; screen for extra analgesics or supplements that add bleeding risk.',
};
