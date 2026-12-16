import { Bi, Source } from './types';

/**
 * Ingredient-level drug–drug interaction matrix.
 *
 * The antibiotic rule set in interactionsData.ts matches one antibiotic id against
 * one "target" id (food, supplement, a few classes). It cannot express two ordinary
 * chronic medicines interacting, which is most of what a patient actually takes.
 *
 * This module matches on canonical active ingredients and on drug classes, so a
 * rule written once for "warfarin" covers every Egyptian brand whose composition
 * is warfarin, whatever the trade name or product id.
 *
 * Every rule carries the reference it was written from. A pair with no rule here
 * and no antibiotic rule is reported as an incomplete check, never as "no conflict".
 */

export type MatrixSeverity = 'contraindicated' | 'severe' | 'moderate' | 'mild';

export interface DrugInteractionRule {
  id: string;
  /** ingredient id, or class id prefixed with 'class:' */
  a: string;
  b: string;
  severity: MatrixSeverity;
  title: Bi;
  mechanism: Bi;
  management: Bi;
  nursingTip: Bi;
  source: Source;
}

const MEDLINE = (title: string, url: string): Source => ({
  title,
  url,
  publisher: 'NIH MedlinePlus / US FDA drug labels',
  updated: '2026-01-15',
  accessed: '2026-12-15',
});

export const MATRIX_SOURCES = {
  warfarinAspirin: MEDLINE(
    'MedlinePlus — Warfarin: Drug interactions (aspirin, NSAIDs)',
    'https://medlineplus.gov/druginfo/meds/a682277.html',
  ),
  warfarinMetro: MEDLINE(
    'MedlinePlus — Metronidazole: Drug interactions (warfarin)',
    'https://medlineplus.gov/druginfo/meds/a689011.html',
  ),
  clopidogrelPpi: MEDLINE(
    'FDA Drug Safety Communication — Clopidogrel (Plavix) and omeprazole',
    'https://www.fda.gov/drugs/drug-safety-and-availability/fda-drug-safety-communication-reduced-effectiveness-plavix-clopidogrel-when-used-certain',
  ),
  simvastatinCyp3a4: MEDLINE(
    'FDA label — Zocor (simvastatin): contraindications (strong CYP3A4 inhibitors)',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2023/019766s098lbl.pdf',
  ),
  aceiSpironolactone: MEDLINE(
    'MedlinePlus — Spironolactone: Drug interactions (ACE inhibitors, potassium)',
    'https://medlineplus.gov/druginfo/meds/a682627.html',
  ),
  ssriMaOi: MEDLINE(
    'FDA label — SSRIs: contraindication with MAO inhibitors (serotonin syndrome)',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2023/019839s095lbl.pdf',
  ),
  ciproCations: MEDLINE(
    'MedlinePlus — Ciprofloxacin: Drug interactions (calcium, antacids, iron)',
    'https://medlineplus.gov/druginfo/meds/a688016.html',
  ),
  lithiumNsaid: MEDLINE(
    'MedlinePlus — Lithium: Drug interactions (NSAIDs, ACE inhibitors)',
    'https://medlineplus.gov/druginfo/meds/a681039.html',
  ),
  metforminSteroid: MEDLINE(
    'MedlinePlus — Metformin: Drug interactions (corticosteroids)',
    'https://medlineplus.gov/druginfo/meds/a696005.html',
  ),
  warfarinFluconazole: MEDLINE(
    'MedlinePlus — Fluconazole: Drug interactions (warfarin)',
    'https://medlineplus.gov/druginfo/meds/a690047.html',
  ),
  digoxinAmiodarone: MEDLINE(
    'MedlinePlus — Digoxin: Drug interactions (amiodarone)',
    'https://medlineplus.gov/druginfo/meds/a682301.html',
  ),
  warfarinNsaid: MEDLINE(
    'MedlinePlus — Warfarin: Drug interactions (NSAIDs)',
    'https://medlineplus.gov/druginfo/meds/a682277.html',
  ),
};

/** Canonical ingredient ids used by the matrix. Each entry lists the spellings that
 *  appear in Egyptian product compositions (English), plus the Arabic ingredient
 *  name when the catalogue uses one. Matching is exact on the normalized token,
 *  never a substring: "spironolactone" must not match "iron". */
export const INGREDIENT_ALIASES: Record<string, string[]> = {
  warfarin: ['warfarin', 'warfarin sodium', 'وارفارين'],
  acenocoumarol: ['acenocoumarol', 'اسينوكومارول'],
  aspirin: ['aspirin', 'acetylsalicylic acid', 'اسبرين', 'حمض اسيتيل ساليسيليك'],
  clopidogrel: ['clopidogrel', 'كلوبيدوجريل'],
  ticagrelor: ['ticagrelor', 'تيكاجريلور'],
  ibuprofen: ['ibuprofen', 'ايبوبروفين'],
  diclofenac: ['diclofenac', 'ديكلوفيناك'],
  naproxen: ['naproxen', 'نابروكسين'],
  ketoprofen: ['ketoprofen', 'كيتوبروفين'],
  piroxicam: ['piroxicam', 'بيروكسيكام'],
  celecoxib: ['celecoxib', 'سيليكوكسيب'],
  simvastatin: ['simvastatin', 'سيمفاستاتين'],
  atorvastatin: ['atorvastatin', 'اتورفاستاتين'],
  lovastatin: ['lovastatin', 'لوفاستاتين'],
  clarithromycin: ['clarithromycin', 'كلاريثرومايسين'],
  azithromycin: ['azithromycin', 'ازيثرومايسين'],
  erythromycin: ['erythromycin', 'اريثرومايسين'],
  ciprofloxacin: ['ciprofloxacin', 'سيبروفلوكساسين'],
  levofloxacin: ['levofloxacin', 'ليفوفلوكساسين'],
  moxifloxacin: ['moxifloxacin', 'موكسيفلوكساسين'],
  omeprazole: ['omeprazole', 'اوميبرازول'],
  esomeprazole: ['esomeprazole', 'ايزوميبرازول'],
  pantoprazole: ['pantoprazole', 'بانتوبرازول'],
  lansoprazole: ['lansoprazole', 'لانسوبرازول'],
  enalapril: ['enalapril', 'اينالابريل', 'إنالابريل'],
  captopril: ['captopril', 'كابتوبريل'],
  lisinopril: ['lisinopril', 'ليزينوبريل'],
  ramipril: ['ramipril', 'راميبريل'],
  losartan: ['losartan', 'لوسارتان'],
  valsartan: ['valsartan', 'فالسارتان'],
  spironolactone: ['spironolactone', 'سبيرونولاكتون'],
  eplerenone: ['eplerenone', 'ايبيلرينون'],
  sertraline: ['sertraline', 'سيرترالين'],
  fluoxetine: ['fluoxetine', 'فلوكستين'],
  paroxetine: ['paroxetine', 'باروكستين'],
  escitalopram: ['escitalopram', 'ايسيتالوبرام'],
  citalopram: ['citalopram', 'سيتالوبرام'],
  phenelzine: ['phenelzine', 'فينيلزين'],
  tranylcypromine: ['tranylcypromine', 'ترانيلسيبرومين'],
  moclobemide: ['moclobemide', 'موكلوبيميد'],
  sumatriptan: ['sumatriptan', 'سوماتريبتان'],
  rizatriptan: ['rizatriptan', 'ريزاتريبتان'],
  metformin: ['metformin', 'ميتفورمين'],
  dapagliflozin: ['dapagliflozin', 'داباجليفلوزين'],
  empagliflozin: ['empagliflozin', 'ايمباجليفلوزين'],
  prednisolone: ['prednisolone', 'بريدنيزولون'],
  prednisone: ['prednisone', 'بريدنيزون'],
  dexamethasone: ['dexamethasone', 'ديكساميثازون'],
  lithium: ['lithium', 'ليثيوم'],
  amiodarone: ['amiodarone', 'اميودارون'],
  digoxin: ['digoxin', 'ديكوكسين', 'ديجوكسين'],
  fluconazole: ['fluconazole', 'فلوكونازول'],
  // Antibacterial ingredients: the antibiotic rule set is keyed by these ids, so the
  // matrix has to know them too or the ingredient list comes back empty.
  metronidazole: ['metronidazole', 'ميترونيدازول'],
  amoxicillin: ['amoxicillin', 'اموكسيسيلين', 'أموكسيسيلين'],
  'clavulanic acid': ['clavulanic acid', 'clavulanate', 'حمض الكلافولانيك'],
  'amoxicillin-clavulanic-acid': ['amoxicillin-clavulanic-acid', 'amoxicillin + clavulanic acid'],
  azithromycin: ['azithromycin', 'ازيثرومايسين', 'أزيثرومايسين'],
  doxycycline: ['doxycycline', 'دوكسيسيكلين'],
  'co-trimoxazole': ['co-trimoxazole', 'sulfamethoxazole', 'trimethoprim', 'سلفاميثوكسازول'],
  nitrofurantoin: ['nitrofurantoin', 'نيتروفورانتوين'],
  ceftriaxone: ['ceftriaxone', 'سيفترياكسون'],
  cephalexin: ['cephalexin', 'سيفالكسين'],
  cefuroxime: ['cefuroxime', 'سيفوروكسيم'],
  cefixime: ['cefixime', 'سيفيكسيم'],
  clindamycin: ['clindamycin', 'كليندامايسين'],
  gentamicin: ['gentamicin', 'جنتاميسين'],
  vancomycin: ['vancomycin', 'فانكومايسين'],
  flucloxacillin: ['flucloxacillin', 'فلوكلوكساسيلين'],
  penicillin: ['penicillin', 'penicillin v', 'بنسلين'],
  paracetamol: ['paracetamol', 'acetaminophen', 'باراسيتامول'],
  caffeine: ['caffeine', 'كافيين'],
  'vitamin c': ['vitamin c', 'ascorbic acid', 'فيتامين سي'],
  allopurinol: ['allopurinol', 'الوبيورينول'],
  calcium: ['calcium', 'كالسيوم'],
  iron: ['iron', 'ferrous', 'حديد'],
};

/** Drug classes. A rule can name a class instead of one ingredient, so a new brand
 *  of the same class is covered without a new rule. */
export const CLASS_MEMBERS: Record<string, string[]> = {
  'class:nsaid': ['ibuprofen', 'diclofenac', 'naproxen', 'ketoprofen', 'piroxicam', 'celecoxib'],
  'class:ssri': ['sertraline', 'fluoxetine', 'paroxetine', 'escitalopram', 'citalopram'],
  'class:maoi': ['phenelzine', 'tranylcypromine', 'moclobemide'],
  'class:triptan': ['sumatriptan', 'rizatriptan'],
  'class:statin': ['simvastatin', 'atorvastatin', 'lovastatin'],
  'class:cyp3a4-strong': ['clarithromycin', 'erythromycin'],
  'class:ppi': ['omeprazole', 'esomeprazole'],
  'class:acei': ['enalapril', 'captopril', 'lisinopril', 'ramipril'],
  'class:arb': ['losartan', 'valsartan'],
  'class:potassium-sparing': ['spironolactone', 'eplerenone'],
  'class:fluoroquinolone': ['ciprofloxacin', 'levofloxacin', 'moxifloxacin'],
  'class:sglt2': ['dapagliflozin', 'empagliflozin'],
  'class:corticosteroid': ['prednisolone', 'prednisone', 'dexamethasone'],
  'class:vitamin-k-antagonist': ['warfarin', 'acenocoumarol'],
};

export const DRUG_INTERACTION_RULES: DrugInteractionRule[] = [
  {
    id: 'warfarin-aspirin',
    a: 'warfarin',
    b: 'aspirin',
    severity: 'severe',
    title: {
      ar: 'خطر نزيف: وارفارين + أسبرين',
      en: 'Bleeding risk: warfarin + aspirin',
    },
    mechanism: {
      ar: 'الوارفارين يمنع تكوين عوامل التجلط، والأسبرين يثبط الصفائح ويهيّج بطانة المعدة، فيتضاعف خطر النزيف الهضمي والمخي حتى مع جرعة أسبرين صغيرة.',
      en: 'Warfarin blocks clotting-factor synthesis while aspirin inhibits platelets and irritates the gastric mucosa, so GI and intracranial bleeding risk multiplies even at low aspirin doses.',
    },
    management: {
      ar: 'لا تجمع الاثنين إلا بقرار طبيب مع مراقبة INR وإضافة حماية للمعدة عند اللزوم. لو ظهر كدمات أو نزيف لثة أو براز أسود، راجع الطبيب فوراً.',
      en: 'Do not combine without a physician decision, INR monitoring and gastroprotection when indicated. Bruising, gum bleeding or black stools need urgent review.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن أي مسكن يحتوي أسبرين أو NSAID قبل صرف الوارفارين، ونبّه المريض على علامات النزيف.',
      en: 'Nursing tip: screen for any aspirin/NSAID painkiller before dispensing warfarin and review bleeding signs with the patient.',
    },
    source: MATRIX_SOURCES.warfarinAspirin,
  },
  {
    id: 'vka-nsaid',
    a: 'class:vitamin-k-antagonist',
    b: 'class:nsaid',
    severity: 'severe',
    title: {
      ar: 'خطر نزيف: مميعات الدم + مسكنات NSAID',
      en: 'Bleeding risk: vitamin-K antagonist + NSAID',
    },
    mechanism: {
      ar: 'مضادات الالتهاب غير الستيرويدية تزيد سيولة الدم وتقرّح المعدة، ومع الوارفارين يرتفع خطر النزيف الهضمي الحاد.',
      en: 'NSAIDs add antiplatelet effect and gastric ulceration; with warfarin the risk of acute GI bleeding rises sharply.',
    },
    management: {
      ar: 'استخدم الباراسيتامول كمسكن أول بدل الـNSAID. لو لزم الـNSAID، يكون بأقل مدة وبقرار طبيب مع حماية معدة ومراقبة INR.',
      en: 'Use paracetamol first instead of an NSAID. If an NSAID is unavoidable, keep it short, with physician review, gastroprotection and INR monitoring.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: راجع روشتة المسكنات مع كل مريض على مميع دم.',
      en: 'Nursing tip: review the painkiller list for every patient on an anticoagulant.',
    },
    source: MATRIX_SOURCES.warfarinNsaid,
  },
  {
    id: 'clopidogrel-ppi',
    a: 'clopidogrel',
    b: 'class:ppi',
    severity: 'contraindicated',
    title: {
      ar: 'منع الجمع: كلوبيدوجريل + أوميبرازول/إيزوميبرازول',
      en: 'Avoid combination: clopidogrel + omeprazole/esomeprazole',
    },
    mechanism: {
      ar: 'الأوميبرازول والإيزوميبرازول يثبطان إنزيم CYP2C19 اللازم لتحويل الكلوبيدوجريل لصورته الفعالة، فيقل تأثيره المضاد للصفائح ويرتفع خطر الجلطات.',
      en: 'Omeprazole and esomeprazole inhibit CYP2C19, which activates clopidogrel, lowering its antiplatelet effect and raising thrombotic risk.',
    },
    management: {
      ar: 'لو المريض محتاج حماية معدة مع الكلوبيدوجريل، الطبيب يستبدل الـPPI ببانتوبرازول أو لانسوبرازول. لا توقف الكلوبيدوجريل من نفسك.',
      en: 'If gastroprotection is needed with clopidogrel, the prescriber switches to pantoprazole or lansoprazole. Never stop clopidogrel on your own.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: نبّه المريض إنه ما يبدأش أوميبرازول من غير وصفة وهو على كلوبيدوجريل.',
      en: 'Nursing tip: warn the patient not to start omeprazole over the counter while on clopidogrel.',
    },
    source: MATRIX_SOURCES.clopidogrelPpi,
  },
  {
    id: 'simvastatin-cyp3a4',
    a: 'simvastatin',
    b: 'class:cyp3a4-strong',
    severity: 'contraindicated',
    title: {
      ar: 'منع الجمع: سيمفاستاتين + كلاريثروميسين/إريثرومايسين',
      en: 'Contraindicated: simvastatin + clarithromycin/erythromycin',
    },
    mechanism: {
      ar: 'الماكروليد يثبط CYP3A4 بشدة فيتراكم السيمفاستاتين في الدم لدرجات سامة تسبب انحلال العضلات والفشل الكلوي.',
      en: 'Macrolides strongly inhibit CYP3A4, so simvastatin accumulates to toxic levels causing rhabdomyolysis and renal failure.',
    },
    management: {
      ar: 'الطبيب يوقف السيمفاستاتين أثناء كورس المضاد الحيوي أو يختار مضاداً أو ستاتيناً بديلاً. أي ألم عضلي أو بول غامق يستدعي مراجعة فورية.',
      en: 'The prescriber pauses simvastatin during the antibiotic course or chooses another antibiotic/statin. Muscle pain or dark urine needs urgent review.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن أدوية الكوليسترول قبل صرف أي ماكروليد، ونبّه على أعراض انحلال العضلات.',
      en: 'Nursing tip: check for statin use before dispensing any macrolide and counsel on rhabdomyolysis symptoms.',
    },
    source: MATRIX_SOURCES.simvastatinCyp3a4,
  },
  {
    id: 'acei-potassium-sparing',
    a: 'class:acei',
    b: 'class:potassium-sparing',
    severity: 'severe',
    title: {
      ar: 'خطر بوتاسيوم عالٍ: ACE inhibitor + سبيرونولاكتون',
      en: 'Hyperkalemia risk: ACE inhibitor + spironolactone',
    },
    mechanism: {
      ar: 'الاثنان يقللان طرد البوتاسيوم في الكلى، فيرتفع البوتاسيوم بالدم وقد يسبب اضطراباً خطيراً في ضربات القلب.',
      en: 'Both reduce renal potassium excretion; serum potassium can rise enough to cause dangerous arrhythmia.',
    },
    management: {
      ar: 'الجمع ممكن بقرار طبيب لكن بجرعة مناسبة وتحليل بوتاسيوم وكرياتينين دوري. تجنب بدائل الملح الغنية بالبوتاسيوم.',
      en: 'The combination is used under physician supervision with dose limits and periodic potassium/creatinine checks. Avoid potassium-based salt substitutes.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: ذكّر المريض بموعد تحليل البوتاسيوم واسأله عن مكملات البوتاسيوم وبدائل الملح.',
      en: 'Nursing tip: remind the patient of the potassium blood test and screen potassium supplements and salt substitutes.',
    },
    source: MATRIX_SOURCES.aceiSpironolactone,
  },
  {
    id: 'arb-potassium-sparing',
    a: 'class:arb',
    b: 'class:potassium-sparing',
    severity: 'severe',
    title: {
      ar: 'خطر بوتاسيوم عالٍ: ARB + سبيرونولاكتون',
      en: 'Hyperkalemia risk: ARB + spironolactone',
    },
    mechanism: {
      ar: 'لوسارتان أو فالسارتان مع سبيرونولاكتون يقللان طرد البوتاسيوم، فيرتفع تركيزه بالدم.',
      en: 'Losartan or valsartan with spironolactone reduces potassium excretion and raises serum potassium.',
    },
    management: {
      ar: 'يُستخدم تحت إشراف طبي مع متابعة بوتاسيوم وكرياتينين، وتجنب مكملات البوتاسيوم.',
      en: 'Use under medical supervision with potassium and creatinine monitoring; avoid potassium supplements.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: نفس تنبيهات ACE inhibitor مع مدر البوتاسيوم.',
      en: 'Nursing tip: same precautions as ACE inhibitor with a potassium-sparing diuretic.',
    },
    source: MATRIX_SOURCES.aceiSpironolactone,
  },
];

const MORE_RULES: DrugInteractionRule[] = [
  {
    id: 'ssri-maoi',
    a: 'class:ssri',
    b: 'class:maoi',
    severity: 'contraindicated',
    title: {
      ar: 'منع الجمع: SSRI + مثبطات MAOI (متلازمة السيروتونين)',
      en: 'Contraindicated: SSRI + MAOI (serotonin syndrome)',
    },
    mechanism: {
      ar: 'الاثنان يرفعان السيروتونين في الجهاز العصبي، والجمع بينهما يسبب متلازمة سيروتونين: ارتفاع حرارة، رجفة، تشنجات، وقد تصل للوفاة.',
      en: 'Both raise synaptic serotonin; together they can cause serotonin syndrome — fever, rigidity, seizures — which can be fatal.',
    },
    management: {
      ar: 'ممنوع الجمع. لازم فاصل زمني بين إيقاف الـMAOI وبدء الـSSRI (أسبوعان على الأقل، وأكثر مع فلوكستين) وبالعكس، وبقرار طبيب نفسي.',
      en: 'Never combine. A washout of at least two weeks is required between stopping an MAOI and starting an SSRI (longer for fluoxetine), and the reverse, decided by the prescriber.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن أي مضاد اكتئاب قديم أو جديد قبل صرف SSRI، ونبّه على أعراض المتلازمة.',
      en: 'Nursing tip: ask about any current or recent antidepressant before dispensing an SSRI and review serotonin-syndrome symptoms.',
    },
    source: MATRIX_SOURCES.ssriMaOi,
  },
  {
    id: 'ssri-triptan',
    a: 'class:ssri',
    b: 'class:triptan',
    severity: 'moderate',
    title: {
      ar: 'حذر: SSRI + أدوية الصداع النصفي (triptans)',
      en: 'Caution: SSRI + triptans',
    },
    mechanism: {
      ar: 'الجمع قد يزيد خطر متلازمة السيروتونين، خصوصاً عند بدء أو رفع جرعة أحد الدواءين.',
      en: 'The combination can increase serotonin-syndrome risk, especially when starting or raising either drug.',
    },
    management: {
      ar: 'يُسمح به تحت إشراف طبي مع الانتباه لأعراض المتلازمة، ومراجعة الطبيب لو ظهرت رجفة أو تعرق أو اضطراب وعي.',
      en: 'Use under medical supervision, watching for serotonin-syndrome symptoms; seek review if shivering, sweating or confusion appears.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل مريض الصداع النصفي عن مضاد الاكتئاب والعكس.',
      en: 'Nursing tip: cross-check migraine and antidepressant therapy for every patient.',
    },
    source: MATRIX_SOURCES.ssriMaOi,
  },
  {
    id: 'fluoroquinolone-calcium',
    a: 'class:fluoroquinolone',
    b: 'calcium',
    severity: 'moderate',
    title: {
      ar: 'امتصاص أقل: فلوروكينولون + كالسيوم',
      en: 'Reduced absorption: fluoroquinolone + calcium',
    },
    mechanism: {
      ar: 'الكالسيوم يرتبط بالمضاد الحيوي في المعدة ويكوّن مركباً غير قابل للامتصاص، فيقل تركيزه في الدم ويفشل العلاج.',
      en: 'Calcium chelates the antibiotic in the gut, lowering systemic absorption and risking treatment failure.',
    },
    management: {
      ar: 'افصل: المضاد الحيوي قبل الكالسيوم بساعتين أو بعده بـ4 ساعات على الأقل.',
      en: 'Separate: take the antibiotic 2 hours before or at least 4 hours after calcium.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن مكملات الكالسيوم والفيتامينات المتعددة ولبن الإفطار.',
      en: 'Nursing tip: screen calcium supplements, multivitamins and breakfast dairy.',
    },
    source: MATRIX_SOURCES.ciproCations,
  },
  {
    id: 'fluoroquinolone-iron',
    a: 'class:fluoroquinolone',
    b: 'iron',
    severity: 'moderate',
    title: {
      ar: 'امتصاص أقل: فلوروكينولون + حديد',
      en: 'Reduced absorption: fluoroquinolone + iron',
    },
    mechanism: {
      ar: 'أيونات الحديد ترتبط بالمضاد الحيوي في الأمعاء وتمنع امتصاصه.',
      en: 'Iron ions chelate the antibiotic in the gut and block absorption.',
    },
    management: {
      ar: 'افصل الحديد عن جرعة المضاد بـ3–4 ساعات على الأقل.',
      en: 'Separate iron from the antibiotic dose by at least 3–4 hours.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: راجع مكملات الأنيميا مع كل كورس مضاد حيوي.',
      en: 'Nursing tip: review anaemia supplements with every antibiotic course.',
    },
    source: MATRIX_SOURCES.ciproCations,
  },
  {
    id: 'lithium-nsaid',
    a: 'lithium',
    b: 'class:nsaid',
    severity: 'severe',
    title: {
      ar: 'خطر تسمم الليثيوم: ليثيوم + مسكنات NSAID',
      en: 'Lithium toxicity risk: lithium + NSAIDs',
    },
    mechanism: {
      ar: 'الـNSAID يقلل تدفق الدم للكلى وطرد الليثيوم، فيرتفع تركيزه بالدم لدرجات سامة.',
      en: 'NSAIDs reduce renal perfusion and lithium clearance, raising serum lithium to toxic levels.',
    },
    management: {
      ar: 'استخدم الباراسيتامول بدل الـNSAID. لو لزم، يكون بجرعة أقل ومدة أقصر مع قياس مستوى الليثيوم.',
      en: 'Prefer paracetamol. If an NSAID is unavoidable, use the lowest dose for the shortest time with lithium level monitoring.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: راجع المسكنات المتاحة بدون وصفة لمريض الليثيوم ونبّه على الرعشة والقيء.',
      en: 'Nursing tip: check OTC painkillers for lithium patients and warn about tremor and vomiting.',
    },
    source: MATRIX_SOURCES.lithiumNsaid,
  },
  {
    id: 'lithium-acei',
    a: 'lithium',
    b: 'class:acei',
    severity: 'severe',
    title: {
      ar: 'خطر تسمم الليثيوم: ليثيوم + ACE inhibitor',
      en: 'Lithium toxicity risk: lithium + ACE inhibitor',
    },
    mechanism: {
      ar: 'مثبط الإنزيم المحول للأنجيوتنسين يقلل طرد الليثيوم في الكلى فيرتفع مستواه بالدم.',
      en: 'ACE inhibitors reduce renal lithium clearance, raising serum levels.',
    },
    management: {
      ar: 'الجمع يحتاج قرار طبيب ومراقبة مستوى الليثيوم ووظائف الكلى.',
      en: 'Requires prescriber involvement with lithium level and renal function monitoring.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: نبّه المريض إن أي دواء ضغط جديد لازم يمر على الطبيب.',
      en: 'Nursing tip: any new blood-pressure medicine must be cleared with the prescriber.',
    },
    source: MATRIX_SOURCES.lithiumNsaid,
  },
  {
    id: 'metformin-corticosteroid',
    a: 'metformin',
    b: 'class:corticosteroid',
    severity: 'moderate',
    title: {
      ar: 'سكر غير منتظم: ميتفورمين + كورتيزون',
      en: 'Poor glycaemic control: metformin + corticosteroid',
    },
    mechanism: {
      ar: 'الكورتيزون يرفع سكر الدم ويقلل تأثير أدوية السكر، فترتفع القراءات خلال الكورس.',
      en: 'Corticosteroids raise blood glucose and blunt antidiabetic effect, so readings climb during the course.',
    },
    management: {
      ar: 'راقب السكر أثناء وبعد الكورس، والطبيب قد يعدل جرعة أدوية السكر مؤقتاً.',
      en: 'Monitor glucose during and after the course; the prescriber may adjust diabetes treatment temporarily.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: ذكّر مريض السكر بقياس السكر أثناء كورس الكورتيزون.',
      en: 'Nursing tip: remind diabetes patients to check glucose during steroid courses.',
    },
    source: MATRIX_SOURCES.metforminSteroid,
  },
  {
    id: 'warfarin-fluconazole',
    a: 'warfarin',
    b: 'fluconazole',
    severity: 'severe',
    title: {
      ar: 'خطر نزيف: وارفارين + فلوكونازول',
      en: 'Bleeding risk: warfarin + fluconazole',
    },
    mechanism: {
      ar: 'الفلوكونازول يثبط CYP2C9 بشدة فيرتفع الوارفارين وINR بسرعة.',
      en: 'Fluconazole strongly inhibits CYP2C9, sharply raising warfarin effect and INR.',
    },
    management: {
      ar: 'مراقبة INR وربما تعديل جرعة الوارفارين بقرار طبيب قبل وأثناء الكورس.',
      en: 'INR monitoring and possible warfarin dose adjustment by the prescriber before and during the course.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن أي مضاد فطريات قبل صرف الوارفارين.',
      en: 'Nursing tip: screen antifungal therapy before dispensing warfarin.',
    },
    source: MATRIX_SOURCES.warfarinFluconazole,
  },
  {
    id: 'digoxin-amiodarone',
    a: 'digoxin',
    b: 'amiodarone',
    severity: 'severe',
    title: {
      ar: 'خطر تسمم الديجوكسين: ديجوكسين + أميودارون',
      en: 'Digoxin toxicity risk: digoxin + amiodarone',
    },
    mechanism: {
      ar: 'الأميودارون يقلل طرد الديجوكسين من الجسم فيرتفع مستواه بالدم ويسبب غثياناً واضطراب نظم.',
      en: 'Amiodarone reduces digoxin clearance, raising serum levels and causing nausea and arrhythmia.',
    },
    management: {
      ar: 'الطبيب يخفض جرعة الديجوكسين عادة ويطلب قياس مستواه بالدم.',
      en: 'The prescriber usually halves the digoxin dose and orders a serum level.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن الغثيان وفقدان الشهية وتغير الرؤية مع هذا الجمع.',
      en: 'Nursing tip: ask about nausea, anorexia and visual changes with this combination.',
    },
    source: MATRIX_SOURCES.digoxinAmiodarone,
  },
];

DRUG_INTERACTION_RULES.push(...MORE_RULES);

const SEVERITY_RANK: Record<MatrixSeverity, number> = {
  contraindicated: 4,
  severe: 3,
  moderate: 2,
  mild: 1,
};

const normalizeName = (value: string): string =>
  (value || '')
    .toLowerCase()
    .replace(/[()[\]{},;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Exact alias match only. Substring matching is what turned spironolactone into
 *  "iron" and omeprazole into "calcium antacids"; that path is gone. */
const SALT_AND_FORM_WORDS = [
  'hydrochloride', 'hydrobromide', 'sodium', 'potassium', 'calcium', 'magnesium',
  'maleate', 'benzoate', 'sulfate', 'sulphate', 'fumarate', 'tartrate', 'bitartrate',
  'succinate', 'oxalate', 'besylate', 'mesylate', 'phosphate', 'citrate', 'carbonate',
  'dihydrate', 'trihydrate', 'monohydrate', 'anhydrous', 'hemihydrate', 'base',
];

function stripSaltAndForm(n: string): string {
  let out = n;
  for (const word of SALT_AND_FORM_WORDS) {
    out = out.replace(new RegExp(`\\b${word}\\b`, 'g'), ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function canonicalIngredientId(name: string): string | null {
  const n = normalizeName(name);
  if (!n) return null;
  for (const [id, aliases] of Object.entries(INGREDIENT_ALIASES)) {
    if (aliases.some((a) => normalizeName(a) === n)) return id;
  }
  // Egyptian catalogue rows often carry the salt form ("metronidazole benzoate",
  // "warfarin sodium", "sertraline hydrochloride"). Strip the salt and retry once,
  // still on whole tokens so no name can match by substring.
  const stripped = stripSaltAndForm(n);
  if (stripped && stripped !== n) {
    for (const [id, aliases] of Object.entries(INGREDIENT_ALIASES)) {
      if (aliases.some((a) => normalizeName(a) === stripped)) return id;
    }
  }
  return null;
}

export function ingredientIdsFromComponents(components: string[]): string[] {
  const out = new Set<string>();
  for (const c of components) {
    const id = canonicalIngredientId(c);
    if (id) out.add(id);
  }
  return Array.from(out);
}

function expandToClasses(ids: string[]): Set<string> {
  const set = new Set(ids);
  for (const [cls, members] of Object.entries(CLASS_MEMBERS)) {
    if (members.some((m) => ids.includes(m))) set.add(cls);
  }
  return set;
}

/** Returns the highest-severity rule that covers this pair of ingredient lists. */
export function matchIngredientInteraction(
  idsA: string[],
  idsB: string[],
): DrugInteractionRule | undefined {
  if (!idsA.length || !idsB.length) return undefined;
  const a = expandToClasses(idsA);
  const b = expandToClasses(idsB);
  let best: DrugInteractionRule | undefined;
  for (const rule of DRUG_INTERACTION_RULES) {
    const hit = (a.has(rule.a) && b.has(rule.b)) || (a.has(rule.b) && b.has(rule.a));
    if (!hit) continue;
    if (!best || SEVERITY_RANK[rule.severity] > SEVERITY_RANK[best.severity]) best = rule;
  }
  return best;
}

export function isIngredientKnown(ids: string[]): boolean {
  return ids.length > 0;
}

/** How an ingredient reaches the body. A topical cream or an excipient cannot
 *  produce a systemic interaction, and the verdict text says so instead of
 *  pretending the pair was screened like two oral tablets. */
export type IngredientRoute = 'systemic' | 'topical' | 'excipient' | 'herbal';

export const INGREDIENT_ROUTE: Record<string, IngredientRoute> = {
  // batch A — cardiovascular and endocrine systemic drugs
  hydrochlorothiazide: 'systemic', amlodipine: 'systemic', metformin: 'systemic',
  rosuvastatin: 'systemic', valsartan: 'systemic', ezetimibe: 'systemic',
  atorvastatin: 'systemic', empagliflozin: 'systemic', simvastatin: 'systemic',
  olmesartan: 'systemic', betamethasone: 'systemic', glimepiride: 'systemic',
  bisoprolol: 'systemic', pioglitazone: 'systemic', perindopril: 'systemic',
  prednisolone: 'systemic', rivaroxaban: 'systemic', ramipril: 'systemic',
  dapagliflozin: 'systemic', irbesartan: 'systemic', candesartan: 'systemic',
  vildagliptin: 'systemic', linagliptin: 'systemic', 'ethinyl estradiol': 'systemic',
  furosemide: 'systemic', carbamazepine: 'systemic', atenolol: 'systemic',
  apixaban: 'systemic', carvedilol: 'systemic', alogliptin: 'systemic',
  triamcinolone: 'systemic', clopidogrel: 'systemic', indapamide: 'systemic',
  sitagliptin: 'systemic', 'mometasone furoate': 'systemic', glibenclamide: 'systemic',
  repaglinide: 'systemic', nebivolol: 'systemic', telmisartan: 'systemic',
  'tranexamic acid': 'systemic', torsemide: 'systemic', cilostazol: 'systemic',
  enalapril: 'systemic', spironolactone: 'systemic', benazepril: 'systemic',
  'insulin neutral human': 'systemic', losartan: 'systemic', diosmin: 'systemic',
  levodopa: 'systemic', 'insulin isophane protamine human': 'systemic',
  captopril: 'systemic', doxazosin: 'systemic', carbidopa: 'systemic',
  verapamil: 'systemic', warfarin: 'systemic', aspirin: 'systemic',
  // batch A — supplements and non-drug substances
  'calcium carbonate': 'systemic', 'vitamin c': 'systemic', zinc: 'systemic',
  magnesium: 'systemic', 'sodium bicarbonate': 'systemic', 'vitamin d3': 'systemic',
  'vitamin e': 'systemic', 'ascorbic acid': 'systemic', 'magnesium carbonate': 'systemic',
  'zinc oxide': 'topical', 'activated charcoal': 'systemic', mannitol: 'systemic',
  // batch A — herbal with documented systemic interactions
  liquorice: 'herbal', 'licorice extract': 'herbal', 'ginkgo biloba': 'herbal',
  // batch A — topical / cosmetic / excipient
  'kojic acid': 'topical', carbomer: 'excipient', 'propylene glycol': 'excipient',
  triethanolamine: 'excipient', 'alpha arbutin': 'topical', arbutin: 'topical',
  dimethicone: 'excipient', niacinamide: 'topical', 'titanium dioxide': 'excipient',
  'shea butter': 'topical', 'almond oil': 'topical', 'wheat germ oil': 'topical',
  'methyl paraben': 'excipient', clioquinol: 'topical', gramicidin: 'topical',
  nystatin: 'topical',
};

/** Classes used by batch A rules, spelled out so a reviewer can check membership
 *  without reading code. */
export const BATCH_A_CLASSES: Record<string, string[]> = {
  'class:statin': ['simvastatin', 'atorvastatin', 'rosuvastatin', 'lovastatin'],
  'class:acei': ['enalapril', 'captopril', 'lisinopril', 'ramipril', 'perindopril', 'benazepril'],
  'class:arb': ['losartan', 'valsartan', 'irbesartan', 'candesartan', 'olmesartan', 'telmisartan'],
  'class:potassium-sparing': ['spironolactone', 'eplerenone'],
  'class:loop-diuretic': ['furosemide', 'torsemide'],
  'class:thiazide': ['hydrochlorothiazide', 'indapamide'],
  'class:beta-blocker': ['bisoprolol', 'atenolol', 'carvedilol', 'nebivolol', 'metoprolol'],
  'class:doac': ['rivaroxaban', 'apixaban', 'dabigatran', 'edoxaban'],
  'class:antiplatelet': ['clopidogrel', 'ticagrelor', 'aspirin'],
  'class:sglt2': ['dapagliflozin', 'empagliflozin'],
  'class:sulfonylurea': ['glimepiride', 'glibenclamide', 'gliclazide'],
  'class:dpp4': ['sitagliptin', 'vildagliptin', 'linagliptin', 'alogliptin'],
  'class:corticosteroid': ['prednisolone', 'prednisone', 'dexamethasone', 'betamethasone', 'triamcinolone', 'mometasone furoate', 'hydrocortisone'],
  'class:nsaid': ['ibuprofen', 'diclofenac', 'naproxen', 'ketoprofen', 'piroxicam', 'celecoxib', 'etoricoxib', 'meloxicam', 'lornoxicam', 'diclofenac sodium', 'diclofenac potassium'],
  'class:potassium-supplement': ['potassium chloride'],
  'class:benzodiazepine': ['alprazolam', 'diazepam', 'clonazepam', 'lorazepam', 'bromazepam'],
  'class:insulin': ['insulin neutral human', 'insulin isophane protamine human', 'insulin human', 'insulin glargine', 'insulin aspart', 'insulin lispro', 'insulin detemir'],
};

/** Batch A spellings as they appear in Egyptian product compositions. */
const BATCH_A_ALIASES: Record<string, string[]> = {
  hydrochlorothiazide: ['hydrochlorothiazide', 'هيدروكلوروثيازيد'],
  amlodipine: ['amlodipine', 'amlodipine besylate', 'املوديبين'],
  metformin: ['metformin', 'metformin hydrochloride', 'ميتفورمين', 'ميتفورمين هيدروكلوريد'],
  rosuvastatin: ['rosuvastatin', 'rosuvastatin calcium', 'روسوفاستاتين'],
  valsartan: ['valsartan', 'فالسارتان'],
  ezetimibe: ['ezetimibe', 'ايزيتيميب'],
  atorvastatin: ['atorvastatin', 'atorvastatin calcium', 'اتورفاستاتين'],
  empagliflozin: ['empagliflozin', 'ايمباجليفلوزين'],
  olmesartan: ['olmesartan', 'olmesartan medoxomil', 'اولميسارتان'],
  betamethasone: ['betamethasone', 'betamethasone valerate', 'بيتاميثازون'],
  glimepiride: ['glimepiride', 'جليمبريد'],
  bisoprolol: ['bisoprolol', 'bisoprolol fumarate', 'بيسوبرولول'],
  pioglitazone: ['pioglitazone', 'بيوجليتازون'],
  perindopril: ['perindopril', 'perindopril erbumine', 'بيريندوبريل'],
  prednisolone: ['prednisolone', 'بريدنيزولون'],
  rivaroxaban: ['rivaroxaban', 'ريفاروكسابان'],
  ramipril: ['ramipril', 'راميبريل'],
  dapagliflozin: ['dapagliflozin', 'داباجليفلوزين'],
  irbesartan: ['irbesartan', 'ايربيسارتان'],
  candesartan: ['candesartan', 'candesartan cilexetil', 'كانديسارتان'],
  vildagliptin: ['vildagliptin', 'فيلداجليبتين'],
  linagliptin: ['linagliptin', 'ليناجليبتين'],
  'ethinyl estradiol': ['ethinyl estradiol', 'ethinylestradiol', 'ايثينيل استراديول'],
  furosemide: ['furosemide', 'frusemide', 'فوروسيميد'],
  carbamazepine: ['carbamazepine', 'كاربامازيبين'],
  atenolol: ['atenolol', 'اتينولول'],
  apixaban: ['apixaban', 'ابيكسابان'],
  carvedilol: ['carvedilol', 'كارفيديلول'],
  alogliptin: ['alogliptin', 'الوجليبتين'],
  triamcinolone: ['triamcinolone', 'triamcinolone acetonide', 'تريامسينولون'],
  indapamide: ['indapamide', 'انداباميد'],
  sitagliptin: ['sitagliptin', 'سيتاجليبتين'],
  'mometasone furoate': ['mometasone furoate', 'mometasone', 'موميتازون'],
  glibenclamide: ['glibenclamide', 'glyburide', 'جليبنكلاميد'],
  repaglinide: ['repaglinide', 'ريباجلينيد'],
  nebivolol: ['nebivolol', 'nebivolol hydrochloride', 'نيبيفولول'],
  telmisartan: ['telmisartan', 'تلميسارتان'],
  'tranexamic acid': ['tranexamic acid', 'ترانيكساميك اسيد'],
  torsemide: ['torsemide', 'torasemide', 'تورسيميد'],
  cilostazol: ['cilostazol', 'سيلوستازول'],
  benazepril: ['benazepril', 'benazepril hydrochloride', 'بينازيبريل'],
  'insulin neutral human': ['insulin neutral human', 'insulin human', 'انسولين'],
  diosmin: ['diosmin', 'ديوسمين'],
  levodopa: ['levodopa', 'ليفودوبا'],
  'insulin isophane protamine human': ['insulin isophane protamine human', 'isophane insulin', 'انسولين ايزوفان'],
  doxazosin: ['doxazosin', 'دوكسازوسين'],
  carbidopa: ['carbidopa', 'كاربيدوبا'],
  verapamil: ['verapamil', 'verapamil hydrochloride', 'فيراباميل'],
  'calcium carbonate': ['calcium carbonate', 'كالسيوم كربونات'],
  'vitamin c': ['vitamin c', 'ascorbic acid', 'فيتامين سي'],
  'vitamin d3': ['vitamin d3', 'cholecalciferol', 'فيتامين د'],
  'vitamin e': ['vitamin e', 'tocopherol', 'فيتامين ه'],
  'magnesium carbonate': ['magnesium carbonate', 'ماغنيسيوم كربونات'],
  'sodium bicarbonate': ['sodium bicarbonate', 'بيكربونات الصوديوم'],
  mannitol: ['mannitol', 'مانيتول'],
  'activated charcoal': ['activated charcoal', 'فحم نشط'],
  'potassium chloride': ['potassium chloride', 'كلوريد البوتاسيوم'],
  liquorice: ['liquorice', 'licorice', 'glycyrrhiza', 'عرقسوس'],
  'ginkgo biloba': ['ginkgo biloba', 'ginkgo', 'جنكة'],
  garlic: ['garlic', 'allium sativum', 'ثوم'],
  ginger: ['ginger', 'زنجبيل'],
  'st johns wort': ["st john's wort", 'hypericum', 'سانت جونس ورت'],
};

Object.assign(INGREDIENT_ALIASES, BATCH_A_ALIASES);

Object.assign(CLASS_MEMBERS, BATCH_A_CLASSES);
Object.assign(INGREDIENT_ROUTE, {
  garlic: 'herbal',
  ginger: 'herbal',
  'st johns wort': 'herbal',
  'vitamin b12': 'systemic',
  'vitamin b1': 'systemic',
  'folic acid': 'systemic',
});

/** Route lookup for an ingredient id, used to word the verdict honestly. */
export function ingredientRoute(id: string): IngredientRoute | undefined {
  return INGREDIENT_ROUTE[id];
}

const BATCH_A_SOURCES = {
  amiodarone: MEDLINE('MedlinePlus — Amiodarone: Drug interactions (warfarin)', 'https://medlineplus.gov/druginfo/meds/a684042.html'),
  simvastatinDose: MEDLINE('FDA label — Zocor (simvastatin): dose limits with amlodipine, verapamil, diltiazem', 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2023/019766s098lbl.pdf'),
  doacNsaid: MEDLINE('FDA label — Eliquis (apixaban): bleeding risk with NSAIDs and antiplatelets', 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2021/202155s029lbl.pdf'),
  verapamilBb: MEDLINE('MedlinePlus — Verapamil: Drug interactions (beta-blockers)', 'https://medlineplus.gov/druginfo/meds/a684031.html'),
  sulfonylureaBb: MEDLINE('MedlinePlus — Glipizide: Drug interactions (beta-blockers mask hypoglycaemia)', 'https://medlineplus.gov/druginfo/meds/a684056.html'),
  thiazideLithium: MEDLINE('MedlinePlus — Hydrochlorothiazide: Drug interactions (lithium)', 'https://medlineplus.gov/druginfo/meds/a682571.html'),
  steroidNsaid: MEDLINE('MedlinePlus — Prednisone: Drug interactions (NSAIDs, GI ulceration)', 'https://medlineplus.gov/druginfo/meds/a601102.html'),
  potassiumAcei: MEDLINE('MedlinePlus — Potassium chloride: Drug interactions (ACE inhibitors, potassium-sparing diuretics)', 'https://medlineplus.gov/druginfo/meds/a682440.html'),
};

const BATCH_A_RULES: DrugInteractionRule[] = [
  {
    id: 'warfarin-amiodarone',
    a: 'warfarin',
    b: 'amiodarone',
    severity: 'severe',
    title: { ar: 'خطر نزيف: وارفارين + أميودارون', en: 'Bleeding risk: warfarin + amiodarone' },
    mechanism: {
      ar: 'الأميودارون يثبط استقلاب الوارفارين في الكبد فيرتفع INR تدريجياً خلال أسابيع، وخطر النزيف معاه أعلى حتى بعد أسابيع من بدء الأميودارون.',
      en: 'Amiodarone inhibits hepatic warfarin metabolism, raising INR over weeks and increasing bleeding risk long after it is started.',
    },
    management: {
      ar: 'الطبيب يقلل جرعة الوارفارين عادة ويطلب INR متكرر أول أسابيع البدء والإيقاف. أي كدمات أو نزيف لثة أو براز أسود = مراجعة فورية.',
      en: 'The prescriber usually lowers the warfarin dose and checks INR frequently for weeks after starting or stopping amiodarone. Bruising, gum bleeding or black stools need urgent review.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: ذكّر المريض بمواعيد تحليل INR أثناء وبعد كورس الأميودارون.', en: 'Nursing tip: reinforce INR appointments during and after amiodarone.' },
    source: BATCH_A_SOURCES.amiodarone,
  },
  {
    id: 'simvastatin-amlodipine',
    a: 'simvastatin',
    b: 'amlodipine',
    severity: 'moderate',
    title: { ar: 'حذر: سيمفاستاتين + أملوديبين (سقف الجرعة 20 مجم)', en: 'Caution: simvastatin + amlodipine (20 mg cap)' },
    mechanism: {
      ar: 'الأملوديبين يرفع تركيز السيمفاستاتين في الدم، فيزيد خطر آلام العضلات وانحلالها عند الجرعات العالية.',
      en: 'Amlodipine raises simvastatin exposure, increasing muscle pain and rhabdomyolysis risk at higher doses.',
    },
    management: {
      ar: 'لو الجمع لازم، جرعة السيمفاستاتين ما تعديش 20 مجم يومياً، أو الطبيب يبدل لستاتين تاني (روزوفاستاتين/أتورفاستاتين).',
      en: 'If combined, simvastatin should not exceed 20 mg daily, or the prescriber switches to another statin (rosuvastatin/atorvastatin).',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن ألم عضلي غير مبرر.', en: 'Nursing tip: ask about unexplained muscle pain.' },
    source: BATCH_A_SOURCES.simvastatinDose,
  },
  {
    id: 'simvastatin-verapamil',
    a: 'simvastatin',
    b: 'verapamil',
    severity: 'severe',
    title: { ar: 'خطر انحلال عضلي: سيمفاستاتين + فيراباميل (سقف 10 مجم)', en: 'Rhabdomyolysis risk: simvastatin + verapamil (10 mg cap)' },
    mechanism: {
      ar: 'الفيراباميل مثبط قوي لـCYP3A4 ويرفع تركيز السيمفاستاتين لدرجات سامة.',
      en: 'Verapamil is a strong CYP3A4 inhibitor and raises simvastatin to toxic levels.',
    },
    management: {
      ar: 'الأفضل تبديل الستاتين. لو استمر السيمفاستاتين، الجرعة ما تعديش 10 مجم يومياً، مع تنبيه على ألم العضلات والبور الغامق.',
      en: 'Prefer switching statin. If simvastatin continues, cap at 10 mg daily and warn about muscle pain and dark urine.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع أدوية الضغط والدهون مع بعض قبل الصرف.', en: 'Nursing tip: review BP and lipid medicines together before dispensing.' },
    source: BATCH_A_SOURCES.simvastatinDose,
  },
  {
    id: 'doac-nsaid',
    a: 'class:doac',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'خطر نزيف: مضادات التجلط الحديثة (ريفاروكسابان/أبيكسابان) + مسكنات NSAID', en: 'Bleeding risk: DOAC + NSAID' },
    mechanism: {
      ar: 'الـNSAID يثبط الصفائح ويجرح بطانة المعدة، ومع مضاد التجلط الفموي يرتفع خطر النزيف الهضمي بشكل واضح.',
      en: 'NSAIDs inhibit platelets and injure the gastric mucosa; with a DOAC the GI bleeding risk rises clearly.',
    },
    management: {
      ar: 'استخدم الباراسيتامول بدل الـNSAID. لو لزم NSAID، يكون بأقل جرعة وأقصر مدة وبقرار طبيب.',
      en: 'Use paracetamol instead. If an NSAID is unavoidable, lowest dose, shortest course, physician decision.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن أي مسكن بدون وصفة مع مضاد التجلط.', en: 'Nursing tip: ask about OTC painkillers with every anticoagulant.' },
    source: BATCH_A_SOURCES.doacNsaid,
  },
  {
    id: 'verapamil-beta-blocker',
    a: 'verapamil',
    b: 'class:beta-blocker',
    severity: 'severe',
    title: { ar: 'خطر بطء شديد للقلب: فيراباميل + حاصرات بيتا', en: 'Severe bradycardia risk: verapamil + beta-blocker' },
    mechanism: {
      ar: 'الاثنان يقللان توصيل الكهرباء في القلب، فيحدث بطء شديد أو حصار أذيني بطيني وهبوط في الضغط.',
      en: 'Both slow cardiac conduction, risking severe bradycardia, AV block and hypotension.',
    },
    management: {
      ar: 'الجمع يحتاج قرار طبيب قلب ومراقبة النبض والضغط ورسم قلب. نبض أقل من 50 أو دوخة شديدة = مراجعة فورية.',
      en: 'Requires cardiology decision with pulse, BP and ECG monitoring. Pulse under 50 or marked dizziness needs urgent review.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: علّم المريض قياس النبض يومياً.', en: 'Nursing tip: teach daily pulse checks.' },
    source: BATCH_A_SOURCES.verapamilBb,
  },
  {
    id: 'sulfonylurea-beta-blocker',
    a: 'class:sulfonylurea',
    b: 'class:beta-blocker',
    severity: 'moderate',
    title: { ar: 'حذر: أدوية السكر (سلفونيل يوريا) + حاصرات بيتا', en: 'Caution: sulfonylurea + beta-blocker' },
    mechanism: {
      ar: 'حاصرات بيتا تخفي أعراض نقص السكر (الرعشة والخفقان) وتؤخر ملاحظة المريض لهبوط السكر.',
      en: 'Beta-blockers mask the warning signs of hypoglycaemia (tremor, palpitations), delaying recognition.',
    },
    management: {
      ar: 'متابعة أدق لسكر الدم، وتعليم المريض أعراض الهبوط غير التقليدية (تعرق، تشوش، جوع شديد).',
      en: 'Closer glucose monitoring and teaching the atypical hypoglycaemia signs (sweating, confusion, hunger).',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل مريض السكر على حاصر بيتا عن آخر قراءات السكر.', en: 'Nursing tip: review recent glucose readings for diabetics on beta-blockers.' },
    source: BATCH_A_SOURCES.sulfonylureaBb,
  },
  {
    id: 'thiazide-lithium',
    a: 'class:thiazide',
    b: 'lithium',
    severity: 'severe',
    title: { ar: 'خطر تسمم ليثيوم: مدر ثيازيد + ليثيوم', en: 'Lithium toxicity risk: thiazide + lithium' },
    mechanism: {
      ar: 'الثيازيد يقلل طرد الليثيوم في الكلى فيرتفع مستواه بالدم لدرجات سامة.',
      en: 'Thiazides reduce renal lithium clearance, raising serum levels to toxic range.',
    },
    management: {
      ar: 'يحتاج تعديل جرعة الليثيوم وقياس مستواه بقرار طبيب، مع تنبيه على الرعشة والقيء والإسهال.',
      en: 'Requires lithium dose adjustment and level monitoring by the prescriber, with warnings about tremor, vomiting and diarrhoea.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع مدرات البول مع مرضى الليثيوم.', en: 'Nursing tip: review diuretics in lithium patients.' },
    source: BATCH_A_SOURCES.thiazideLithium,
  },
  {
    id: 'steroid-nsaid',
    a: 'class:corticosteroid',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'خطر قرحة ونزيف معدة: كورتيزون + مسكنات NSAID', en: 'GI ulcer and bleeding risk: corticosteroid + NSAID' },
    mechanism: {
      ar: 'الاثنان يجرحان بطانة المعدة، والجمع بينهما يضاعف خطر القرحة والنزيف الهضمي.',
      en: 'Both injure the gastric mucosa; together they multiply ulcer and GI bleeding risk.',
    },
    management: {
      ar: 'لو الجمع لازم، يكون بأقصر مدة مع حماية معدة (PPI) وبقرار طبيب، وتجنب المسكنات بدون وصفة.',
      en: 'If unavoidable, keep it short with PPI gastroprotection and a physician decision; avoid OTC painkillers.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن ألم معدة أو براز أسود.', en: 'Nursing tip: ask about stomach pain or black stools.' },
    source: BATCH_A_SOURCES.steroidNsaid,
  },
  {
    id: 'acei-potassium-supplement',
    a: 'class:acei',
    b: 'class:potassium-supplement',
    severity: 'severe',
    title: { ar: 'خطر بوتاسيوم عالٍ: ACE inhibitor + مكمل بوتاسيوم', en: 'Hyperkalemia risk: ACE inhibitor + potassium supplement' },
    mechanism: {
      ar: 'مثبط الإنزيم المحول يقلل طرد البوتاسيوم، والمكمل يزيده، فيرتفع البوتاسيوم بالدم وقد يسبب اضطراب نظم.',
      en: 'ACE inhibitors reduce potassium excretion and supplements add more, risking hyperkalemia and arrhythmia.',
    },
    management: {
      ar: 'تجنب مكملات البوتاسيوم وبدائل الملح مع ACEi إلا بقرار طبيب وتحليل بوتاسيوم.',
      en: 'Avoid potassium supplements and salt substitutes with ACE inhibitors unless a physician decides, with a potassium blood test.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن بدائل الملح والمكملات.', en: 'Nursing tip: screen salt substitutes and supplements.' },
    source: BATCH_A_SOURCES.potassiumAcei,
  },
  {
    id: 'arb-potassium-supplement',
    a: 'class:arb',
    b: 'class:potassium-supplement',
    severity: 'severe',
    title: { ar: 'خطر بوتاسيوم عالٍ: ARB + مكمل بوتاسيوم', en: 'Hyperkalemia risk: ARB + potassium supplement' },
    mechanism: {
      ar: 'لوسارتان أو فالسارتان مع مكمل البوتاسيوم يقللان طرد البوتاسيوم من الكلى.',
      en: 'ARBs with potassium supplements reduce renal potassium excretion.',
    },
    management: {
      ar: 'نفس قاعدة ACEi: تجنب المكملات وبدائل الملح إلا بقرار طبيب مع تحليل بوتاسيوم.',
      en: 'Same as ACE inhibitors: avoid supplements and salt substitutes unless a physician decides, with potassium monitoring.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع المكملات مع كل مريض ضغط.', en: 'Nursing tip: review supplements for every hypertension patient.' },
    source: BATCH_A_SOURCES.potassiumAcei,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_A_RULES);

const BATCH_A_RULES_2: DrugInteractionRule[] = [
  {
    id: 'acei-nsaid',
    a: 'class:acei',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'خطر على الكلى: ACE inhibitor + مسكنات NSAID', en: 'Kidney risk: ACE inhibitor + NSAID' },
    mechanism: {
      ar: 'الـNSAID يقلل تدفق الدم للكلى ويقلل تأثير أدوية الضغط، فيرتفع الكرياتينين والبوتاسيوم وقد يحدث فشل كلوي حاد، خصوصاً مع الجفاف أو مدرات البول.',
      en: 'NSAIDs reduce renal perfusion and blunt the antihypertensive effect, raising creatinine and potassium and risking acute kidney injury, especially with dehydration or diuretics.',
    },
    management: {
      ar: 'استخدم الباراسيتامول كمسكن أول. لو لزم NSAID، يكون بأقصر مدة مع شرب سوائل كافية وتحليل كرياتينين وبوتاسيوم.',
      en: 'Use paracetamol first. If an NSAID is unavoidable, keep it short with adequate fluids and creatinine/potassium checks.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن المسكنات بدون وصفة مع أدوية الضغط.', en: 'Nursing tip: screen OTC painkillers in hypertension patients.' },
    source: BATCH_A_SOURCES.potassiumAcei,
  },
  {
    id: 'arb-nsaid',
    a: 'class:arb',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'خطر على الكلى: ARB + مسكنات NSAID', en: 'Kidney risk: ARB + NSAID' },
    mechanism: {
      ar: 'نفس آلية ACEi: الـNSAID يقلل تدفق الدم للكلى ويرفع البوتاسيوم والكرياتينين.',
      en: 'Same as ACE inhibitors: NSAIDs reduce renal perfusion and raise potassium and creatinine.',
    },
    management: {
      ar: 'باراسيتامول أولاً، وأي NSAID بأقصر مدة مع متابعة وظائف الكلى والبوتاسيوم.',
      en: 'Paracetamol first; any NSAID for the shortest time with renal function and potassium monitoring.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع المسكنات مع كل مريض ARB.', en: 'Nursing tip: review painkillers for every ARB patient.' },
    source: BATCH_A_SOURCES.potassiumAcei,
  },
  {
    id: 'loop-diuretic-nsaid',
    a: 'class:loop-diuretic',
    b: 'class:nsaid',
    severity: 'moderate',
    title: { ar: 'حذر: مدر العروة + مسكنات NSAID', en: 'Caution: loop diuretic + NSAID' },
    mechanism: {
      ar: 'الـNSAID يقلل تأثير المدر ويزيد احتباس السوائل والضغط، ويزيد خطر إصابة الكلى.',
      en: 'NSAIDs blunt diuretic effect, causing fluid retention and higher BP, with added kidney risk.',
    },
    management: {
      ar: 'راقب الوزن والضغط ووظائف الكلى لو الجمع لازم، ويفضل مسكن بديل.',
      en: 'Monitor weight, BP and renal function if combined; prefer an alternative painkiller.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: نبّه المريض يتابع وزنه يومياً.', en: 'Nursing tip: ask the patient to weigh daily.' },
    source: BATCH_A_SOURCES.potassiumAcei,
  },
  {
    id: 'clopidogrel-nsaid',
    a: 'clopidogrel',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'خطر نزيف: كلوبيدوجريل + مسكنات NSAID', en: 'Bleeding risk: clopidogrel + NSAID' },
    mechanism: {
      ar: 'الاثنان يثبطان الصفائح ويجرحان المعدة، فيرتفع خطر النزيف الهضمي.',
      en: 'Both inhibit platelets and injure the stomach lining, raising GI bleeding risk.',
    },
    management: {
      ar: 'باراسيتامول بدل الـNSAID. لو لزم، أقصر مدة مع حماية معدة وبقرار طبيب.',
      en: 'Paracetamol instead of an NSAID. If needed, shortest course with gastroprotection and physician review.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن كدمات أو براز أسود.', en: 'Nursing tip: ask about bruising or black stools.' },
    source: BATCH_A_SOURCES.doacNsaid,
  },
  {
    id: 'aspirin-nsaid',
    a: 'aspirin',
    b: 'class:nsaid',
    severity: 'moderate',
    title: { ar: 'حذر: أسبرين + مسكن NSAID', en: 'Caution: aspirin + NSAID' },
    mechanism: {
      ar: 'الإيبوبروفين والمسكنات المشابهة قد تمنع تأثير الأسبرين المضاد للصفائح على القلب، والجمع يزيد قرحة ونزيف المعدة.',
      en: 'Ibuprofen and similar NSAIDs can block aspirin antiplatelet protection, and the pair increases gastric ulceration and bleeding.',
    },
    management: {
      ar: 'لو الأسبرين للقلب، خد الإيبوبروفين قبل الأسبرين بـ8 ساعات أو بعده بـ30 دقيقة على الأقل، أو استخدم باراسيتامول.',
      en: 'If aspirin is for the heart, take ibuprofen at least 8 hours before or 30 minutes after aspirin, or use paracetamol.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن أسبرين القلب قبل صرف أي مسكن.', en: 'Nursing tip: check for cardiac aspirin before dispensing painkillers.' },
    source: BATCH_A_SOURCES.doacNsaid,
  },
  {
    id: 'doac-carbamazepine',
    a: 'class:doac',
    b: 'carbamazepine',
    severity: 'severe',
    title: { ar: 'خطر جلطات: مضاد تجلط حديث + كاربامازيبين', en: 'Clotting risk: DOAC + carbamazepine' },
    mechanism: {
      ar: 'الكاربامازيبين منشط قوي لإنزيمات الكبد وبيقلل تركيز مضاد التجلط في الدم، فيضعف تأثيره ويرتفع خطر الجلطات.',
      en: 'Carbamazepine strongly induces liver enzymes, lowering DOAC levels and anticoagulant effect, raising stroke risk.',
    },
    management: {
      ar: 'الجمع محتاج قرار طبيب (غالباً مضاد تجلط بديل أو مراقبة دقيقة). ما توقفش مضاد التجلط من نفسك.',
      en: 'Requires a prescriber decision (usually an alternative anticoagulant or close monitoring). Never stop the anticoagulant on your own.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع أدوية الصرع مع كل مريض مضاد تجلط فموي.', en: 'Nursing tip: review antiepileptics in every DOAC patient.' },
    source: BATCH_A_SOURCES.doacNsaid,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_A_RULES_2);

const BATCH_A_RULES_3: DrugInteractionRule[] = [
  {
    id: 'simvastatin-amiodarone',
    a: 'simvastatin',
    b: 'amiodarone',
    severity: 'severe',
    title: { ar: 'خطر انحلال عضلي: سيمفاستاتين + أميودارون (سقف 20 مجم)', en: 'Rhabdomyolysis risk: simvastatin + amiodarone (20 mg cap)' },
    mechanism: {
      ar: 'الأميودارون يثبط CYP3A4 ويرفع تركيز السيمفاستاتين، فيزيد خطر آلام العضلات وانحلالها.',
      en: 'Amiodarone inhibits CYP3A4 and raises simvastatin exposure, increasing myopathy and rhabdomyolysis risk.',
    },
    management: {
      ar: 'لو الجمع لازم، جرعة السيمفاستاتين ما تعديش 20 مجم يومياً، أو الطبيب يبدل لستاتين مش معتمد على CYP3A4 (روزوفاستاتين).',
      en: 'If combined, simvastatin must not exceed 20 mg daily, or switch to a statin not dependent on CYP3A4 (rosuvastatin).',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن ألم عضلي أو ضعف.', en: 'Nursing tip: ask about muscle pain or weakness.' },
    source: BATCH_A_SOURCES.simvastatinDose,
  },
  {
    id: 'atorvastatin-clarithromycin',
    a: 'atorvastatin',
    b: 'clarithromycin',
    severity: 'moderate',
    title: { ar: 'حذر: أتورفاستاتين + كلاريثروميسين', en: 'Caution: atorvastatin + clarithromycin' },
    mechanism: {
      ar: 'الكلاريثروميسين يرفع تركيز الأتورفاستاتين في الدم، فيزيد خطر آلام العضلات وانحلالها.',
      en: 'Clarithromycin raises atorvastatin exposure, increasing muscle pain and rhabdomyolysis risk.',
    },
    management: {
      ar: 'أقل جرعة أتورفاستاتين ممكنة أثناء الكورس، أو إيقاف مؤقت بقرار طبيب، مع تنبيه على ألم العضلات.',
      en: 'Lowest atorvastatin dose during the course, or a short pause decided by the prescriber, with warnings about muscle pain.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع أدوية الكوليسترول قبل صرف أي ماكروليد.', en: 'Nursing tip: check lipid medicines before dispensing a macrolide.' },
    source: BATCH_A_SOURCES.simvastatinDose,
  },
  {
    id: 'verapamil-digoxin',
    a: 'verapamil',
    b: 'digoxin',
    severity: 'severe',
    title: { ar: 'خطر تسمم ديجوكسين: فيراباميل + ديجوكسين', en: 'Digoxin toxicity risk: verapamil + digoxin' },
    mechanism: {
      ar: 'الفيراباميل يقلل طرد الديجوكسين فيرتفع مستواه بالدم، ويضاف بطء القلب من الاثنين.',
      en: 'Verapamil reduces digoxin clearance, raising serum levels and adding bradycardia.',
    },
    management: {
      ar: 'الطبيب يقلل جرعة الديجوكسين عادة ويطلب قياس مستواه، مع مراقبة النبض.',
      en: 'The prescriber usually lowers the digoxin dose, checks the level and monitors pulse.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن غثيان أو تغير الرؤية.', en: 'Nursing tip: ask about nausea or visual change.' },
    source: BATCH_A_SOURCES.verapamilBb,
  },
  {
    id: 'insulin-beta-blocker',
    a: 'class:insulin',
    b: 'class:beta-blocker',
    severity: 'moderate',
    title: { ar: 'حذر: إنسولين + حاصرات بيتا', en: 'Caution: insulin + beta-blocker' },
    mechanism: {
      ar: 'حاصرات بيتا تخفي رعشة وخفقان نقص السكر، فيتأخر انتباه المريض للهبوط.',
      en: 'Beta-blockers mask the tremor and palpitations of hypoglycaemia, delaying recognition.',
    },
    management: {
      ar: 'قياس سكر أكثر انتظاماً وتعليم المريض أعراض الهبوط غير التقليدية.',
      en: 'More regular glucose checks and teaching the atypical hypoglycaemia signs.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن آخر قراءات السكر.', en: 'Nursing tip: review recent glucose readings.' },
    source: BATCH_A_SOURCES.sulfonylureaBb,
  },
  {
    id: 'steroid-insulin',
    a: 'class:corticosteroid',
    b: 'class:insulin',
    severity: 'moderate',
    title: { ar: 'سكر غير منتظم: كورتيزون + إنسولين', en: 'Poor glycaemic control: corticosteroid + insulin' },
    mechanism: {
      ar: 'الكورتيزون يرفع سكر الدم ويقلل حساسية الأنسولين، فترتفع القراءات خلال الكورس.',
      en: 'Corticosteroids raise glucose and reduce insulin sensitivity, so readings climb during the course.',
    },
    management: {
      ar: 'متابعة سكر أكثر تكراراً، والطبيب قد يعدل جرعة الإنسولين مؤقتاً.',
      en: 'More frequent glucose checks; the prescriber may adjust insulin temporarily.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: نبّه مريض الإنسولين على القياس أثناء الكورتيزون.', en: 'Nursing tip: remind insulin patients to check glucose on steroids.' },
    source: MATRIX_SOURCES.metforminSteroid,
  },
  {
    id: 'thiazide-allopurinol',
    a: 'class:thiazide',
    b: 'allopurinol',
    severity: 'moderate',
    title: { ar: 'حذر: مدر ثيازيد + ألوبيورينول', en: 'Caution: thiazide + allopurinol' },
    mechanism: {
      ar: 'الثيازيد يرفع حمض اليوريك ويقلل طرد الألوبيورينول، ويرتفع خطر الحساسية الجلدية والطفح.',
      en: 'Thiazides raise uric acid and reduce allopurinol clearance, increasing rash and hypersensitivity risk.',
    },
    management: {
      ar: 'راقب أي طفح جلدي فوراً وبلّغ الطبيب، مع متابعة حمض اليوريك.',
      en: 'Watch for any skin rash and report it at once, with uric acid follow-up.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: علّم المريض يوقف الألوبيورينول ويستشير لو ظهر طفح.', en: 'Nursing tip: teach the patient to stop and seek advice if a rash appears.' },
    source: BATCH_A_SOURCES.thiazideLithium,
  },
  {
    id: 'doac-clarithromycin',
    a: 'class:doac',
    b: 'clarithromycin',
    severity: 'severe',
    title: { ar: 'خطر نزيف: مضاد تجلط حديث + كلاريثروميسين', en: 'Bleeding risk: DOAC + clarithromycin' },
    mechanism: {
      ar: 'الكلاريثروميسين يثبط CYP3A4 وP-gp ويرفع تركيز الريفاروكسابان/الأبيكسابان، فيرتفع خطر النزيف.',
      en: 'Clarithromycin inhibits CYP3A4 and P-gp, raising rivaroxaban/apixaban exposure and bleeding risk.',
    },
    management: {
      ar: 'الطبيب يختار مضاد حيوي بديل أو يقلل جرعة مضاد التجلط مع مراقبة علامات النزيف.',
      en: 'The prescriber chooses another antibiotic or lowers the anticoagulant dose, watching for bleeding.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن كدمات أو نزيف غير معتاد.', en: 'Nursing tip: ask about bruising or unusual bleeding.' },
    source: BATCH_A_SOURCES.doacNsaid,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_A_RULES_3);

const BATCH_B_SOURCES = {
  tramadol: MEDLINE('MedlinePlus — Tramadol: Drug interactions (SSRIs, MAOIs, seizure risk)', 'https://medlineplus.gov/druginfo/meds/a695011.html'),
  ssriNsaid: MEDLINE('MedlinePlus — SSRIs: increased GI bleeding with NSAIDs', 'https://medlineplus.gov/druginfo/meds/a699004.html'),
  ondansetronQt: MEDLINE('FDA label — Zofran (ondansetron): QT prolongation with other QT-prolonging drugs', 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2021/020103s035,020605s022,020781s017lbl.pdf'),
  domperidone: MEDLINE('EMA — Domperidone: contraindicated with QT-prolonging medicines and strong CYP3A4 inhibitors', 'https://www.ema.europa.eu/en/medicines/human/referrals/domperidone'),
  metoclopramide: MEDLINE('MedlinePlus — Metoclopramide: Drug interactions (antipsychotics, extrapyramidal effects)', 'https://medlineplus.gov/druginfo/meds/a684035.html'),
  anticholinergic: MEDLINE('MedlinePlus — Diphenhydramine: anticholinergic effects and additive burden', 'https://medlineplus.gov/druginfo/meds/a682539.html'),
  nsaidDuplicate: MEDLINE('MedlinePlus — Ibuprofen: do not combine two NSAIDs', 'https://medlineplus.gov/druginfo/meds/a682159.html'),
};

const BATCH_B_RULES: DrugInteractionRule[] = [
  {
    id: 'tramadol-ssri',
    a: 'tramadol',
    b: 'class:ssri',
    severity: 'severe',
    title: { ar: 'خطر متلازمة سيروتونين وتشنجات: ترامادول + SSRI', en: 'Serotonin syndrome and seizure risk: tramadol + SSRI' },
    mechanism: {
      ar: 'الترامادول يزيد السيروتونين وبيقلل عتبة التشنج، ومع SSRI يرتفع خطر متلازمة سيروتونين والتشنجات.',
      en: 'Tramadol raises serotonin and lowers the seizure threshold; with an SSRI the risk of serotonin syndrome and seizures rises.',
    },
    management: {
      ar: 'يفضل مسكن بديل. لو الجمع لازم، يكون بأقل جرعة وأقصر مدة مع تنبيه على الرجفة والتعرق والتشنج.',
      en: 'Prefer another painkiller. If combined, lowest dose and shortest course, warning about shivering, sweating and seizures.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن مضاد الاكتئاب قبل صرف ترامادول.', en: 'Nursing tip: ask about antidepressants before dispensing tramadol.' },
    source: BATCH_B_SOURCES.tramadol,
  },
  {
    id: 'tramadol-maoi',
    a: 'tramadol',
    b: 'class:maoi',
    severity: 'contraindicated',
    title: { ar: 'منع الجمع: ترامادول + مثبطات MAOI', en: 'Contraindicated: tramadol + MAOI' },
    mechanism: {
      ar: 'الجمع يسبب متلازمة سيروتونين شديدة وتشنجات، وهو ممنوع في نشرات الدواء.',
      en: 'The combination causes severe serotonin syndrome and seizures; it is contraindicated in the product labelling.',
    },
    management: {
      ar: 'ممنوع. لازم فاصل زمني أسبوعين على الأقل بين إيقاف الـMAOI وبدء الترامادول وبالعكس.',
      en: 'Never combine. A washout of at least two weeks is required between stopping the MAOI and starting tramadol, and the reverse.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع أي مضاد اكتئاب قديم قبل الترامادول.', en: 'Nursing tip: check any recent antidepressant before tramadol.' },
    source: BATCH_B_SOURCES.tramadol,
  },
  {
    id: 'ssri-nsaid',
    a: 'class:ssri',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'خطر نزيف معدة: SSRI + مسكنات NSAID', en: 'GI bleeding risk: SSRI + NSAID' },
    mechanism: {
      ar: 'SSRI يقلل uptake السيروتونين في الصفائح فيضعف تجلطها، والـNSAID يجرح المعدة، فيرتفع خطر النزيف الهضمي.',
      en: 'SSRIs impair platelet serotonin uptake and NSAIDs injure the stomach, raising GI bleeding risk.',
    },
    management: {
      ar: 'باراسيتامول بدل الـNSAID. لو لزم، أقصر مدة مع حماية معدة وبقرار طبيب.',
      en: 'Paracetamol instead of an NSAID. If needed, shortest course with gastroprotection and physician review.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل مريض مضاد الاكتئاب عن المسكنات.', en: 'Nursing tip: ask antidepressant patients about painkillers.' },
    source: BATCH_B_SOURCES.ssriNsaid,
  },
  {
    id: 'nsaid-duplicate',
    a: 'class:nsaid',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'تكرار مسكنات: أكتر من NSAID مع بعض', en: 'Duplicate therapy: more than one NSAID' },
    mechanism: {
      ar: 'الاثنان نفس آلية العمل، فالجمع بيضاعف خطر قرحة ونزيف المعدة والفشل الكلوي من غير أي فايدة إضافية.',
      en: 'Both share the same mechanism, so combining them doubles ulcer, bleeding and kidney risk with no added benefit.',
    },
    management: {
      ar: 'استخدم مسكن واحد بس من عائلة NSAID في نفس الوقت.',
      en: 'Use only one NSAID at a time.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع أسماء المسكنات في الروشتة والعلبة.', en: 'Nursing tip: check every painkiller name on the prescription and the box.' },
    source: BATCH_B_SOURCES.nsaidDuplicate,
  },
  {
    id: 'ondansetron-qt',
    a: 'ondansetron',
    b: 'class:cyp3a4-strong',
    severity: 'severe',
    title: { ar: 'خطر اضطراب نظم القلب: أوندانسيترون + ماكروليد', en: 'Arrhythmia risk: ondansetron + macrolide' },
    mechanism: {
      ar: 'الاثنان يطيلان فترة QT في القلب، والجمع يزيد خطر اضطراب نظم خطير.',
      en: 'Both prolong the QT interval; together they raise the risk of a dangerous arrhythmia.',
    },
    management: {
      ar: 'يفضل مضاد قيء بديل أو جرعة أقل مع رسم قلب لو فيه عوامل خطر، وبقرار طبيب.',
      en: 'Prefer another antiemetic or a lower dose with an ECG if risk factors exist, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن دوخة أو خفقان.', en: 'Nursing tip: ask about dizziness or palpitations.' },
    source: BATCH_B_SOURCES.ondansetronQt,
  },
  {
    id: 'domperidone-qt',
    a: 'domperidone',
    b: 'class:cyp3a4-strong',
    severity: 'contraindicated',
    title: { ar: 'منع الجمع: دومبيريدون + ماكروليد', en: 'Contraindicated: domperidone + macrolide' },
    mechanism: {
      ar: 'الماكروليد يثبط CYP3A4 ويرفع تركيز الدومبيريدون، والاثنان يطيلان QT، فيرتفع خطر اضطراب نظم مميت.',
      en: 'Macrolides inhibit CYP3A4 and raise domperidone levels; both prolong QT, risking fatal arrhythmia.',
    },
    management: {
      ar: 'ممنوع الجمع حسب تحذير الوكالة الأوروبية. استخدم مضاد قيء بديل.',
      en: 'Contraindicated per the EMA warning. Use an alternative antiemetic.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع مضاد القيء مع أي مضاد حيوي ماكروليد.', en: 'Nursing tip: review antiemetics with any macrolide.' },
    source: BATCH_B_SOURCES.domperidone,
  },
  {
    id: 'metoclopramide-antipsychotic',
    a: 'metoclopramide',
    b: 'class:antipsychotic',
    severity: 'moderate',
    title: { ar: 'حذر: ميتوكلوبراميد + مضادات الذهان (أعراض خارج هرمية)', en: 'Caution: metoclopramide + antipsychotic (extrapyramidal effects)' },
    mechanism: {
      ar: 'الاثنان يحجبان الدوبامين، فترتفع فرصة الرجفة العضلية وحركات لا إرادية وتشنج الرقبة.',
      en: 'Both block dopamine, increasing the chance of tremor, involuntary movements and neck dystonia.',
    },
    management: {
      ar: 'أقصر مدة وأقل جرعة للميتوكلوبراميد، ومراقبة أي حركة غير طبيعية وإبلاغ الطبيب.',
      en: 'Shortest course and lowest dose of metoclopramide, watching for any abnormal movement.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن حركات لا إرادية أو تيبس.', en: 'Nursing tip: ask about involuntary movements or stiffness.' },
    source: BATCH_B_SOURCES.metoclopramide,
  },
  {
    id: 'anticholinergic-burden',
    a: 'solifenacin',
    b: 'class:sedating-antihistamine',
    severity: 'moderate',
    title: { ar: 'حذر: تراكم التأثير المضاد للكولين (سوليفيناسين + مضاد هيستامين مهدئ)', en: 'Caution: anticholinergic burden (solifenacin + sedating antihistamine)' },
    mechanism: {
      ar: 'الاثنان يقللان الأسيتيل كولين، فيزيد جفاف الفم والإمساك واحتباس البول والتشوش، خصوصاً لكبار السن.',
      en: 'Both reduce acetylcholine, worsening dry mouth, constipation, urinary retention and confusion, especially in older adults.',
    },
    management: {
      ar: 'راجع الحاجة للدواءين مع الطبيب، وقلل الجرعة لو لازم، وراقب الإمساك واحتباس البول.',
      en: 'Review the need for both with the prescriber, use the lowest dose, and watch constipation and urinary retention.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل كبار السن عن الإمساك واحتباس البول.', en: 'Nursing tip: ask older patients about constipation and urinary retention.' },
    source: BATCH_B_SOURCES.anticholinergic,
  },
];

BATCH_B_RULES.push({
  id: 'tramadol-benzodiazepine',
  a: 'tramadol',
  b: 'class:benzodiazepine',
  severity: 'severe',
  title: { ar: 'خطر تثبيط تنفسي: ترامادول + بنزوديازيبين', en: 'Respiratory depression risk: tramadol + benzodiazepine' },
  mechanism: {
    ar: 'الاثنان يثبطان الجهاز العصبي المركزي، والجمع بينهم يزيد خطر النعاس الشديد وبطء التنفس وقد يصل للوفاة — وهو تحذير معلّب في نشرة الترامادول.',
    en: 'Both depress the central nervous system; together they risk profound sedation and slowed breathing, up to death — a boxed warning on tramadol labelling.',
  },
  management: {
    ar: 'يفضل مسكن بديل. لو الجمع لازم، أقل جرعة وأقصر مدة، مع تنبيه الشخص المرافق على علامات بطء التنفس.',
    en: 'Prefer an alternative analgesic. If combined, lowest dose and shortest course, with a family member warned about slow breathing.',
  },
  nursingTip: { ar: 'إرشاد تمريضي: اسأل عن مهدئات أو منومات مع الترامادول.', en: 'Nursing tip: ask about sedatives or sleeping pills with tramadol.' },
  source: BATCH_B_SOURCES.tramadol,
});

DRUG_INTERACTION_RULES.push(...BATCH_B_RULES);

/** Batch B spellings: analgesics and the GI tract. */
const BATCH_B_ALIASES: Record<string, string[]> = {
  tramadol: ['tramadol', 'tramadol hydrochloride', 'ترامادول'],
  ondansetron: ['ondansetron', 'ondansetron hydrochloride', 'اوندانسيترون', 'زوفران'],
  domperidone: ['domperidone', 'دومبيريدون', 'موتيليوم'],
  metoclopramide: ['metoclopramide', 'metoclopramide hydrochloride', 'ميتوكلوبراميد'],
  // the catalogue spells this one 'solfienacin succinate' in several rows
  solifenacin: ['solifenacin', 'solifenacin succinate', 'solfienacin', 'solfienacin succinate', 'سوليفيناسين'],
  famotidine: ['famotidine', 'فاموتيدين'],
  vonoprazan: ['vonoprazan', 'فونوبرازان'],
  mebeverine: ['mebeverine', 'mebeverine hydrochloride', 'ميبيفيرين'],
  simethicone: ['simethicone', 'dimethicone', 'سيميثيكون'],
  pseudoephedrine: ['pseudoephedrine', 'pseudoephedrine hydrochloride', 'سودوافيدرين'],
  chlorpheniramine: ['chlorpheniramine', 'chlorphenamine', 'كلورفينيرامين'],
  lidocaine: ['lidocaine', 'lignocaine', 'ليدوكايين'],
  etoricoxib: ['etoricoxib', 'ايتوريكوكسيب'],
  meloxicam: ['meloxicam', 'ميلوكسيكام'],
  lornoxicam: ['lornoxicam', 'لورنوكسيكام'],
  'diclofenac sodium': ['diclofenac sodium', 'diclofenac', 'ديكلوفيناك'],
  'diclofenac potassium': ['diclofenac potassium', 'ديكلوفيناك بوتاسيوم'],
  ketoprofen: ['ketoprofen', 'كيتوبروفين'],
  piroxicam: ['piroxicam', 'بيروكسيكام'],
  naproxen: ['naproxen', 'naproxen sodium', 'نابروكسين'],
  ibuprofen: ['ibuprofen', 'ايبوبروفين', 'بروفين'],
  febuxostat: ['febuxostat', 'فيبوكسوستات'],
  rifaximin: ['rifaximin', 'ريفاكسيمين'],
  nifuroxazide: ['nifuroxazide', 'نيفوروكسازيد'],
  'peppermint oil': ['peppermint oil', 'زيت النعناع'],
  bromelain: ['bromelain', 'بروميلين'],
  trypsin: ['trypsin', 'تربسين'],
  papain: ['papain', 'بابين'],
  glucosamine: ['glucosamine', 'جلوكوزامين'],
  chondroitin: ['chondroitin', 'كوندرويتين'],
  camphor: ['camphor', 'كافور'],
  'methyl salicylate': ['methyl salicylate', 'ميثيل ساليسيلات'],
  menthol: ['menthol', 'منثول'],
};

Object.assign(INGREDIENT_ALIASES, BATCH_B_ALIASES);
Object.assign(INGREDIENT_ALIASES, {
  alprazolam: ['alprazolam', 'البرازولام', 'زاناكس'],
  diazepam: ['diazepam', 'ديازيبام'],
  clonazepam: ['clonazepam', 'كلونازيبام'],
  lorazepam: ['lorazepam', 'لورازيبام'],
  bromazepam: ['bromazepam', 'برومازيبام'],
});
Object.assign(INGREDIENT_ROUTE, {
  alprazolam: 'systemic', diazepam: 'systemic', clonazepam: 'systemic',
  lorazepam: 'systemic', bromazepam: 'systemic',
  tramadol: 'systemic', ondansetron: 'systemic', domperidone: 'systemic',
  metoclopramide: 'systemic', solifenacin: 'systemic', famotidine: 'systemic',
  vonoprazan: 'systemic', mebeverine: 'systemic', simethicone: 'systemic',
  pseudoephedrine: 'systemic', chlorpheniramine: 'systemic', lidocaine: 'systemic',
  etoricoxib: 'systemic', meloxicam: 'systemic', lornoxicam: 'systemic',
  'diclofenac sodium': 'systemic', 'diclofenac potassium': 'systemic',
  ketoprofen: 'systemic', piroxicam: 'systemic', naproxen: 'systemic',
  ibuprofen: 'systemic', febuxostat: 'systemic', rifaximin: 'systemic',
  nifuroxazide: 'systemic', bromelain: 'systemic', trypsin: 'systemic',
  papain: 'systemic', glucosamine: 'systemic', chondroitin: 'systemic',
  'peppermint oil': 'systemic', camphor: 'topical', 'methyl salicylate': 'topical',
  menthol: 'topical',
});

/** Batch C spellings and classes: brain, nerves and psychiatry. */
const BATCH_C_ALIASES: Record<string, string[]> = {
  pregabalin: ['pregabalin', 'بريجابالين'],
  gabapentin: ['gabapentin', 'جابابنتين'],
  levetiracetam: ['levetiracetam', 'ليفيتيراسيتام'],
  citicoline: ['citicoline', 'سيتيكولين'],
  olanzapine: ['olanzapine', 'اولانزابين'],
  quetiapine: ['quetiapine', 'quetiapine fumarate', 'كويتيابين'],
  aripiprazole: ['aripiprazole', 'اريبيبرازول'],
  escitalopram: ['escitalopram', 'escitalopram oxalate', 'ايسيتالوبرام'],
  risperidone: ['risperidone', 'ريسبيريدون'],
  melatonin: ['melatonin', 'ميلاتونين'],
  atomoxetine: ['atomoxetine', 'atomoxetine hydrochloride', 'اتوموكستين'],
  fluoxetine: ['fluoxetine', 'fluoxetine hydrochloride', 'فلوكستين'],
  piracetam: ['piracetam', 'بيراسيتام'],
  duloxetine: ['duloxetine', 'duloxetine hydrochloride', 'دولوكستين'],
  venlafaxine: ['venlafaxine', 'venlafaxine hydrochloride', 'فينلافاكسين'],
  topiramate: ['topiramate', 'توبيرامات'],
  'sodium valproate': ['sodium valproate', 'valproic acid', 'valproate', 'فالبروات الصوديوم'],
  lacosamide: ['lacosamide', 'لاكوساميد'],
  lamotrigine: ['lamotrigine', 'لاموتريجين'],
  citalopram: ['citalopram', 'citalopram hydrobromide', 'سيتالوبرام'],
  sertraline: ['sertraline', 'sertraline hydrochloride', 'سيرترالين'],
  paroxetine: ['paroxetine', 'paroxetine hydrochloride', 'باروكستين'],
  morphine: ['morphine', 'مورفين'],
  codeine: ['codeine', 'كودايين'],
  pethidine: ['pethidine', 'meperidine', 'بيثيدين'],
};

Object.assign(INGREDIENT_ALIASES, BATCH_C_ALIASES);
Object.assign(INGREDIENT_ROUTE, {
  pregabalin: 'systemic', gabapentin: 'systemic', levetiracetam: 'systemic',
  citicoline: 'systemic', olanzapine: 'systemic', quetiapine: 'systemic',
  aripiprazole: 'systemic', escitalopram: 'systemic', risperidone: 'systemic',
  melatonin: 'systemic', atomoxetine: 'systemic', fluoxetine: 'systemic',
  piracetam: 'systemic', duloxetine: 'systemic', venlafaxine: 'systemic',
  topiramate: 'systemic', 'sodium valproate': 'systemic', lacosamide: 'systemic',
  lamotrigine: 'systemic', citalopram: 'systemic', sertraline: 'systemic',
  paroxetine: 'systemic', morphine: 'systemic', codeine: 'systemic', pethidine: 'systemic',
});
Object.assign(CLASS_MEMBERS, {
  'class:snri': ['duloxetine', 'venlafaxine'],
  'class:antipsychotic': ['olanzapine', 'quetiapine', 'aripiprazole', 'risperidone'],
  'class:opioid': ['morphine', 'codeine', 'pethidine', 'tramadol'],
  'class:gabapentinoid': ['pregabalin', 'gabapentin'],
  'class:antiepileptic': ['carbamazepine', 'levetiracetam', 'topiramate', 'sodium valproate', 'lacosamide', 'lamotrigine', 'pregabalin', 'gabapentin'],
});

const BATCH_C_SOURCES = {
  lamotrigine: MEDLINE('MedlinePlus — Lamotrigine: Drug interactions (valproate doubles levels, rash risk)', 'https://medlineplus.gov/druginfo/meds/a695007.html'),
  lithiumSsri: MEDLINE('MedlinePlus — Lithium: Drug interactions (SSRIs, serotonin and lithium toxicity)', 'https://medlineplus.gov/druginfo/meds/a681039.html'),
  opioidSedative: MEDLINE('FDA — Opioid and gabapentinoid co-prescribing: respiratory depression warning', 'https://www.fda.gov/drugs/drug-safety-and-availability/fda-warns-about-serious-breathing-problems-when-pain-medicines-opioids-are-used-together'),
  carbamazepine: MEDLINE('MedlinePlus — Carbamazepine: Drug interactions (contraceptives, valproate)', 'https://medlineplus.gov/druginfo/meds/a682237.html'),
  antipsychoticQt: MEDLINE('MedlinePlus — Quetiapine: Drug interactions and QT prolongation', 'https://medlineplus.gov/druginfo/meds/a698019.html'),
};

const BATCH_C_RULES: DrugInteractionRule[] = [
  {
    id: 'valproate-lamotrigine',
    a: 'sodium valproate',
    b: 'lamotrigine',
    severity: 'severe',
    title: { ar: 'خطر طفح جلدي خطير: فالبروات + لاموتريجين', en: 'Serious rash risk: valproate + lamotrigine' },
    mechanism: {
      ar: 'الفالبروات يضاعف تركيز اللاموتريجين في الدم تقريباً، فيرتفع خطر الطفح الجلدي الخطير (ستيفنز جونسون) خاصة في أول أسابيع العلاج.',
      en: 'Valproate roughly doubles lamotrigine levels, sharply raising the risk of serious rash (Stevens-Johnson) especially in the first weeks.',
    },
    management: {
      ar: 'الطبيب يبدأ اللاموتريجين بجرعة أقل بكثير ويصعدها ببطء. أي طفح جلدي = إيقاف فوري ومراجعة طبيب.',
      en: 'The prescriber starts lamotrigine much lower and titrates slowly. Any rash means stop at once and seek medical review.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: علّم المريض إن أي طفح يستدعي إيقاف الدواء فوراً.', en: 'Nursing tip: teach the patient that any rash means stopping the drug immediately.' },
    source: BATCH_C_SOURCES.lamotrigine,
  },
  {
    id: 'carbamazepine-valproate',
    a: 'carbamazepine',
    b: 'sodium valproate',
    severity: 'severe',
    title: { ar: 'خطر تفاعل: كاربامازيبين + فالبروات', en: 'Interaction risk: carbamazepine + valproate' },
    mechanism: {
      ar: 'كل دواء بيغيّر مستوى التاني في الدم (الفالبروات يرفع الكاربامازيبين، والكاربامازيبين يقلل الفالبروات)، فيصعب ضبط الجرعة وتزيد الأعراض الجانبية.',
      en: 'Each alters the other levels (valproate raises carbamazepine, carbamazepine lowers valproate), making dosing unstable and side effects more likely.',
    },
    management: {
      ar: 'قياس مستويات الدواءين ومراجعة طبيب الأعصاب قبل أي تعديل جرعة.',
      en: 'Measure both drug levels and involve the neurologist before any dose change.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن دوخة أو ازدواج رؤية أو رجفة.', en: 'Nursing tip: ask about dizziness, double vision or tremor.' },
    source: BATCH_C_SOURCES.carbamazepine,
  },
  {
    id: 'carbamazepine-contraceptive',
    a: 'carbamazepine',
    b: 'ethinyl estradiol',
    severity: 'severe',
    title: { ar: 'خطر فشل حبوب منع الحمل: كاربامازيبين + حبوب منع الحمل', en: 'Contraceptive failure risk: carbamazepine + oral contraceptive' },
    mechanism: {
      ar: 'الكاربامازيبين منشط قوي لإنزيمات الكبد وبيقلل مستوى هرمونات منع الحمل، فتفشل الحبوب.',
      en: 'Carbamazepine strongly induces liver enzymes and lowers contraceptive hormone levels, so the pill fails.',
    },
    management: {
      ar: 'لازم طريقة منع حمل إضافية موثوقة أو وسيلة غير هرمونية، بقرار الطبيب.',
      en: 'A reliable additional or non-hormonal contraceptive method is needed, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل كل مريضة كاربامازيبين عن وسيلة منع الحمل.', en: 'Nursing tip: ask every carbamazepine patient about contraception.' },
    source: BATCH_C_SOURCES.carbamazepine,
  },
  {
    id: 'lithium-ssri',
    a: 'lithium',
    b: 'class:ssri',
    severity: 'severe',
    title: { ar: 'خطر تسمم ليثيوم: ليثيوم + SSRI', en: 'Lithium toxicity risk: lithium + SSRI' },
    mechanism: {
      ar: 'الـSSRI قد يرفع مستوى الليثيوم ويضيف تأثيراً سيروتونينياً، فيظهر رعشة وارتباك وقيء.',
      en: 'SSRIs can raise lithium levels and add serotonergic effect, causing tremor, confusion and vomiting.',
    },
    management: {
      ar: 'الجمع شائع لكنه يحتاج مراقبة مستوى الليثيوم وأعراض التسمم، بقرار الطبيب.',
      en: 'A common combination that still needs lithium level monitoring and symptom review, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن رعشة أو إسهال أو ارتباك جديد.', en: 'Nursing tip: ask about new tremor, diarrhoea or confusion.' },
    source: BATCH_C_SOURCES.lithiumSsri,
  },
  {
    id: 'gabapentinoid-opioid',
    a: 'class:gabapentinoid',
    b: 'class:opioid',
    severity: 'severe',
    title: { ar: 'خطر تثبيط تنفسي: بريجابالين/جابابنتين + أفيونات', en: 'Respiratory depression risk: gabapentinoid + opioid' },
    mechanism: {
      ar: 'الجمع بين بريجابالين أو جابابنتين مع مسكن أفيوني يزيد النعاس وبطء التنفس، وقد يسبب وفاة — تحذير رسمي من FDA.',
      en: 'Gabapentinoids with opioids deepen sedation and slow breathing, and can be fatal — an FDA safety warning.',
    },
    management: {
      ar: 'أقل جرعة وأقصر مدة، ومتابعة النعاس وبطء التنفس، وتنبيه المرافق.',
      en: 'Lowest dose and shortest course, watching sedation and breathing, with a family member alerted.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع المسكنات الأفيونية مع كل مريض بريجابالين.', en: 'Nursing tip: review opioid painkillers in every pregabalin patient.' },
    source: BATCH_C_SOURCES.opioidSedative,
  },
  {
    id: 'quetiapine-qt',
    a: 'class:antipsychotic',
    b: 'class:cyp3a4-strong',
    severity: 'severe',
    title: { ar: 'خطر اضطراب نظم القلب: مضاد ذهان + ماكروليد', en: 'Arrhythmia risk: antipsychotic + macrolide' },
    mechanism: {
      ar: 'مضادات الذهان تطيل QT، والماكروليد يثبط CYP3A4 ويرفع تركيزها، فيزيد خطر اضطراب نظم خطير.',
      en: 'Antipsychotics prolong QT and macrolides inhibit CYP3A4 and raise their levels, increasing dangerous arrhythmia risk.',
    },
    management: {
      ar: 'يفضل مضاد حيوي بديل أو جرعة أقل مع رسم قلب لو فيه عوامل خطر، بقرار طبيب.',
      en: 'Prefer another antibiotic or a lower dose with an ECG if risk factors exist, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن خفقان أو إغماء.', en: 'Nursing tip: ask about palpitations or fainting.' },
    source: BATCH_C_SOURCES.antipsychoticQt,
  },
  {
    id: 'atomoxetine-maoi',
    a: 'atomoxetine',
    b: 'class:maoi',
    severity: 'contraindicated',
    title: { ar: 'منع الجمع: أتوموكستين + MAOI', en: 'Contraindicated: atomoxetine + MAOI' },
    mechanism: {
      ar: 'أتوموكستين يزيد النورأدرينالين، ومع MAOI يرتفع الضغط بشكل خطير ومتلازمة سيروتونين.',
      en: 'Atomoxetine raises noradrenaline; with an MAOI it can cause dangerous hypertension and serotonin syndrome.',
    },
    management: {
      ar: 'ممنوع. فاصل أسبوعين على الأقل بين إيقاف الـMAOI وبدء الأتوموكستين وبالعكس.',
      en: 'Never combine. At least a two-week washout in both directions.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع أي مضاد اكتئاب حديث قبل صرف أتوموكستين.', en: 'Nursing tip: check recent antidepressants before atomoxetine.' },
    source: BATCH_C_SOURCES.lithiumSsri,
  },
  {
    id: 'snri-maoi',
    a: 'class:snri',
    b: 'class:maoi',
    severity: 'contraindicated',
    title: { ar: 'منع الجمع: SNRI (دولوكستين/فينلافاكسين) + MAOI', en: 'Contraindicated: SNRI + MAOI' },
    mechanism: {
      ar: 'الجمع يسبب متلازمة سيروتونين وارتفاع ضغط خطير، وهو ممنوع في نشرات الدواء.',
      en: 'The combination causes serotonin syndrome and severe hypertension; it is contraindicated in labelling.',
    },
    management: {
      ar: 'ممنوع، مع فاصل أسبوعين على الأقل بين إيقاف أحدهما وبدء التاني.',
      en: 'Never combine; at least a two-week washout between stopping one and starting the other.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن أي مضاد اكتئاب قبل صرف SNRI.', en: 'Nursing tip: ask about any antidepressant before dispensing an SNRI.' },
    source: BATCH_C_SOURCES.lithiumSsri,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_C_RULES);

/** Batch D spellings: antibiotics and anti-infectives. */
const BATCH_D_ALIASES: Record<string, string[]> = {
  linezolid: ['linezolid', 'لينيزوليد'],
  rifampicin: ['rifampicin', 'rifampin', 'ريفامبيسين'],
  gentamicin: ['gentamicin', 'جنتاميسين'],
  amikacin: ['amikacin', 'اميكاسين'],
  tobramycin: ['tobramycin', 'توبراميسين'],
  neomycin: ['neomycin', 'نيوميسين'],
  vancomycin: ['vancomycin', 'فانكومايسين'],
  acyclovir: ['acyclovir', 'aciclovir', 'اسيكلوفير'],
  terbinafine: ['terbinafine', 'تيربينافين'],
  fluconazole: ['fluconazole', 'فلوكونازول'],
  miconazole: ['miconazole', 'ميكونازول'],
  clotrimazole: ['clotrimazole', 'كلوتريمازول'],
  nitazoxanide: ['nitazoxanide', 'نيتازوكسانيد'],
  sofosbuvir: ['sofosbuvir', 'سوفوسبوفير'],
  ribavirin: ['ribavirin', 'ريبافيرين'],
  chloramphenicol: ['chloramphenicol', 'كلورامفينيكول'],
  polymyxin: ['polymyxin', 'polymyxin b', 'بوليميكسين'],
  bacitracin: ['bacitracin', 'باسيتراسين'],
  'fusidic acid': ['fusidic acid', 'fucidic acid', 'حمض الفوسيديك'],
  ofloxacin: ['ofloxacin', 'اوفوكساسين'],
  spiramycin: ['spiramycin', 'سبيرامايسين'],
  cefaclor: ['cefaclor', 'سيفاكلور'],
  cefepime: ['cefepime', 'سيفيبيم'],
  ceftazidime: ['ceftazidime', 'سيفتازيديم'],
  cefoperazone: ['cefoperazone', 'سيفوبيرازون'],
  cefotaxime: ['cefotaxime', 'سيفوتاكسيم'],
  cephradine: ['cephradine', 'cefradine', 'سيفرادين'],
  ampicillin: ['ampicillin', 'امبيسيلين'],
  sulbactam: ['sulbactam', 'سولباكتام'],
  'sulphamethoxazole': ['sulphamethoxazole', 'sulfamethoxazole', 'سلفاميثوكسازول'],
  trimethoprim: ['trimethoprim', 'تريميثوبريم'],
};

Object.assign(INGREDIENT_ALIASES, BATCH_D_ALIASES);
Object.assign(INGREDIENT_ROUTE, {
  linezolid: 'systemic', rifampicin: 'systemic', gentamicin: 'systemic',
  amikacin: 'systemic', tobramycin: 'systemic', vancomycin: 'systemic',
  acyclovir: 'systemic', terbinafine: 'systemic', fluconazole: 'systemic',
  nitazoxanide: 'systemic', sofosbuvir: 'systemic', ribavirin: 'systemic',
  chloramphenicol: 'systemic', ofloxacin: 'systemic', spiramycin: 'systemic',
  cefaclor: 'systemic', cefepime: 'systemic', ceftazidime: 'systemic',
  cefoperazone: 'systemic', cefotaxime: 'systemic', cephradine: 'systemic',
  ampicillin: 'systemic', sulbactam: 'systemic', trimethoprim: 'systemic',
  'sulphamethoxazole': 'systemic',
  neomycin: 'topical', polymyxin: 'topical', bacitracin: 'topical',
  'fusidic acid': 'topical', miconazole: 'topical', clotrimazole: 'topical',
});
Object.assign(CLASS_MEMBERS, {
  'class:aminoglycoside': ['gentamicin', 'amikacin', 'tobramycin', 'neomycin'],
  'class:rifamycin': ['rifampicin'],
  'class:anticoagulant': ['warfarin', 'acenocoumarol', 'rivaroxaban', 'apixaban', 'dabigatran', 'edoxaban'],
});

const BATCH_D_SOURCES = {
  linezolid: MEDLINE('MedlinePlus — Linezolid: Drug interactions (SSRIs, MAOIs, serotonin syndrome)', 'https://medlineplus.gov/druginfo/meds/a601226.html'),
  rifampicin: MEDLINE('MedlinePlus — Rifampin: Drug interactions (contraceptives, warfarin, anticoagulants)', 'https://medlineplus.gov/druginfo/meds/a682403.html'),
  aminoglycoside: MEDLINE('MedlinePlus — Gentamicin: Drug interactions (loop diuretics, ototoxicity)', 'https://medlineplus.gov/druginfo/meds/a682275.html'),
  fqSteroid: MEDLINE('FDA Drug Safety Communication — Fluoroquinolones and tendon rupture with corticosteroids', 'https://www.fda.gov/drugs/drug-safety-and-availability/fda-drug-safety-communication-fda-requires-label-changes-fluoroquinolone-antibiotics'),
  cotrimPotassium: MEDLINE('MedlinePlus — Trimethoprim/sulfamethoxazole: Drug interactions (hyperkalemia with ACE inhibitors)', 'https://medlineplus.gov/druginfo/meds/a684026.html'),
};

const BATCH_D_RULES: DrugInteractionRule[] = [
  {
    id: 'linezolid-ssri',
    a: 'linezolid',
    b: 'class:ssri',
    severity: 'severe',
    title: { ar: 'خطر متلازمة سيروتونين: لينيزوليد + SSRI', en: 'Serotonin syndrome risk: linezolid + SSRI' },
    mechanism: {
      ar: 'اللينيزوليد مثبط MAOI ضعيف ويرفع السيروتونين، ومع SSRI يرتفع خطر متلازمة سيروتونين (حرارة، رجفة، تشنجات).',
      en: 'Linezolid is a weak MAO inhibitor and raises serotonin; with an SSRI the risk of serotonin syndrome (fever, rigidity, seizures) rises.',
    },
    management: {
      ar: 'الطبيب يقرر: مضاد حيوي بديل، أو إيقاف الـSSRI مؤقتاً تحت إشرافه. متوقفش الـSSRI من نفسك.',
      en: 'The prescriber decides: another antibiotic, or a temporary SSRI pause under supervision. Never stop the SSRI on your own.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن مضاد الاكتئاب قبل صرف لينيزوليد.', en: 'Nursing tip: ask about antidepressants before dispensing linezolid.' },
    source: BATCH_D_SOURCES.linezolid,
  },
  {
    id: 'linezolid-maoi',
    a: 'linezolid',
    b: 'class:maoi',
    severity: 'contraindicated',
    title: { ar: 'منع الجمع: لينيزوليد + MAOI', en: 'Contraindicated: linezolid + MAOI' },
    mechanism: {
      ar: 'الجمع يسبب متلازمة سيروتونين شديدة وارتفاع ضغط، وهو ممنوع في النشرة.',
      en: 'The combination causes severe serotonin syndrome and hypertension; it is contraindicated in labelling.',
    },
    management: {
      ar: 'ممنوع. لازم مضاد حيوي بديل.',
      en: 'Never combine; use another antibiotic.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع الأدوية النفسية قبل صرف لينيزوليد.', en: 'Nursing tip: review psychiatric medicines before linezolid.' },
    source: BATCH_D_SOURCES.linezolid,
  },
  {
    id: 'rifampicin-contraceptive',
    a: 'rifampicin',
    b: 'ethinyl estradiol',
    severity: 'severe',
    title: { ar: 'خطر فشل حبوب منع الحمل: ريفامبيسين', en: 'Contraceptive failure risk: rifampicin' },
    mechanism: {
      ar: 'الريفامبيسين منشط قوي لإنزيمات الكبد ويقلل مستوى هرمونات منع الحمل، فتفشل الحبوب.',
      en: 'Rifampicin strongly induces liver enzymes and lowers contraceptive hormone levels, so the pill fails.',
    },
    management: {
      ar: 'طريقة منع حمل إضافية موثوقة أثناء الكورس وشهر بعده، بقرار الطبيب.',
      en: 'A reliable additional contraceptive method during the course and for a month after, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل كل مريضة ريفامبيسين عن وسيلة المنع.', en: 'Nursing tip: ask every rifampicin patient about contraception.' },
    source: BATCH_D_SOURCES.rifampicin,
  },
  {
    id: 'rifampicin-warfarin',
    a: 'rifampicin',
    b: 'warfarin',
    severity: 'severe',
    title: { ar: 'خطر جلطات: ريفامبيسين + وارفارين', en: 'Clotting risk: rifampicin + warfarin' },
    mechanism: {
      ar: 'الريفامبيسين ينشط إنزيمات الكبد ويسرّع تكسير الوارفارين، فينخفض INR ويرتفع خطر الجلطات.',
      en: 'Rifampicin induces liver enzymes and speeds warfarin breakdown, lowering INR and raising clot risk.',
    },
    management: {
      ar: 'مراقبة INR بشكل متكرر وتعديل الجرعة بقرار طبيب، وأيضاً بعد إيقاف الريفامبيسين.',
      en: 'Frequent INR checks and dose adjustment by the prescriber, including after rifampicin is stopped.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: ذكّر المريض بتحليل INR أثناء وبعد الكورس.', en: 'Nursing tip: remind about INR checks during and after the course.' },
    source: BATCH_D_SOURCES.rifampicin,
  },
  {
    id: 'aminoglycoside-loop',
    a: 'class:aminoglycoside',
    b: 'class:loop-diuretic',
    severity: 'severe',
    title: { ar: 'خطر سمع وكلى: أمينوغليكوزيد + مدر العروة', en: 'Ototoxicity and kidney risk: aminoglycoside + loop diuretic' },
    mechanism: {
      ar: 'الاثنان يضران الأذن الداخلية والكلى، والجمع يضاعف خطر فقدان السمع المؤقت أو الدائم والفشل الكلوي.',
      en: 'Both injure the inner ear and kidneys; together they multiply the risk of temporary or permanent hearing loss and renal failure.',
    },
    management: {
      ar: 'استخدام لأقصر مدة وبأقل جرعة مع متابعة وظائف الكلى والسمع، بقرار طبيب.',
      en: 'Shortest course and lowest dose with renal function and hearing follow-up, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن طنين أو ضعف سمع أو قلة بول.', en: 'Nursing tip: ask about tinnitus, hearing loss or reduced urine output.' },
    source: BATCH_D_SOURCES.aminoglycoside,
  },
  {
    id: 'fluoroquinolone-corticosteroid',
    a: 'class:fluoroquinolone',
    b: 'class:corticosteroid',
    severity: 'severe',
    title: { ar: 'خطر تمزق وتر: فلوروكينولون + كورتيزون', en: 'Tendon rupture risk: fluoroquinolone + corticosteroid' },
    mechanism: {
      ar: 'الجمع بين مضاد فلوروكينولون وكورتيزون يزيد خطر التهاب وتمزق وتر أخيل، خاصة فوق 60 سنة.',
      en: 'Fluoroquinolones with corticosteroids increase the risk of Achilles tendinitis and rupture, especially over 60.',
    },
    management: {
      ar: 'لو فيه بديل مضاد حيوي يكون أفضل. أي ألم وتر = إيقاف ومتابعة طبية فورية.',
      en: 'Prefer another antibiotic. Any tendon pain means stop and seek prompt medical review.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن ألم في الكعب أو وتر الرجل.', en: 'Nursing tip: ask about heel or Achilles pain.' },
    source: BATCH_D_SOURCES.fqSteroid,
  },
  {
    id: 'cotrimoxazole-potassium',
    a: 'co-trimoxazole',
    b: 'class:acei',
    severity: 'severe',
    title: { ar: 'خطر بوتاسيوم عالٍ: كوتريموكسازول + ACE inhibitor', en: 'Hyperkalemia risk: co-trimoxazole + ACE inhibitor' },
    mechanism: {
      ar: 'التريميثوبريم يقلل طرد البوتاسيوم في الكلى، ومع ACEi يرتفع البوتاسيوم بالدم وقد يسبب اضطراب نظم.',
      en: 'Trimethoprim reduces renal potassium excretion; with an ACE inhibitor potassium can rise enough to cause arrhythmia.',
    },
    management: {
      ar: 'تحليل بوتاسيوم وكرياتينين خلال الكورس، خاصة لكبار السن ومريض الكلى، بقرار طبيب.',
      en: 'Potassium and creatinine checks during the course, especially in older or kidney patients, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن ضعف أو خفقان أثناء الكورس.', en: 'Nursing tip: ask about weakness or palpitations during the course.' },
    source: BATCH_D_SOURCES.cotrimPotassium,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_D_RULES);

/** Batch E spellings: respiratory, allergy, urology and the rest. */
const BATCH_E_ALIASES: Record<string, string[]> = {
  sildenafil: ['sildenafil', 'sildenafil citrate', 'سيلدينافيل'],
  tadalafil: ['tadalafil', 'تادالافيل'],
  vardenafil: ['vardenafil', 'vardenafil hydrochloride', 'فاردينافيل'],
  dapoxetine: ['dapoxetine', 'dapoxetine hydrochloride', 'دابوكستين'],
  tamsulosin: ['tamsulosin', 'tamsulosin hydrochloride', 'تامسولوسين'],
  doxazosin: ['doxazosin', 'doxazosin mesylate', 'دوكسازوسين'],
  theophylline: ['theophylline', 'aminophylline', 'ثيوفيلين'],
  methotrexate: ['methotrexate', 'ميثوتريكسات'],
  donepezil: ['donepezil', 'donepezil hydrochloride', 'دونيبيزيل'],
  rivastigmine: ['rivastigmine', 'ريفاستيجمين'],
  memantine: ['memantine', 'memantine hydrochloride', 'ميمانتين'],
  orlistat: ['orlistat', 'اورليستات'],
  salbutamol: ['salbutamol', 'albuterol', 'سالبوتامول'],
  montelukast: ['montelukast', 'montelukast sodium', 'مونتيلوكاست'],
  fexofenadine: ['fexofenadine', 'فيكسوفينادين'],
  desloratadine: ['desloratadine', 'ديسلوراتادين'],
  levocetirizine: ['levocetirizine', 'ليفوسيتريزين'],
  cetirizine: ['cetirizine', 'cetirizine hydrochloride', 'سيتريزين'],
  loratadine: ['loratadine', 'لوراتادين'],
  diphenhydramine: ['diphenhydramine', 'ديفينهيدرامين'],
  ketotifen: ['ketotifen', 'كيتوتيفين'],
  guaifenesin: ['guaifenesin', 'جوايفينيسين'],
  acetylcysteine: ['acetylcysteine', 'n-acetylcysteine', 'اسيتيل سيستين'],
  ambroxol: ['ambroxol', 'امبروكسول'],
  bromhexine: ['bromhexine', 'برومهيكسين'],
  dextromethorphan: ['dextromethorphan', 'ديكستروميثورفان'],
  phenylephrine: ['phenylephrine', 'فينيلفرين'],
  budesonide: ['budesonide', 'بوديسونيد'],
  'fluticasone propionate': ['fluticasone propionate', 'fluticasone', 'فلوتيكازون'],
  betahistine: ['betahistine', 'بيتاهيستين'],
  timolol: ['timolol', 'timolol maleate', 'تيمولول'],
  dorzolamide: ['dorzolamide', 'دورزولاميد'],
  olopatadine: ['olopatadine', 'اولوباتادين'],
  'nitroglycerin': ['nitroglycerin', 'glyceryl trinitrate', 'نيتروجليسرين'],
  'isosorbide dinitrate': ['isosorbide dinitrate', 'isosorbide mononitrate', 'ايزوسوربيد'],
  erythropoietin: ['erythropoietin', 'erythropoietin-alpha', 'اريثروبويتين'],
};

Object.assign(INGREDIENT_ALIASES, BATCH_E_ALIASES);
Object.assign(INGREDIENT_ROUTE, {
  sildenafil: 'systemic', tadalafil: 'systemic', vardenafil: 'systemic',
  dapoxetine: 'systemic', tamsulosin: 'systemic', theophylline: 'systemic',
  methotrexate: 'systemic', donepezil: 'systemic', rivastigmine: 'systemic',
  memantine: 'systemic', orlistat: 'systemic', salbutamol: 'systemic',
  montelukast: 'systemic', fexofenadine: 'systemic', desloratadine: 'systemic',
  levocetirizine: 'systemic', cetirizine: 'systemic', loratadine: 'systemic',
  diphenhydramine: 'systemic', ketotifen: 'systemic', guaifenesin: 'systemic',
  acetylcysteine: 'systemic', ambroxol: 'systemic', bromhexine: 'systemic',
  dextromethorphan: 'systemic', phenylephrine: 'systemic', budesonide: 'systemic',
  'fluticasone propionate': 'systemic', betahistine: 'systemic',
  erythropoietin: 'systemic', nitroglycerin: 'systemic',
  'isosorbide dinitrate': 'systemic',
  timolol: 'topical', dorzolamide: 'topical', olopatadine: 'topical',
});
Object.assign(CLASS_MEMBERS, {
  'class:pde5': ['sildenafil', 'tadalafil', 'vardenafil'],
  'class:nitrate': ['nitroglycerin', 'isosorbide dinitrate'],
  'class:alpha-blocker': ['doxazosin', 'tamsulosin'],
  'class:sedating-antihistamine': ['diphenhydramine', 'chlorpheniramine', 'ketotifen'],
  'class:anticholinergic': ['solifenacin', 'diphenhydramine', 'chlorpheniramine', 'ketotifen'],
});

const BATCH_E_SOURCES = {
  pde5Nitrate: MEDLINE('FDA label — Viagra (sildenafil): contraindicated with nitrates', 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2014/020895s038lbl.pdf'),
  pde5Alpha: MEDLINE('MedlinePlus — Sildenafil: Drug interactions (alpha-blockers, hypotension)', 'https://medlineplus.gov/druginfo/meds/a699015.html'),
  theophylline: MEDLINE('MedlinePlus — Theophylline: Drug interactions (ciprofloxacin, macrolides, toxicity)', 'https://medlineplus.gov/druginfo/meds/a681006.html'),
  methotrexate: MEDLINE('MedlinePlus — Methotrexate: Drug interactions (NSAIDs increase toxicity)', 'https://medlineplus.gov/druginfo/meds/a682019.html'),
  donepezil: MEDLINE('MedlinePlus — Donepezil: anticholinergic medicines oppose its effect', 'https://medlineplus.gov/druginfo/meds/a697025.html'),
  orlistat: MEDLINE('MedlinePlus — Orlistat: reduced absorption of fat-soluble vitamins and warfarin effect', 'https://medlineplus.gov/druginfo/meds/a699022.html'),
};

const BATCH_E_RULES: DrugInteractionRule[] = [
  {
    id: 'pde5-nitrate',
    a: 'class:pde5',
    b: 'class:nitrate',
    severity: 'contraindicated',
    title: { ar: 'منع الجمع: منشطات (سيلدينافيل/تادالافيل) + نيترات القلب', en: 'Contraindicated: PDE5 inhibitor + nitrate' },
    mechanism: {
      ar: 'الاثنان يوسعان الأوعية الدموية، والجمع يسبب هبوطاً حاداً وخطيراً في الضغط قد يؤدي للإغماء أو الوفاة.',
      en: 'Both dilate blood vessels; together they cause a sharp, dangerous drop in blood pressure that can lead to collapse or death.',
    },
    management: {
      ar: 'ممنوع تماماً. لازم 24 ساعة على الأقل بين السيلدينافيل والنيترات (48 ساعة للتادالافيل)، وأي ألم صدر بعد المنشط = إسعاف فوراً مع إبلاغ الطبيب إنه أخد المنشط.',
      en: 'Absolutely contraindicated. At least 24 hours between sildenafil and a nitrate (48 for tadalafil). Chest pain after a PDE5 inhibitor is an emergency — tell the team the drug was taken.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن أدوية الذبحة والمنشطات في نفس الزيارة.', en: 'Nursing tip: ask about angina medicines and ED drugs in the same visit.' },
    source: BATCH_E_SOURCES.pde5Nitrate,
  },
  {
    id: 'pde5-alpha-blocker',
    a: 'class:pde5',
    b: 'class:alpha-blocker',
    severity: 'severe',
    title: { ar: 'خطر هبوط ضغط: منشطات + موسعات البروستاتا', en: 'Hypotension risk: PDE5 inhibitor + alpha-blocker' },
    mechanism: {
      ar: 'الاثنان يوسعان الأوعية، والجمع يسبب دوخة وهبوطاً في الضغط عند الوقوف، خاصة أول جرعة.',
      en: 'Both dilate vessels; together they cause dizziness and postural hypotension, especially with the first dose.',
    },
    management: {
      ar: 'افصل الجرعات بفترة (4 ساعات على الأقل) وابدأ بأقل جرعة، وقيس الضغط، وبقرار طبيب.',
      en: 'Space doses (at least 4 hours), start at the lowest dose, check BP, and let the prescriber decide.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: نبّه المريض يقوم ببطء من السرير.', en: 'Nursing tip: advise standing up slowly.' },
    source: BATCH_E_SOURCES.pde5Alpha,
  },
  {
    id: 'theophylline-fluoroquinolone',
    a: 'theophylline',
    b: 'class:fluoroquinolone',
    severity: 'severe',
    title: { ar: 'خطر تسمم ثيوفيلين: ثيوفيلين + فلوروكينولون', en: 'Theophylline toxicity risk: theophylline + fluoroquinolone' },
    mechanism: {
      ar: 'الفلوروكينولون يثبط استقلاب الثيوفيلين فيرتفع مستواه بالدم ويسبب قيء ورفرفة قلب وتشنجات.',
      en: 'Fluoroquinolones inhibit theophylline metabolism, raising levels and causing vomiting, palpitations and seizures.',
    },
    management: {
      ar: 'يفضل مضاد حيوي بديل. لو لازم، تقليل جرعة الثيوفيلين وقياس مستواه بقرار طبيب.',
      en: 'Prefer another antibiotic. If unavoidable, lower the theophylline dose and measure the level, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن غثيان أو خفقان أثناء الكورس.', en: 'Nursing tip: ask about nausea or palpitations during the course.' },
    source: BATCH_E_SOURCES.theophylline,
  },
  {
    id: 'methotrexate-nsaid',
    a: 'methotrexate',
    b: 'class:nsaid',
    severity: 'severe',
    title: { ar: 'خطر تسمم ميثوتريكسات: ميثوتريكسات + مسكنات NSAID', en: 'Methotrexate toxicity risk: methotrexate + NSAID' },
    mechanism: {
      ar: 'الـNSAID يقلل طرد الميثوتريكسات في الكلى فيرتفع مستواه ويسبب تسمماً دموياً وكبدياً.',
      en: 'NSAIDs reduce renal methotrexate clearance, raising levels and causing blood and liver toxicity.',
    },
    management: {
      ar: 'باراسيتامول بدل الـNSAID. لو لزم، يكون بقرار طبيب مع تحاليل دم وكبد.',
      en: 'Paracetamol instead of an NSAID. If needed, only with prescriber approval and blood/liver monitoring.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل مريض الميثوتريكسات عن أي مسكن.', en: 'Nursing tip: ask methotrexate patients about any painkiller.' },
    source: BATCH_E_SOURCES.methotrexate,
  },
  {
    id: 'donepezil-anticholinergic',
    a: 'donepezil',
    b: 'class:anticholinergic',
    severity: 'moderate',
    title: { ar: 'تعارض مفعول: دونيبيزيل + مضادات الكولين', en: 'Opposing effects: donepezil + anticholinergic' },
    mechanism: {
      ar: 'الدونيبيزيل يزيد الأسيتيل كولين والمضاد الكوليني يقلله، فيقل مفعول دواء ألزهايمر وتزيد أعراض النسيان والارتباك.',
      en: 'Donepezil raises acetylcholine while the anticholinergic lowers it, blunting the dementia drug and worsening confusion.',
    },
    management: {
      ar: 'راجع الحاجة للدواء المضاد للكولين مع الطبيب، واستبدله بدواء أقل تأثيراً على الذاكرة.',
      en: 'Review the need for the anticholinergic with the prescriber and substitute a friendlier option.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع أدوية المثانة والحساسية لمريض ألزهايمر.', en: 'Nursing tip: review bladder and allergy medicines in dementia patients.' },
    source: BATCH_E_SOURCES.donepezil,
  },
  {
    id: 'orlistat-warfarin',
    a: 'orlistat',
    b: 'warfarin',
    severity: 'moderate',
    title: { ar: 'حذر: أورليستات + وارفارين', en: 'Caution: orlistat + warfarin' },
    mechanism: {
      ar: 'الأورليستات يقلل امتصاص فيتامين K من الأكل فيتغير INR بشكل غير متوقع.',
      en: 'Orlistat reduces dietary vitamin K absorption, so INR can shift unpredictably.',
    },
    management: {
      ar: 'مراقبة INR بشكل أقرب بعد بدء أو إيقاف الأورليستات.',
      en: 'Closer INR monitoring after starting or stopping orlistat.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: ذكّر المريض بتحليل INR بعد أي تغيير في الوزن أو الدايت.', en: 'Nursing tip: remind about INR checks after any weight or diet change.' },
    source: BATCH_E_SOURCES.orlistat,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_E_RULES);

const BATCH_A_SOURCES_2 = {
  anticoagAntiplatelet: MEDLINE('MedlinePlus — Warfarin: bleeding risk with antiplatelet medicines', 'https://medlineplus.gov/druginfo/meds/a682277.html'),
  anticoagSsri: MEDLINE('FDA label — Eliquis (apixaban): bleeding with SSRIs/SNRIs', 'https://www.accessdata.fda.gov/drugsatfda_docs/label/2021/202155s029lbl.pdf'),
  azoleDoac: MEDLINE('MedlinePlus — Fluconazole: interactions with anticoagulants', 'https://medlineplus.gov/druginfo/meds/a690047.html'),
  warfarinPpi: MEDLINE('MedlinePlus — Omeprazole: interactions with warfarin', 'https://medlineplus.gov/druginfo/meds/a693050.html'),
  bbDigoxin: MEDLINE('MedlinePlus — Digoxin: interactions with beta-blockers (bradycardia)', 'https://medlineplus.gov/druginfo/meds/a682301.html'),
  amiodaroneBb: MEDLINE('MedlinePlus — Amiodarone: interactions with beta-blockers', 'https://medlineplus.gov/druginfo/meds/a684042.html'),
  allopurinolAcei: MEDLINE('MedlinePlus — Allopurinol: hypersensitivity risk with ACE inhibitors', 'https://medlineplus.gov/druginfo/meds/a682673.html'),
  steroidDiuretic: MEDLINE('MedlinePlus — Prednisone: potassium loss with diuretics', 'https://medlineplus.gov/druginfo/meds/a601102.html'),
};

const BATCH_A_RULES_4: DrugInteractionRule[] = [
  {
    id: 'anticoagulant-antiplatelet',
    a: 'class:anticoagulant',
    b: 'class:antiplatelet',
    severity: 'severe',
    title: { ar: 'خطر نزيف: مضاد تجلط + مضاد صفائح', en: 'Bleeding risk: anticoagulant + antiplatelet' },
    mechanism: {
      ar: 'الاثنان يقللان قدرة الدم على التجلط بآليتين مختلفتين، فيتضاعف خطر النزيف خاصة الهضمي والمخي.',
      en: 'Both reduce clotting through different mechanisms, multiplying bleeding risk, especially GI and intracranial.',
    },
    management: {
      ar: 'الجمع شائع بعد الجلطات لكنه بقرار طبيب، مع مراقبة علامات النزيف وعدم إضافة مسكنات بدون استشارة.',
      en: 'Common after cardiac events but decided by the prescriber, with bleeding monitoring and no painkillers without advice.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: راجع علامات النزيف مع كل مريض على الاثنين.', en: 'Nursing tip: review bleeding signs for every patient on both.' },
    source: BATCH_A_SOURCES_2.anticoagAntiplatelet,
  },
  {
    id: 'anticoagulant-ssri',
    a: 'class:anticoagulant',
    b: 'class:ssri',
    severity: 'severe',
    title: { ar: 'خطر نزيف: مضاد تجلط + SSRI', en: 'Bleeding risk: anticoagulant + SSRI' },
    mechanism: {
      ar: 'الـSSRI يضعف وظيفة الصفائح، ومع مضاد التجلط يرتفع خطر النزيف الهضمي خصوصاً في أول شهور العلاج.',
      en: 'SSRIs impair platelet function; with an anticoagulant the GI bleeding risk rises, especially early in treatment.',
    },
    management: {
      ar: 'مراقبة علامات النزيف، وحماية معدة بقرار طبيب، وتجنب المسكنات NSAID.',
      en: 'Monitor for bleeding, gastroprotection by prescriber decision, and avoid NSAIDs.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن كدمات أو براز أسود.', en: 'Nursing tip: ask about bruising or black stools.' },
    source: BATCH_A_SOURCES_2.anticoagSsri,
  },
  {
    id: 'doac-azole',
    a: 'class:doac',
    b: 'fluconazole',
    severity: 'severe',
    title: { ar: 'خطر نزيف: مضاد تجلط حديث + فلوكونازول', en: 'Bleeding risk: DOAC + fluconazole' },
    mechanism: {
      ar: 'الفلوكونازول يثبط إنزيمات الكبد ويرفع تركيز الريفاروكسابان/الأبيكسابان، فيزيد خطر النزيف.',
      en: 'Fluconazole inhibits liver enzymes and raises rivaroxaban/apixaban levels, increasing bleeding risk.',
    },
    management: {
      ar: 'الطبيب يختار مضاد فطريات بديل أو يقلل جرعة مضاد التجلط مع مراقبة النزيف.',
      en: 'The prescriber chooses another antifungal or lowers the anticoagulant dose with bleeding monitoring.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن أي مضاد فطريات قبل صرف مضاد التجلط.', en: 'Nursing tip: ask about antifungals before dispensing an anticoagulant.' },
    source: BATCH_A_SOURCES_2.azoleDoac,
  },
  {
    id: 'warfarin-ppi',
    a: 'warfarin',
    b: 'class:ppi',
    severity: 'moderate',
    title: { ar: 'حذر: وارفارين + أوميبرازول', en: 'Caution: warfarin + omeprazole' },
    mechanism: {
      ar: 'الأوميبرازول يثبط CYP2C19 وقد يرفع تأثير الوارفارين قليلاً فيرتفع INR.',
      en: 'Omeprazole inhibits CYP2C19 and can modestly increase warfarin effect and INR.',
    },
    management: {
      ar: 'مراقبة INR بعد بدء أو إيقاف الـPPI، وبقرار طبيب.',
      en: 'Check INR after starting or stopping the PPI, decided by the prescriber.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: ذكّر بتحليل INR بعد تغيير أدوية المعدة.', en: 'Nursing tip: remind about INR after any stomach-medicine change.' },
    source: BATCH_A_SOURCES_2.warfarinPpi,
  },
  {
    id: 'antiplatelet-ssri',
    a: 'class:antiplatelet',
    b: 'class:ssri',
    severity: 'severe',
    title: { ar: 'خطر نزيف: مضاد صفائح + SSRI', en: 'Bleeding risk: antiplatelet + SSRI' },
    mechanism: {
      ar: 'الاثنان يقللان وظيفة الصفائح، فيرتفع خطر النزيف الهضمي.',
      en: 'Both impair platelet function, raising GI bleeding risk.',
    },
    management: {
      ar: 'مراقبة علامات النزيف وتجنب المسكنات NSAID، وحماية معدة بقرار طبيب.',
      en: 'Watch for bleeding, avoid NSAIDs, gastroprotection by prescriber decision.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن كدمات أو نزيف لثة.', en: 'Nursing tip: ask about bruising or gum bleeding.' },
    source: BATCH_A_SOURCES_2.anticoagSsri,
  },
  {
    id: 'beta-blocker-digoxin',
    a: 'class:beta-blocker',
    b: 'digoxin',
    severity: 'severe',
    title: { ar: 'خطر بطء القلب: حاصرات بيتا + ديجوكسين', en: 'Bradycardia risk: beta-blocker + digoxin' },
    mechanism: {
      ar: 'الاثنان يبطئان توصيل القلب، فيحدث بطء شديد أو حصار أذيني بطيني.',
      en: 'Both slow cardiac conduction, risking severe bradycardia or AV block.',
    },
    management: {
      ar: 'مراقبة النبض والضغط ورسم القلب، وأي نبض أقل من 50 أو دوخة شديدة = مراجعة فورية.',
      en: 'Monitor pulse, BP and ECG; a pulse under 50 or marked dizziness needs urgent review.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: علّم المريض قياس النبض.', en: 'Nursing tip: teach pulse checks.' },
    source: BATCH_A_SOURCES_2.bbDigoxin,
  },
  {
    id: 'amiodarone-beta-blocker',
    a: 'amiodarone',
    b: 'class:beta-blocker',
    severity: 'severe',
    title: { ar: 'خطر بطء القلب: أميودارون + حاصرات بيتا', en: 'Bradycardia risk: amiodarone + beta-blocker' },
    mechanism: {
      ar: 'الاثنان يبطئان القلب ويقللان التوصيل، فيرتفع خطر البطء الشديد والحصار.',
      en: 'Both slow the heart and conduction, raising the risk of severe bradycardia and block.',
    },
    management: {
      ar: 'مراقبة النبض ورسم القلب بقرار طبيب قلب.',
      en: 'Pulse and ECG monitoring, decided by the cardiologist.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: اسأل عن دوخة أو إغماء.', en: 'Nursing tip: ask about dizziness or fainting.' },
    source: BATCH_A_SOURCES_2.amiodaroneBb,
  },
  {
    id: 'loop-diuretic-lithium',
    a: 'class:loop-diuretic',
    b: 'lithium',
    severity: 'severe',
    title: { ar: 'خطر تسمم ليثيوم: مدر العروة + ليثيوم', en: 'Lithium toxicity risk: loop diuretic + lithium' },
    mechanism: {
      ar: 'مدر العروة يقلل طرد الليثيوم في الكلى ويزيد الجفاف، فيرتفع مستواه بالدم.',
      en: 'Loop diuretics reduce lithium clearance and cause dehydration, raising serum levels.',
    },
    management: {
      ar: 'قياس مستوى الليثيوم ووظائف الكلى، وتعديل الجرعة بقرار طبيب.',
      en: 'Lithium level and renal function checks with prescriber-led dose adjustment.',
    },
    nursingTip: { ar: 'إرشاد تمريضي: نبّه على شرب سوائل كافية وتجنب الجفاف.', en: 'Nursing tip: advise adequate fluids and avoiding dehydration.' },
    source: MATRIX_SOURCES.lithiumNsaid,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_A_RULES_4);

/* ------------------------------------------------------------------------- *
 * Batch F — renin-angiotensin system, potassium and diuretics.
 * Sources: the FDA-approved ARB label (losartan/valsartan) sections 7.1 and
 * 7.4, and the MedlinePlus pages for losartan, lisinopril and spironolactone.
 * ------------------------------------------------------------------------- */
const BATCH_F_SOURCES = {
  arbLabel: MEDLINE(
    'FDA label — Angiotensin II receptor blocker: 7.1 agents increasing serum potassium, 7.4 dual RAS blockade',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2025/218772s000lbl.pdf',
  ),
  losartanMlp: MEDLINE(
    'MedlinePlus — Losartan: Drug interactions (potassium supplements, salt substitutes)',
    'https://medlineplus.gov/druginfo/meds/a695008.html',
  ),
  lisinoprilMlp: MEDLINE(
    'MedlinePlus — Lisinopril: Drug interactions (potassium supplements, NSAIDs)',
    'https://medlineplus.gov/druginfo/meds/a692051.html',
  ),
};

const BATCH_F_RULES: DrugInteractionRule[] = [
  {
    id: 'acei-arb-dual-blockade',
    a: 'class:acei',
    b: 'class:arb',
    severity: 'severe',
    title: {
      ar: 'حجب مزدوج لنظام الرينين: ACE inhibitor + ARB',
      en: 'Dual RAS blockade: ACE inhibitor + ARB',
    },
    mechanism: {
      ar: 'الجمع بين مثبط ACE وحاصر ARB يحجب النظام مرتين، ويزيد خطر هبوط الضغط والإغماء وفرط البوتاسيوم وتدهور وظائف الكلى مقارنة بأي واحد منهم لوحده.',
      en: 'Combining an ACE inhibitor with an ARB blocks the renin-angiotensin system twice and increases the risk of hypotension, syncope, hyperkalemia and deterioration of renal function compared with either agent alone.',
    },
    management: {
      ar: 'الأفضل عدم الجمع. لو الجمع ضروري بقرار طبيب: متابعة البوتاسيوم ووظائف الكلى والضغط بانتظام.',
      en: 'Combining them is not recommended. If a prescriber decides it is necessary, monitor potassium, renal function and blood pressure closely.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن دواء تاني من نفس العائلة قبل الإضافة، ونبّه على أعراض الدوخة والإغماء.',
      en: 'Nursing tip: ask about another agent from the same family before adding, and warn about dizziness and fainting.',
    },
    source: BATCH_F_SOURCES.arbLabel,
  },
  {
    id: 'arb-potassium-sparing',
    a: 'class:arb',
    b: 'class:potassium-sparing',
    severity: 'severe',
    title: {
      ar: 'خطر فرط بوتاسيوم: ARB + مدر حافظ للبوتاسيوم',
      en: 'Hyperkalemia risk: ARB + potassium-sparing diuretic',
    },
    mechanism: {
      ar: 'الاثنان يرفعان مستوى البوتاسيوم بالدم، والجمع بينهما قد يسبب فرط بوتاسيوم خطر على القلب.',
      en: 'Both raise serum potassium; together they can cause dangerous hyperkalemia.',
    },
    management: {
      ar: 'قياس البوتاسيوم ووظائف الكلى بعد البدء وأي تعديل للجرعة، وتجنب مكملات البوتاسيوم وبدائل الملح.',
      en: 'Check potassium and renal function after starting and after any dose change; avoid potassium supplements and salt substitutes.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: نبّه على أعراض فرط البوتاسيوم (ضعف عضلي، خفقان) وامنع بدائل الملح.',
      en: 'Nursing tip: warn about muscle weakness and palpitations, and avoid potassium-based salt substitutes.',
    },
    source: BATCH_F_SOURCES.arbLabel,
  },
  {
    id: 'arb-potassium-supplement',
    a: 'class:arb',
    b: 'class:potassium-supplement',
    severity: 'severe',
    title: {
      ar: 'خطر فرط بوتاسيوم: ARB + مكمل بوتاسيوم',
      en: 'Hyperkalemia risk: ARB + potassium supplement',
    },
    mechanism: {
      ar: 'حاصر ARB يقلل طرد البوتاسيوم، وإضافة مكمل بوتاسيوم أو بديل ملح غني بالبوتاسيوم قد ترفعه لمستوى خطر.',
      en: 'ARBs reduce potassium excretion; adding a potassium supplement or potassium-rich salt substitute can push levels into a dangerous range.',
    },
    management: {
      ar: 'تجنب المكملات وبدائل الملح إلا بقرار طبيب مع قياس البوتاسيوم.',
      en: 'Avoid supplements and salt substitutes unless a prescriber decides otherwise, with potassium monitoring.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: راجع كل المكملات والفيتامينات التي يتناولها المريض.',
      en: 'Nursing tip: review every supplement the patient takes.',
    },
    source: BATCH_F_SOURCES.losartanMlp,
  },
  {
    id: 'potassium-sparing-potassium-supplement',
    a: 'class:potassium-sparing',
    b: 'class:potassium-supplement',
    severity: 'severe',
    title: {
      ar: 'خطر فرط بوتاسيوم: مدر حافظ للبوتاسيوم + مكمل بوتاسيوم',
      en: 'Hyperkalemia risk: potassium-sparing diuretic + potassium supplement',
    },
    mechanism: {
      ar: 'المدر الحافظ للبوتاسيوم يقلل طرد البوتاسيوم، فإضافة مكمل أو بديل ملح غني بالبوتاسيوم تسبب فرط بوتاسيوم.',
      en: 'Potassium-sparing diuretics reduce potassium excretion, so a supplement or potassium-rich salt substitute causes hyperkalemia.',
    },
    management: {
      ar: 'تجنب الجمع، ولو الطبيب قرر مكمل: قياس البوتاسيوم بانتظام. بدائل الملح المحتوية على بوتاسيوم ممنوعة أثناء العلاج.',
      en: 'Avoid the combination; if a prescriber adds a supplement, monitor potassium. Potassium-containing salt substitutes should not be used during therapy.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن بدائل الملح المنزلية، فهي سبب شائع لفرط البوتاسيوم.',
      en: 'Nursing tip: ask about salt substitutes at home, a common cause of hyperkalemia.',
    },
    source: MATRIX_SOURCES.aceiSpironolactone,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_F_RULES);

/* ------------------------------------------------------------------------- *
 * Batch G — anticoagulants and platelet agents.
 * Source: the FDA-approved ELIQUIS (apixaban) prescribing information, sections
 * 5 (bleeding risk with drugs affecting hemostasis), 7.1 (combined P-gp and
 * strong CYP3A4 inhibitors) and 7.2 (combined P-gp and strong CYP3A4 inducers),
 * plus the MedlinePlus apixaban page.
 * ------------------------------------------------------------------------- */
const BATCH_G_SOURCES = {
  eliquisPi: MEDLINE(
    'FDA prescribing information — ELIQUIS (apixaban): 5 bleeding risk, 7.1 inhibitors, 7.2 inducers',
    'https://packageinserts.bms.com/pi/pi_eliquis.pdf',
  ),
  apixabanMlp: MEDLINE(
    'MedlinePlus — Apixaban: Drug interactions (antiplatelets, NSAIDs, St. John\u2019s wort)',
    'https://medlineplus.gov/druginfo/meds/a613032.html',
  ),
};

const BATCH_G_RULES: DrugInteractionRule[] = [
  {
    id: 'doac-antiplatelet-bleeding',
    a: 'class:doac',
    b: 'class:antiplatelet',
    severity: 'severe',
    title: {
      ar: 'خطر نزيف: مضاد تجلط حديث + مضاد صفائح',
      en: 'Bleeding risk: DOAC + antiplatelet agent',
    },
    mechanism: {
      ar: 'الجمع بين مضاد تجلط ومضاد صفائح يزيد خطر النزيف، وقد يكون خطير أو مميت، لأن الاثنين بيأثروا على تكوين الجلطة بمسارين مختلفين.',
      en: 'Combining an anticoagulant with an antiplatelet agent increases the risk of bleeding, which may be serious or fatal, because both impair clot formation through different pathways.',
    },
    management: {
      ar: 'الجمع بيبقى بقرار طبيب وبمراجعة الحاجة له بانتظام؛ نبّه على علامات النزيف وامنع المسكنات NSAID بدون استشارة.',
      en: 'Use together only with a prescriber-led decision and periodic review of the indication; warn about bleeding signs and avoid NSAIDs without advice.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن نزيف اللثة أو الكدمات أو البراز الأسود في كل زيارة.',
      en: 'Nursing tip: ask about gum bleeding, bruising or black stools at every visit.',
    },
    source: BATCH_G_SOURCES.eliquisPi,
  },
  {
    id: 'doac-ssri-bleeding',
    a: 'class:doac',
    b: 'class:ssri',
    severity: 'moderate',
    title: {
      ar: 'خطر نزيف أعلى: مضاد تجلط حديث + SSRI',
      en: 'Increased bleeding risk: DOAC + SSRI',
    },
    mechanism: {
      ar: 'مثبطات السيروتونين بتقلل تجمع الصفائح، ونشرة FDA بتذكرها صراحة ضمن الأدوية اللي تزود خطر النزيف مع مضادات التجلط الحديثة.',
      en: 'SSRIs impair platelet aggregation; the FDA label lists SSRIs among the drugs that increase bleeding risk with DOACs.',
    },
    management: {
      ar: 'متابعة علامات النزيف، ومراجعة أي مسكن NSAID أو مضاد صفائح إضافي مع الطبيب.',
      en: 'Monitor for bleeding signs and review any added NSAID or antiplatelet with the prescriber.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: نبّه المريض إن الكدمات والنزيف البسيط بيكتر مع الجمع ده.',
      en: 'Nursing tip: warn that easy bruising and minor bleeding are more likely on this combination.',
    },
    source: BATCH_G_SOURCES.eliquisPi,
  },
  {
    id: 'doac-snri-bleeding',
    a: 'class:doac',
    b: 'class:snri',
    severity: 'moderate',
    title: {
      ar: 'خطر نزيف أعلى: مضاد تجلط حديث + SNRI',
      en: 'Increased bleeding risk: DOAC + SNRI',
    },
    mechanism: {
      ar: 'مثبطات السيروتونين والنورإبينفرين بتقلل تجمع الصفائح، ونشرة FDA بتذكرها ضمن الأدوية اللي تزود خطر النزيف مع مضادات التجلط الحديثة.',
      en: 'SNRIs impair platelet aggregation; the FDA label lists SNRIs among the drugs that increase bleeding risk with DOACs.',
    },
    management: {
      ar: 'متابعة علامات النزيف ومراجعة أي مسكن أو مضاد صفائح إضافي.',
      en: 'Monitor for bleeding signs and review any added analgesic or antiplatelet.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: راجع مع المريض الأدوية اللي بيشتريها بدون وصفة.',
      en: 'Nursing tip: review over-the-counter medicines with the patient.',
    },
    source: BATCH_G_SOURCES.eliquisPi,
  },
  {
    id: 'doac-rifamycin-induction',
    a: 'class:doac',
    b: 'class:rifamycin',
    severity: 'severe',
    title: {
      ar: 'خطر فشل مضاد التجلط: ريفامبيسين + مضاد تجلط حديث',
      en: 'Loss of anticoagulant effect: rifampicin + DOAC',
    },
    mechanism: {
      ar: 'الريفامبيسين منشط قوي لـCYP3A4 وناقل P-gp، فبيقلل تركيز مضاد التجلط الحديث في الدم بشكل كبير، فيقل مفعوله ويزيد خطر الجلطات.',
      en: 'Rifampicin is a combined P-gp and strong CYP3A4 inducer; it substantially lowers DOAC exposure, reducing anticoagulant effect and increasing thrombotic risk.',
    },
    management: {
      ar: 'نشرة FDA بتقول تجنب الجمع. لو لازم: إعادة تقييم مضاد التجلط مع الطبيب ومتابعة دقيقة.',
      en: 'The FDA label says to avoid concomitant use. If unavoidable, the anticoagulant plan must be reassessed by the prescriber with close follow-up.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن أي مضاد حيوي للسل أو أي منشط إنزيمي قبل صرف مضاد التجلط.',
      en: 'Nursing tip: ask about TB antibiotics or enzyme inducers before dispensing the anticoagulant.',
    },
    source: BATCH_G_SOURCES.eliquisPi,
  },
  {
    id: 'doac-cyp3a4-inhibitor',
    a: 'class:doac',
    b: 'class:cyp3a4-strong',
    severity: 'moderate',
    title: {
      ar: 'تركيز أعلى لمضاد التجلط: مثبط قوي لـCYP3A4',
      en: 'Higher anticoagulant exposure: strong CYP3A4 inhibitor',
    },
    mechanism: {
      ar: 'مثبطات CYP3A4 القوية (زي كلاريثروميسين وإريثروميسين) بتزود تركيز أبيكسابان/ريفاروكسابان، فتزيد خطر النزيف. نشرة FDA بتطلب تقليل الجرعة أو تجنب الجمع حسب الجرعة الحالية.',
      en: 'Strong CYP3A4 inhibitors (such as clarithromycin and erythromycin) raise apixaban/rivaroxaban exposure and bleeding risk. The FDA label requires a 50% dose reduction, or avoidance when already on the low dose.',
    },
    management: {
      ar: 'مراجعة الجرعة مع الطبيب قبل الجمع، ومتابعة علامات النزيف.',
      en: 'Review the dose with the prescriber before combining, and monitor for bleeding.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: نبّه إن جرعة مضاد التجلط ممكن تحتاج تعديل أثناء كورس المضاد الحيوي.',
      en: 'Nursing tip: the anticoagulant dose may need adjusting during the antibiotic course.',
    },
    source: BATCH_G_SOURCES.eliquisPi,
  },
  {
    id: 'carbamazepine-doac-induction',
    a: 'carbamazepine',
    b: 'class:doac',
    severity: 'severe',
    title: {
      ar: 'خطر فشل مضاد التجلط: كاربامازيبين + مضاد تجلط حديث',
      en: 'Loss of anticoagulant effect: carbamazepine + DOAC',
    },
    mechanism: {
      ar: 'الكاربامازيبين منشط قوي لـCYP3A4 وناقل P-gp، فنشرة FDA بتطلب تجنب الجمع لأنه بيقلل تركيز مضاد التجلط الحديث.',
      en: 'Carbamazepine is a combined P-gp and strong CYP3A4 inducer; the FDA label says to avoid the combination because it lowers DOAC exposure.',
    },
    management: {
      ar: 'تجنب الجمع؛ لو لازم، الطبيب يعيد تقييم خطة مضاد التجلط.',
      en: 'Avoid the combination; if unavoidable, the prescriber must reassess the anticoagulation plan.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: راجع قائمة الأدوية كلها، منشطات الإنزيم مش دايماً واضحة للمريض.',
      en: 'Nursing tip: review the whole medicine list; enzyme inducers are not obvious to patients.',
    },
    source: BATCH_G_SOURCES.eliquisPi,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_G_RULES);

/* Batch H — amiodarone with simvastatin (dose ceiling). Source: the FDA Zocor
 * label already cited for the strong-CYP3A4 contraindication. */
const BATCH_H_RULES: DrugInteractionRule[] = [
  {
    id: 'amiodarone-simvastatin',
    a: 'amiodarone',
    b: 'simvastatin',
    severity: 'severe',
    title: {
      ar: 'حد أقصى لجرعة سيمفاستاتين مع الأميودارون',
      en: 'Simvastatin dose ceiling with amiodarone',
    },
    mechanism: {
      ar: 'الأميودارون يثبط إنزيم CYP3A4 اللي بيكسر السيمفاستاتين، فيرتفع تركيزه ويقل خطر تلف العضلات (myopathy) وانحلال الربيدات (rhabdomyolysis).',
      en: 'Amiodarone inhibits CYP3A4, which clears simvastatin; exposure rises and the risk of myopathy and rhabdomyolysis increases.',
    },
    management: {
      ar: 'نشرة Zocor بتحدد أقصى جرعة سيمفاستاتين 20 مجم يوميًا مع الأميودارون، أو استخدام ستاتين تاني زي برافاستاتين/روزوفاستاتين بقرار الطبيب.',
      en: 'The Zocor label caps simvastatin at 20 mg daily with amiodarone; a prescriber may switch to another statin such as pravastatin or rosuvastatin.',
    },
    nursingTip: {
      ar: 'إرشاد تمريضي: اسأل عن ألم عضلي غير مبرر أو بول غامق وبلّغ الطبيب فورًا.',
      en: 'Nursing tip: ask about unexplained muscle pain or dark urine and report it promptly.',
    },
    source: MATRIX_SOURCES.simvastatinCyp3a4,
  },
];

DRUG_INTERACTION_RULES.push(...BATCH_H_RULES);

/* ------------------------------------------------------------------------- *
 * Batch I — serotonin, CNS depression, QT and anticholinergic load.
 * Sources: FDA prescribing information for tramadol (boxed warning 5.3, MAOI
 * contraindication 4, serotonin syndrome 5.10), duloxetine (MAOI
 * contraindication, serotonin syndrome), quetiapine (5.12 QT, 5.20
 * anticholinergic, 7.1 strong CYP3A4 inhibitors) and the MedlinePlus
 * sumatriptan page (MAO-A inhibitors must not be combined).
 * ------------------------------------------------------------------------- */
const BATCH_I_SOURCES = {
  tramadol: MEDLINE(
    'FDA prescribing information — tramadol: 4 MAOI contraindication, 5.3 CNS depressants, 5.10 serotonin syndrome',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2026/214044s004lbl.pdf',
  ),
  duloxetine: MEDLINE(
    'FDA prescribing information — CYMBALTA (duloxetine): MAOI contraindication, serotonin syndrome',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2019/021427s051lbl.pdf',
  ),
  quetiapine: MEDLINE(
    'FDA prescribing information — SEROQUEL (quetiapine): 5.12 QT, 5.20 anticholinergic effects, 7.1 CYP3A4',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2025/022047s048lbl.pdf',
  ),
  sumatriptan: MEDLINE(
    'MedlinePlus — Sumatriptan: MAO-A inhibitors must not be taken with sumatriptan',
    'https://medlineplus.gov/druginfo/meds/a601116.html',
  ),
};

const batchIRule = (
  id: string,
  a: string,
  b: string,
  severity: MatrixSeverity,
  title: Bi,
  mechanism: Bi,
  management: Bi,
  source: Source,
): DrugInteractionRule => ({
  id,
  a,
  b,
  severity,
  title,
  mechanism,
  management,
  nursingTip: {
    ar: 'إرشاد تمريضي: راجع قائمة الأدوية كلها مع المريض قبل الإضافة، وبلّغ الطبيب عند أي أعراض جديدة.',
    en: 'Nursing tip: review the whole medicine list before adding anything and report any new symptoms.',
  },
  source,
});

const BATCH_I_RULES: DrugInteractionRule[] = [
  batchIRule(
    'maoi-triptan',
    'class:maoi',
    'class:triptan',
    'contraindicated',
    { ar: 'ممنوع: مثبط MAO + تريبتان', en: 'Contraindicated: MAOI + triptan' },
    {
      ar: 'مثبطات MAO-A بتمنع تكسير السيروتونين، والتريبتان بيزوده، فالجمع بينهم خطر متلازمة سيروتونين وارتفاع ضغط حاد. صفحة السوماتريبتان بتقول إن مثبطات MAO-A «ما ينفعش تتاخد» مع السوماتريبتان.',
      en: 'MAO-A inhibitors block serotonin breakdown while triptans add serotonergic activity, risking serotonin syndrome and hypertensive crisis. The sumatriptan reference states MAO-A inhibitors must not be taken with sumatriptan.',
    },
    {
      ar: 'ممنوع الجمع. لو المريض على MAOI: التريبتان ممنوع، والبديل بقرار طبيب.',
      en: 'Do not combine. For a patient on an MAOI the triptan is contraindicated; a prescriber must choose an alternative.',
    },
    BATCH_I_SOURCES.sumatriptan,
  ),
  batchIRule(
    'maoi-snri',
    'class:maoi',
    'class:snri',
    'contraindicated',
    { ar: 'ممنوع: مثبط MAO + SNRI', en: 'Contraindicated: MAOI + SNRI' },
    {
      ar: 'نشرة دولوكسيتين بتمنع الاستخدام مع مثبطات MAO أو خلال 14 يوم من إيقافها، بسبب خطر متلازمة سيروتونين.',
      en: 'The duloxetine label contraindicates use with an MAOI, or within 14 days of stopping one, because of serotonin syndrome risk.',
    },
    {
      ar: 'ممنوع الجمع، مع فاصل 14 يوم على الأقل بين إيقاف MAOI وبدء SNRI (و5 أيام في الاتجاه العكسي حسب النشرة).',
      en: 'Do not combine; allow at least 14 days after stopping an MAOI before starting an SNRI (5 days in the reverse direction per the label).',
    },
    BATCH_I_SOURCES.duloxetine,
  ),
  batchIRule(
    'maoi-opioid',
    'class:maoi',
    'class:opioid',
    'contraindicated',
    { ar: 'ممنوع: مثبط MAO + أفيونات (ترامادول)', en: 'Contraindicated: MAOI + opioid (tramadol)' },
    {
      ar: 'نشرة الترامادول بتحط الاستخدام المتزامن مع مثبطات MAO، أو خلال 14 يوم من إيقافها، ضمن الممنوعات المطلقة.',
      en: 'The tramadol label lists concurrent MAOI use, or use within the last 14 days, among its absolute contraindications.',
    },
    {
      ar: 'ممنوع الجمع نهائيًا. لو المريض على MAOI: اختيار مسكن تاني بقرار طبيب.',
      en: 'Do not combine at all; a prescriber must choose a different analgesic for a patient on an MAOI.',
    },
    BATCH_I_SOURCES.tramadol,
  ),
  batchIRule(
    'opioid-benzodiazepine',
    'class:opioid',
    'class:benzodiazepine',
    'severe',
    { ar: 'خطر تثبيط تنفسي مميت: أفيونات + بنزوديازيبين', en: 'Fatal respiratory depression risk: opioid + benzodiazepine' },
    {
      ar: 'نشرة الترامادول (تحذير الصندوق الأسود) بتقول إن جمع الأفيونات مع البنزوديازيبينات أو أي مثبط للجهاز العصبي المركزي ممكن يسبب تخدير عميق وتثبيط تنفسي وغيبوبة ووفاة.',
      en: 'The tramadol boxed warning states that combining opioids with benzodiazepines or other CNS depressants may result in profound sedation, respiratory depression, coma and death.',
    },
    {
      ar: 'الجمع بيبقى في أضيق الحدود بقرار طبيب وبأقل جرعة وأقصر مدة، مع وصف النالوكسون وتنبيه المريض والأهل على علامات التثبيط التنفسي.',
      en: 'Reserve the combination for a prescriber decision at the lowest dose for the shortest time, with naloxone offered and the patient and family warned about respiratory-depression signs.',
    },
    BATCH_I_SOURCES.tramadol,
  ),
  batchIRule(
    'opioid-gabapentinoid',
    'class:opioid',
    'class:gabapentinoid',
    'severe',
    { ar: 'خطر تثبيط تنفسي: أفيونات + بريجابالين/جابابنتين', en: 'Respiratory depression risk: opioid + gabapentinoid' },
    {
      ar: 'البريجابالين والجابابنتين مثبطات للجهاز العصبي المركزي، ونشرة الأفيونات بتحذر إن جمعها مع مثبطات الجهاز العصبي المركزي بيزود خطر التخدير العميق والتثبيط التنفسي.',
      en: 'Gabapentinoids are CNS depressants; opioid labeling warns that combining opioids with CNS depressants increases profound sedation and respiratory depression.',
    },
    {
      ar: 'مراجعة الطبيب للجرعات ومدة العلاج، وتنبيه المريض على النعاس الشديد وبطء النفس.',
      en: 'Prescriber review of doses and duration, with the patient warned about heavy drowsiness and slow breathing.',
    },
    BATCH_I_SOURCES.tramadol,
  ),
  batchIRule(
    'ssri-snri',
    'class:ssri',
    'class:snri',
    'severe',
    { ar: 'خطر متلازمة سيروتونين: SSRI + SNRI', en: 'Serotonin syndrome risk: SSRI + SNRI' },
    {
      ar: 'الاتنين بيزودوا السيروتونين، ونشرة دولوكسيتين بتحذر من متلازمة سيروتونين عند الجمع مع أدوية سيروتونينية تانية زي الـSSRI.',
      en: 'Both raise serotonin; the duloxetine label warns of serotonin syndrome when combined with other serotonergic drugs such as SSRIs.',
    },
    {
      ar: 'الأفضل عدم الجمع. لو الطبيب قرره: أقل جرعة ومتابعة أعراض المتلازمة (رجفة، عرق، حمى، اضطراب وعي).',
      en: 'Best avoided. If a prescriber decides otherwise: lowest dose with monitoring for serotonin-syndrome signs (tremor, sweating, fever, altered consciousness).',
    },
    BATCH_I_SOURCES.duloxetine,
  ),
  batchIRule(
    'opioid-snri',
    'class:opioid',
    'class:snri',
    'moderate',
    { ar: 'خطر متلازمة سيروتونين: أفيونات + SNRI', en: 'Serotonin syndrome risk: opioid + SNRI' },
    {
      ar: 'الترامادول بيمنع استرداد السيروتونين، ونشرته بتحذر من متلازمة سيروتونين مع الأدوية السيروتونينية زي الـSNRI.',
      en: 'Tramadol inhibits serotonin reuptake; its label warns of serotonin syndrome with serotonergic drugs such as SNRIs.',
    },
    {
      ar: 'متابعة أعراض المتلازمة، وتجنب إضافة أدوية سيروتونينية تانية.',
      en: 'Monitor for serotonin-syndrome signs and avoid adding other serotonergic drugs.',
    },
    BATCH_I_SOURCES.tramadol,
  ),
  batchIRule(
    'opioid-triptan',
    'class:opioid',
    'class:triptan',
    'moderate',
    { ar: 'خطر متلازمة سيروتونين: أفيونات + تريبتان', en: 'Serotonin syndrome risk: opioid + triptan' },
    {
      ar: 'الترامادول والتريبتان بيزودوا السيروتونين، ونشرة الترامادول بتحذر من الجمع مع الأدوية السيروتونينية.',
      en: 'Both tramadol and triptans increase serotonergic activity; the tramadol label warns about combining with serotonergic drugs.',
    },
    {
      ar: 'استخدام أقل جرعة ومتابعة الأعراض، ومراجعة الطبيب لو ظهرت رجفة أو عرق أو حمى.',
      en: 'Use the lowest dose, monitor symptoms, and check with the prescriber if tremor, sweating or fever appears.',
    },
    BATCH_I_SOURCES.tramadol,
  ),
  batchIRule(
    'antipsychotic-fluoroquinolone-qt',
    'class:antipsychotic',
    'class:fluoroquinolone',
    'moderate',
    { ar: 'خطر تطويل QT: مضادات ذهان + فلوروكينولون', en: 'QT prolongation risk: antipsychotic + fluoroquinolone' },
    {
      ar: 'الاتنين بيمدوا فترة QT في القلب، والجمع بيزود خطر اضطراب نظم خطير (Torsades). نشرة كيتيابين بتخصص قسم لتطويل QT.',
      en: 'Both prolong the QT interval; together they raise the risk of a dangerous ventricular arrhythmia. The quetiapine label devotes a section to QT prolongation.',
    },
    {
      ar: 'مراجعة الطبيب لعوامل خطر QT (اضطراب إلكتروليتات، أمراض قلب، أدوية QT تانية)، وتصحيح البوتاسيوم والماغنسيوم.',
      en: 'Prescriber review of QT risk factors (electrolyte disturbance, cardiac disease, other QT drugs) and correction of potassium and magnesium.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
  batchIRule(
    'fluoroquinolone-antihistamine-qt',
    'class:fluoroquinolone',
    'class:sedating-antihistamine',
    'moderate',
    { ar: 'خطر تطويل QT: فلوروكينولون + مضاد هيستامين', en: 'QT prolongation risk: fluoroquinolone + antihistamine' },
    {
      ar: 'الاتنين بيمدوا QT، والجمع بيزود خطر اضطراب النظم.',
      en: 'Both prolong QT, and combining them increases arrhythmia risk.',
    },
    {
      ar: 'تفضيل مضاد هيستامين غير ممدد لـQT (زي لوراتادين) بقرار الصيدلي/الطبيب، ومتابعة عوامل خطر QT.',
      en: 'Prefer a non-QT-prolonging antihistamine such as loratadine, and review QT risk factors.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
  batchIRule(
    'fluoroquinolone-ssri-qt',
    'class:fluoroquinolone',
    'class:ssri',
    'moderate',
    { ar: 'خطر تطويل QT: فلوروكينولون + SSRI', en: 'QT prolongation risk: fluoroquinolone + SSRI' },
    {
      ar: 'بعض الفلوروكينولونات وبعض الـSSRI بيمدوا QT، والجمع بيزود الخطر.',
      en: 'Some fluoroquinolones and some SSRIs prolong QT; combining them adds risk.',
    },
    {
      ar: 'مراجعة الطبيب للأدوية البديلة وعوامل خطر QT.',
      en: 'Prescriber review of alternatives and QT risk factors.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
  batchIRule(
    'antihistamine-ssri-qt',
    'class:sedating-antihistamine',
    'class:ssri',
    'moderate',
    { ar: 'خطر تطويل QT: مضاد هيستامين + SSRI', en: 'QT prolongation risk: antihistamine + SSRI' },
    {
      ar: 'الاتنين بيمدوا QT في بعض المرضى، والجمع بيزود الخطر.',
      en: 'Both can prolong QT in some patients; combining them adds risk.',
    },
    {
      ar: 'اختيار مضاد هيستامين غير ممدد لـQT، ومتابعة عوامل الخطر.',
      en: 'Choose a non-QT-prolonging antihistamine and review risk factors.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
  batchIRule(
    'antipsychotic-antihistamine',
    'class:antipsychotic',
    'class:sedating-antihistamine',
    'moderate',
    { ar: 'تخدير وتطويل QT: مضادات ذهان + مضاد هيستامين', en: 'Sedation and QT risk: antipsychotic + antihistamine' },
    {
      ar: 'الاتنين مهدئين وبيمدوا QT، والجمع بيزود النعاس والخطر القلبي.',
      en: 'Both are sedating and can prolong QT; together they add drowsiness and cardiac risk.',
    },
    {
      ar: 'مراجعة الطبيب، وتنبيه المريض على النعاس وعدم السواقة.',
      en: 'Prescriber review, and warn the patient about drowsiness and driving.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
  batchIRule(
    'antipsychotic-ssri',
    'class:antipsychotic',
    'class:ssri',
    'moderate',
    { ar: 'خطر QT وتركيز أعلى لمضاد الذهان: SSRI', en: 'QT risk and higher antipsychotic exposure: SSRI' },
    {
      ar: 'بعض الـSSRI بيثبطوا CYP2D6 اللي بيكسر مضادات الذهان، فيرتفع تركيزها، والاتنين بيمدوا QT.',
      en: 'Some SSRIs inhibit CYP2D6, which clears many antipsychotics, raising their exposure; both can also prolong QT.',
    },
    {
      ar: 'مراجعة الجرعة مع الطبيب ومتابعة الأعراض خارج الهرمية وQT.',
      en: 'Prescriber review of the dose, with monitoring for extrapyramidal symptoms and QT.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
  batchIRule(
    'anticholinergic-antipsychotic',
    'class:anticholinergic',
    'class:antipsychotic',
    'moderate',
    { ar: 'حمل مضاد كولين إضافي: مضادات كولين + مضادات ذهان', en: 'Added anticholinergic load: anticholinergic + antipsychotic' },
    {
      ar: 'نشرة كيتيابين بتطلب الحذر عند الاستخدام مع أدوية مضادة للكولين تانية، لأن التأثير بيتجمع (جفاف فم، احتباس بول، إمساك شديد، تشوش).',
      en: 'The quetiapine label requires caution with other anticholinergic drugs because the effects add up (dry mouth, urinary retention, severe constipation, confusion).',
    },
    {
      ar: 'مراجعة الطبيب للحاجة للدواء المضاد للكولين، ومتابعة احتباس البول والتشوش خصوصًا في كبار السن.',
      en: 'Prescriber review of the need for the anticholinergic, with monitoring for urinary retention and confusion, especially in older adults.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
  batchIRule(
    'cyp3a4-strong-antipsychotic',
    'class:cyp3a4-strong',
    'class:antipsychotic',
    'moderate',
    { ar: 'تركيز أعلى لمضاد الذهان: مثبط CYP3A4 قوي', en: 'Higher antipsychotic exposure: strong CYP3A4 inhibitor' },
    {
      ar: 'نشرة كيتيابين بتطلب تقليل الجرعة لسُدس الجرعة عند الجمع مع مثبط CYP3A4 قوي، لأن تركيزه بيرتفع.',
      en: 'The quetiapine label requires reducing the dose to one-sixth with a strong CYP3A4 inhibitor because exposure rises.',
    },
    {
      ar: 'تعديل الجرعة بقرار الطبيب قبل الجمع، ومتابعة الأعراض.',
      en: 'Prescriber-led dose reduction before combining, with symptom monitoring.',
    },
    BATCH_I_SOURCES.quetiapine,
  ),
];

DRUG_INTERACTION_RULES.push(...BATCH_I_RULES);

/* ------------------------------------------------------------------------- *
 * Batch J — glucose, bleeding and MAOI blood-pressure interactions.
 * Sources: FDA prescribing information for ciprofloxacin (antidiabetic agents,
 * QT, warfarin), the NARDIL (phenelzine) label (exaggerated hypotension with
 * antihypertensives), the ELIQUIS label (bleeding with other anticoagulants,
 * SSRIs/SNRIs) and the warfarin MedlinePlus page (NSAIDs).
 * ------------------------------------------------------------------------- */
const BATCH_J_SOURCES = {
  ciprofloxacin: MEDLINE(
    'FDA prescribing information — ciprofloxacin: antidiabetic agents (hypoglycemia), QT prolongation, warfarin',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2024/019537s095%2c020780s050lbl.pdf',
  ),
  nardil: MEDLINE(
    'NARDIL (phenelzine) prescribing information — exaggerated hypotension with antihypertensive drugs',
    'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=513a41d0-37d4-4355-8a6d-a2c643bce6fa',
  ),
};

const BATCH_J_RULES: DrugInteractionRule[] = [
  batchIRule(
    'fluoroquinolone-sulfonylurea',
    'class:fluoroquinolone',
    'class:sulfonylurea',
    'moderate',
    { ar: 'خطر هبوط سكر: فلوروكينولون + سلفونيل يوريا', en: 'Hypoglycemia risk: fluoroquinolone + sulfonylurea' },
    {
      ar: 'نشرة سيبروفلوكساسين بتحذر إن أدوية السكر مع الفلوروكينولون ممكن تسبب هبوط سكر، واتسجلت حالات وفيات. الفلوروكينولون بيثبط قنوات البوتاسيوم في خلايا البنكرياس وبيزود إفراز الأنسولين.',
      en: 'The ciprofloxacin label warns that antidiabetic agents with a fluoroquinolone can cause hypoglycemia, including fatal cases. Fluoroquinolones block pancreatic potassium channels and increase insulin release.',
    },
    {
      ar: 'قياس السكر بانتظام أثناء الكورس، وتعديل جرعة دواء السكر بقرار الطبيب، وتنبيه المريض على أعراض الهبوط.',
      en: 'Monitor blood glucose during the course, let the prescriber adjust the antidiabetic dose, and warn the patient about hypoglycemia symptoms.',
    },
    BATCH_J_SOURCES.ciprofloxacin,
  ),
  batchIRule(
    'fluoroquinolone-insulin',
    'class:fluoroquinolone',
    'class:insulin',
    'moderate',
    { ar: 'خطر هبوط سكر: فلوروكينولون + أنسولين', en: 'Hypoglycemia risk: fluoroquinolone + insulin' },
    {
      ar: 'نشرة سيبروفلوكساسين بتحذر من هبوط سكر (وحالات وفيات) عند استخدام أدوية السكر مع الفلوروكينولون.',
      en: 'The ciprofloxacin label warns of hypoglycemia, including fatal cases, when antidiabetic agents are used with a fluoroquinolone.',
    },
    {
      ar: 'قياس السكر بانتظام أثناء الكورس وتعديل جرعة الأنسولين بقرار الطبيب.',
      en: 'Monitor blood glucose during the course and let the prescriber adjust the insulin dose.',
    },
    BATCH_J_SOURCES.ciprofloxacin,
  ),
  batchIRule(
    'fluoroquinolone-sglt2',
    'class:fluoroquinolone',
    'class:sglt2',
    'moderate',
    { ar: 'خطر هبوط سكر: فلوروكينولون + مثبط SGLT2', en: 'Hypoglycemia risk: fluoroquinolone + SGLT2 inhibitor' },
    {
      ar: 'نشرة سيبروفلوكساسين بتحذر من هبوط سكر مع أدوية السكر، ومثبطات SGLT2 من ضمنها.',
      en: 'The ciprofloxacin label warns of hypoglycemia with antidiabetic agents, which includes SGLT2 inhibitors.',
    },
    {
      ar: 'متابعة السكر أثناء الكورس وتعديل الجرعة بقرار الطبيب.',
      en: 'Monitor glucose during the course and adjust the dose with the prescriber.',
    },
    BATCH_J_SOURCES.ciprofloxacin,
  ),
  batchIRule(
    'fluoroquinolone-dpp4',
    'class:fluoroquinolone',
    'class:dpp4',
    'moderate',
    { ar: 'خطر هبوط سكر: فلوروكينولون + مثبط DPP4', en: 'Hypoglycemia risk: fluoroquinolone + DPP4 inhibitor' },
    {
      ar: 'نشرة سيبروفلوكساسين بتحذر من هبوط سكر مع أدوية السكر، ومثبطات DPP4 من ضمنها.',
      en: 'The ciprofloxacin label warns of hypoglycemia with antidiabetic agents, which includes DPP4 inhibitors.',
    },
    {
      ar: 'متابعة السكر أثناء الكورس وتعديل الجرعة بقرار الطبيب.',
      en: 'Monitor glucose during the course and adjust the dose with the prescriber.',
    },
    BATCH_J_SOURCES.ciprofloxacin,
  ),
  batchIRule(
    'maoi-antihypertensive',
    'class:maoi',
    'class:beta-blocker',
    'moderate',
    { ar: 'هبوط ضغط مبالغ فيه: مثبط MAO + حاصرات بيتا', en: 'Exaggerated hypotension: MAOI + beta-blocker' },
    {
      ar: 'نشرة NARDIL بتقول إن الدواء لازم يُستخدم بحذر مع أدوية الضغط بما فيها مدرات الثيازيد وحاصرات بيتا، لأن الهبوط ممكن يكون مبالغ فيه.',
      en: 'The NARDIL label says it must be used with caution with antihypertensive drugs, including thiazide diuretics and beta-blockers, because hypotension may be exaggerated.',
    },
    {
      ar: 'قياس الضغط بانتظام وتعديل جرعة أدوية الضغط بقرار الطبيب، وتنبيه المريض على الدوخة عند الوقوف.',
      en: 'Monitor blood pressure, let the prescriber adjust antihypertensive doses, and warn about postural dizziness.',
    },
    BATCH_J_SOURCES.nardil,
  ),
  batchIRule(
    'maoi-thiazide',
    'class:maoi',
    'class:thiazide',
    'moderate',
    { ar: 'هبوط ضغط مبالغ فيه: مثبط MAO + ثيازيد', en: 'Exaggerated hypotension: MAOI + thiazide' },
    {
      ar: 'نشرة NARDIL بتنص صراحة على مدرات الثيازيد ضمن أدوية الضغط اللي تعمل هبوط مبالغ فيه مع المثبط.',
      en: 'The NARDIL label names thiazide diuretics explicitly among the antihypertensives that can cause exaggerated hypotension.',
    },
    {
      ar: 'متابعة الضغط وتعديل الجرعات بقرار الطبيب.',
      en: 'Monitor blood pressure and adjust doses with the prescriber.',
    },
    BATCH_J_SOURCES.nardil,
  ),
  batchIRule(
    'anticoagulant-nsaid',
    'class:anticoagulant',
    'class:nsaid',
    'severe',
    { ar: 'خطر نزيف: مضاد تجلط + مسكن NSAID', en: 'Bleeding risk: anticoagulant + NSAID' },
    {
      ar: 'الـNSAID بيأذي mucosa المعدة ويثبط الصفائح، ومضاد التجلط بيقلل التجلط، فالجمع بيزود خطر نزيف الجهاز الهضمي بشكل كبير.',
      en: 'NSAIDs injure the gastric mucosa and impair platelets, while the anticoagulant reduces clotting; together they greatly increase gastrointestinal bleeding risk.',
    },
    {
      ar: 'تجنب الـNSAID مع مضاد التجلط، واستخدام باراسيتامول كمسكن أول لو مناسب، أو أقل جرعة NSAID لأقصر مدة مع حماية معدة بقرار الطبيب.',
      en: 'Avoid the NSAID with an anticoagulant; paracetamol is the first analgesic if suitable, or the lowest NSAID dose for the shortest time with gastric protection per the prescriber.',
    },
    MATRIX_SOURCES.warfarinNsaid,
  ),
  batchIRule(
    'anticoagulant-ssri',
    'class:anticoagulant',
    'class:ssri',
    'moderate',
    { ar: 'خطر نزيف أعلى: مضاد تجلط + SSRI', en: 'Increased bleeding risk: anticoagulant + SSRI' },
    {
      ar: 'الـSSRI بيقلل تجمع الصفائح، ونشرة ELIQUIS بتذكر SSRIs وSNRIs صراحة ضمن الأدوية اللي تزود النزيف مع مضادات التجلط.',
      en: 'SSRIs impair platelet aggregation, and the ELIQUIS label names SSRIs and SNRIs among the drugs that increase bleeding with anticoagulants.',
    },
    {
      ar: 'متابعة علامات النزيف، وتجنب إضافة NSAID أو مضاد صفائح بدون مراجعة.',
      en: 'Monitor bleeding signs and avoid adding an NSAID or antiplatelet without review.',
    },
    BATCH_G_SOURCES.eliquisPi,
  ),
  batchIRule(
    'anticoagulant-snri',
    'class:anticoagulant',
    'class:snri',
    'moderate',
    { ar: 'خطر نزيف أعلى: مضاد تجلط + SNRI', en: 'Increased bleeding risk: anticoagulant + SNRI' },
    {
      ar: 'الـSNRI بيقلل تجمع الصفائح، ونشرة ELIQUIS بتذكر SNRIs ضمن الأدوية اللي تزود النزيف مع مضادات التجلط.',
      en: 'SNRIs impair platelet aggregation, and the ELIQUIS label names SNRIs among the drugs that increase bleeding with anticoagulants.',
    },
    {
      ar: 'متابعة علامات النزيف وتجنب إضافة مسكنات NSAID بدون مراجعة.',
      en: 'Monitor bleeding signs and avoid adding NSAIDs without review.',
    },
    BATCH_G_SOURCES.eliquisPi,
  ),
  batchIRule(
    'two-anticoagulants',
    'class:anticoagulant',
    'class:doac',
    'severe',
    { ar: 'خطر نزيف: أكتر من مضاد تجلط مع بعض', en: 'Bleeding risk: more than one anticoagulant' },
    {
      ar: 'استخدام أكتر من مضاد تجلط في نفس الوقت (زي وارفارين + DOAC، أو DOAC + هيتارين) بيزود النزيف بشكل كبير، ونشرة ELIQUIS بتذكر مضادات التجلط التانية ضمن أدوية النزيف.',
      en: 'Using more than one anticoagulant at a time (warfarin plus a DOAC, or a DOAC plus heparin) greatly increases bleeding; the ELIQUIS label lists other anticoagulants among bleeding-risk drugs.',
    },
    {
      ar: 'ممنوع الجمع إلا في فترة تحويل مقصودة بقرار طبيب ومتابعة مخبرية. أي جمع عشوائي لازم يتوقف فورًا.',
      en: 'Do not combine except during an intentional prescriber-led switch with laboratory monitoring. Any unintended overlap must be stopped.',
    },
    BATCH_G_SOURCES.eliquisPi,
  ),
  batchIRule(
    'doac-vka',
    'class:doac',
    'class:vitamin-k-antagonist',
    'severe',
    { ar: 'خطر نزيف: DOAC + مضاد فيتامين K', en: 'Bleeding risk: DOAC + vitamin K antagonist' },
    {
      ar: 'الجمع بين DOAC ووارفارين أو أسينوكومارول معناه مضاد تجلط مزدوج، وده بيزود النزيف بشكل كبير.',
      en: 'A DOAC with warfarin or acenocoumarol means double anticoagulation, which greatly increases bleeding.',
    },
    {
      ar: 'الجمع مسموح بس أثناء تبديل مقصود بقرار طبيب مع متابعة INR. غير كده لازم يتوقف.',
      en: 'Only during an intentional switch led by a prescriber with INR monitoring; otherwise it must stop.',
    },
    BATCH_G_SOURCES.eliquisPi,
  ),
];

DRUG_INTERACTION_RULES.push(...BATCH_J_RULES);

/* Batch K — table-driven class rules. Each entry carries its own source key. */
const BATCH_K_SOURCES = {
  gabapentin: MEDLINE(
    'FDA prescribing information — NEURONTIN (gabapentin): 5.8 respiratory depression with CNS depressants',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2026/1129s060%3B20235s080%3B20882s061lbl.pdf',
  ),
  tegretol: MEDLINE(
    'FDA prescribing information — TEGRETOL (carbamazepine): enzyme induction and interaction tables',
    'https://www.novartis.com/us-en/sites/novartis_us/files/tegretol.pdf',
  ),
  gentamicin: MEDLINE(
    'FDA prescribing information — gentamicin: nephrotoxicity and ototoxicity',
    'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=f8c608b3-50b8-4d5d-9e8a-e92c0d2e3cdc',
  ),
  sertraline: MEDLINE(
    'FDA prescribing information — sertraline: 5.3 bleeding, 5.8 hyponatremia, 7.1 CYP2D6',
    'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=96dedceb-81ad-447c-800e-800cf473d4e4',
  ),
  metoprolol: MEDLINE(
    'FDA prescribing information — metoprolol: 7.2 CYP2D6 inhibitors increase metoprolol concentration',
    'https://www.accessdata.fda.gov/drugsatfda_docs/label/2023/210428s006lbl.pdf',
  ),
};

const CNS_TEXT = {
  mechanism: {
    ar: 'الاتنين مثبطين للجهاز العصبي المركزي، والتأثير بيتجمع: نعاس وتخدير وخطر تثبيط تنفسي، خصوصًا في كبار السن ومع أمراض الصدر.',
    en: 'Both depress the central nervous system and the effects add up: sedation, drowsiness and respiratory-depression risk, especially in older adults and in lung disease.',
  },
  management: {
    ar: 'أقل جرعة وأقصر مدة، وتنبيه المريض على النعاس وعدم السواقة، ومتابعة التنفس خصوصًا لو فيه أفيونات أو مشاكل صدر.',
    en: 'Lowest dose for the shortest time, warn about drowsiness and driving, and monitor breathing, especially with opioids or lung disease.',
  },
};

const cnsRule = (a: string, b: string, severity: MatrixSeverity, ar: string, en: string): DrugInteractionRule =>
  batchIRule(`cns-${a.replace('class:', '')}-${b.replace('class:', '')}`, a, b, severity,
    { ar, en }, CNS_TEXT.mechanism, CNS_TEXT.management, BATCH_K_SOURCES.gabapentin);

const BATCH_K_CNS_RULES: DrugInteractionRule[] = [
  cnsRule('class:gabapentinoid', 'class:benzodiazepine', 'severe',
    'خطر تثبيط تنفسي: جابابنتينويد + بنزوديازيبين',
    'Respiratory depression risk: gabapentinoid + benzodiazepine'),
  cnsRule('class:gabapentinoid', 'class:sedating-antihistamine', 'moderate',
    'تخدير مضاعف: جابابنتينويد + مضاد هيستامين مهدئ',
    'Added sedation: gabapentinoid + sedating antihistamine'),
  cnsRule('class:gabapentinoid', 'class:antipsychotic', 'moderate',
    'تخدير مضاعف: جابابنتينويد + مضاد ذهان',
    'Added sedation: gabapentinoid + antipsychotic'),
  cnsRule('class:antiepileptic', 'class:benzodiazepine', 'moderate',
    'تخدير مضاعف: مضاد صرع + بنزوديازيبين',
    'Added sedation: antiepileptic + benzodiazepine'),
  cnsRule('class:antiepileptic', 'class:sedating-antihistamine', 'moderate',
    'تخدير مضاعف: مضاد صرع + مضاد هيستامين مهدئ',
    'Added sedation: antiepileptic + sedating antihistamine'),
  cnsRule('class:antiepileptic', 'class:antipsychotic', 'moderate',
    'تخدير مضاعف: مضاد صرع + مضاد ذهان',
    'Added sedation: antiepileptic + antipsychotic'),
  cnsRule('class:antipsychotic', 'class:benzodiazepine', 'moderate',
    'تخدير مضاعف: مضاد ذهان + بنزوديازيبين',
    'Added sedation: antipsychotic + benzodiazepine'),
  cnsRule('class:antipsychotic', 'class:opioid', 'moderate',
    'تخدير وتثبيط تنفسي: مضاد ذهان + أفيونات',
    'Sedation and respiratory risk: antipsychotic + opioid'),
  cnsRule('class:opioid', 'class:sedating-antihistamine', 'moderate',
    'تخدير وتثبيط تنفسي: أفيونات + مضاد هيستامين مهدئ',
    'Sedation and respiratory risk: opioid + sedating antihistamine'),
  cnsRule('class:anticholinergic', 'class:opioid', 'moderate',
    'إمساك واحتباس بول وتخدير: مضاد كولين + أفيونات',
    'Constipation, urinary retention and sedation: anticholinergic + opioid'),
  cnsRule('class:anticholinergic', 'class:antiepileptic', 'moderate',
    'تخدير وحمل مضاد كولين: مضاد كولين + مضاد صرع',
    'Sedation and anticholinergic load: anticholinergic + antiepileptic'),
  cnsRule('class:anticholinergic', 'class:benzodiazepine', 'moderate',
    'تخدير وحمل مضاد كولين: مضاد كولين + بنزوديازيبين',
    'Sedation and anticholinergic load: anticholinergic + benzodiazepine'),
  cnsRule('class:anticholinergic', 'class:gabapentinoid', 'moderate',
    'تخدير وحمل مضاد كولين: مضاد كولين + جابابنتينويد',
    'Sedation and anticholinergic load: anticholinergic + gabapentinoid'),
  cnsRule('class:anticholinergic', 'class:snri', 'moderate',
    'حمل مضاد كولين وتخدير: مضاد كولين + SNRI',
    'Anticholinergic load and sedation: anticholinergic + SNRI'),
  cnsRule('class:benzodiazepine', 'class:sedating-antihistamine', 'moderate',
    'تخدير مضاعف: بنزوديازيبين + مضاد هيستامين مهدئ',
    'Added sedation: benzodiazepine + sedating antihistamine'),
  cnsRule('class:benzodiazepine', 'class:snri', 'moderate',
    'تخدير مضاعف: بنزوديازيبين + SNRI',
    'Added sedation: benzodiazepine + SNRI'),
  cnsRule('class:gabapentinoid', 'class:snri', 'moderate',
    'تخدير مضاعف: جابابنتينويد + SNRI',
    'Added sedation: gabapentinoid + SNRI'),
  cnsRule('class:sedating-antihistamine', 'class:snri', 'moderate',
    'تخدير مضاعف: مضاد هيستامين مهدئ + SNRI',
    'Added sedation: sedating antihistamine + SNRI'),
];

DRUG_INTERACTION_RULES.push(...BATCH_K_CNS_RULES);

const MAOI_BP_TEXT = {
  mechanism: {
    ar: 'نشرة NARDIL بتحذر إن مثبط MAO مع أدوية الضغط ممكن يعمل هبوط ضغط مبالغ فيه، لأن المثبط بيمنع تكسير النورأدرينالين ويتعارض مع آلية تنظيم الضغط.',
    en: 'The NARDIL label warns that an MAOI with antihypertensive drugs can cause exaggerated hypotension, because the MAOI blocks noradrenaline breakdown and interferes with blood-pressure regulation.',
  },
  management: {
    ar: 'قياس الضغط بانتظام، تعديل جرعة دواء الضغط بقرار الطبيب، وتنبيه المريض على الدوخة عند الوقوف.',
    en: 'Monitor blood pressure, let the prescriber adjust the antihypertensive dose, and warn about postural dizziness.',
  },
};

const maoiBpRule = (other: string, ar: string, en: string): DrugInteractionRule =>
  batchIRule(`maoi-bp-${other.replace('class:', '')}`, 'class:maoi', other, 'moderate', { ar, en },
    MAOI_BP_TEXT.mechanism, MAOI_BP_TEXT.management, BATCH_J_SOURCES.nardil);

const SODIUM_TEXT = {
  mechanism: {
    ar: 'الـSSRI بيسبب نقص صوديوم (SIADH)، والمدرات بتقلل الصوديوم كمان، فنشرة سيرترالين بتحذر إن المرضى اللي بياخدوا مدرات وكبار السن أكتر عرضة لنقص الصوديوم.',
    en: 'SSRIs cause hyponatremia through SIADH and diuretics lower sodium too; the sertraline label warns that patients on diuretics and older adults are at higher risk.',
  },
  management: {
    ar: 'قياس الصوديوم قبل وبعد البدء، ومتابعة أعراض النقص (صداع، تشوش، تشنجات).',
    en: 'Check sodium before and after starting, and watch for hyponatremia symptoms (headache, confusion, seizures).',
  },
};

const BATCH_K_MISC_RULES: DrugInteractionRule[] = [
  maoiBpRule('class:acei', 'هبوط ضغط مبالغ فيه: مثبط MAO + مثبط ACE', 'Exaggerated hypotension: MAOI + ACE inhibitor'),
  maoiBpRule('class:arb', 'هبوط ضغط مبالغ فيه: مثبط MAO + ARB', 'Exaggerated hypotension: MAOI + ARB'),
  maoiBpRule('class:alpha-blocker', 'هبوط ضغط مبالغ فيه: مثبط MAO + حاصر ألفا', 'Exaggerated hypotension: MAOI + alpha-blocker'),
  maoiBpRule('class:loop-diuretic', 'هبوط ضغط مبالغ فيه: مثبط MAO + مدر عروة', 'Exaggerated hypotension: MAOI + loop diuretic'),
  maoiBpRule('class:potassium-sparing', 'هبوط ضغط مبالغ فيه: مثبط MAO + مدر حافظ للبوتاسيوم', 'Exaggerated hypotension: MAOI + potassium-sparing diuretic'),
  maoiBpRule('class:sglt2', 'هبوط ضغط مبالغ فيه: مثبط MAO + مثبط SGLT2', 'Exaggerated hypotension: MAOI + SGLT2 inhibitor'),
  maoiBpRule('class:nitrate', 'هبوط ضغط مبالغ فيه: مثبط MAO + نترات', 'Exaggerated hypotension: MAOI + nitrate'),
  maoiBpRule('class:pde5', 'هبوط ضغط مبالغ فيه: مثبط MAO + PDE5', 'Exaggerated hypotension: MAOI + PDE5 inhibitor'),
  maoiBpRule('class:nsaid', 'تقلب ضغط مع مثبط MAO: مضاد التهاب NSAID', 'Blood-pressure instability with an MAOI: NSAID'),
  batchIRule('ssri-loop-diuretic', 'class:ssri', 'class:loop-diuretic', 'moderate',
    { ar: 'خطر نقص صوديوم: SSRI + مدر عروة', en: 'Hyponatremia risk: SSRI + loop diuretic' },
    SODIUM_TEXT.mechanism, SODIUM_TEXT.management, BATCH_K_SOURCES.sertraline),
  batchIRule('ssri-thiazide', 'class:ssri', 'class:thiazide', 'moderate',
    { ar: 'خطر نقص صوديوم: SSRI + ثيازيد', en: 'Hyponatremia risk: SSRI + thiazide' },
    SODIUM_TEXT.mechanism, SODIUM_TEXT.management, BATCH_K_SOURCES.sertraline),
  batchIRule('corticosteroid-ssri', 'class:corticosteroid', 'class:ssri', 'moderate',
    { ar: 'خطر نقص صوديوم: كورتيكوستيرويد + SSRI', en: 'Hyponatremia risk: corticosteroid + SSRI' },
    SODIUM_TEXT.mechanism, SODIUM_TEXT.management, BATCH_K_SOURCES.sertraline),
  batchIRule('beta-blocker-ssri', 'class:beta-blocker', 'class:ssri', 'moderate',
    { ar: 'تركيز أعلى لميتوبرولول: SSRI مثبط لـCYP2D6', en: 'Higher metoprolol exposure: CYP2D6-inhibiting SSRI' },
    {
      ar: 'نشرة ميتوبرولول بتقول إن مثبطات CYP2D6 بترفع تركيز الميتوبرولول، وبعض الـSSRI (زي فلوكستين وباروكستين) من أقوى مثبطاته، فيزيد بطء النبض وهبوط الضغط.',
      en: 'The metoprolol label states that CYP2D6 inhibitors raise metoprolol exposure; some SSRIs (fluoxetine, paroxetine) are strong CYP2D6 inhibitors, increasing bradycardia and hypotension.',
    },
    {
      ar: 'مراجعة جرعة ميتوبرولول مع الطبيب ومتابعة النبض والضغط، أو اختيار SSRI أقل تأثيرًا على CYP2D6.',
      en: 'Review the metoprolol dose with the prescriber, monitor pulse and blood pressure, or choose an SSRI with less CYP2D6 inhibition.',
    },
    BATCH_K_SOURCES.metoprolol),
];

DRUG_INTERACTION_RULES.push(...BATCH_K_MISC_RULES);

const RENAL_TEXT = {
  mechanism: {
    ar: 'الأمينوجليكوزيد بيتجمع في خلايا الكلى والاذن الداخلية، ونشرته بتحذر إن الكلى والسمع في خطر أكبر مع أدوية تانية بتأذي الكلى أو مع ضعف وظائف الكلى.',
    en: 'Aminoglycosides accumulate in kidney and inner-ear cells; the label warns that kidney and hearing risk is greater with other nephrotoxic drugs or impaired renal function.',
  },
  management: {
    ar: 'مراجعة الطبيب لضرورة الجمع، متابعة وظائف الكلى والسمع، وتعديل الجرعة حسب وظائف الكلى.',
    en: 'Prescriber review of the combination, monitoring of renal function and hearing, and dose adjustment to renal function.',
  },
};

const renalRule = (other: string, ar: string, en: string): DrugInteractionRule =>
  batchIRule(`aminoglycoside-renal-${other.replace('class:', '')}`, 'class:aminoglycoside', other, 'moderate',
    { ar, en }, RENAL_TEXT.mechanism, RENAL_TEXT.management, BATCH_K_SOURCES.gentamicin);

const BATCH_K_RENAL_RULES: DrugInteractionRule[] = [
  renalRule('class:acei', 'خطر كلى أعلى: أمينوجليكوزيد + مثبط ACE', 'Higher renal risk: aminoglycoside + ACE inhibitor'),
  renalRule('class:arb', 'خطر كلى أعلى: أمينوجليكوزيد + ARB', 'Higher renal risk: aminoglycoside + ARB'),
  renalRule('class:nsaid', 'خطر كلى أعلى: أمينوجليكوزيد + NSAID', 'Higher renal risk: aminoglycoside + NSAID'),
  renalRule('class:potassium-sparing', 'خطر كلى أعلى: أمينوجليكوزيد + مدر حافظ للبوتاسيوم', 'Higher renal risk: aminoglycoside + potassium-sparing diuretic'),
  renalRule('class:sglt2', 'خطر كلى أعلى: أمينوجليكوزيد + مثبط SGLT2', 'Higher renal risk: aminoglycoside + SGLT2 inhibitor'),
  renalRule('class:thiazide', 'خطر كلى أعلى: أمينوجليكوزيد + ثيازيد', 'Higher renal risk: aminoglycoside + thiazide'),
  batchIRule('nsaid-potassium-sparing', 'class:nsaid', 'class:potassium-sparing', 'moderate',
    { ar: 'خطر فرط بوتاسيوم وضعف كلى: NSAID + مدر حافظ للبوتاسيوم', en: 'Hyperkalemia and renal risk: NSAID + potassium-sparing diuretic' },
    {
      ar: 'الـNSAID بيقلل تدفق الدم للكلى ويقلل طرد البوتاسيوم، والمدر الحافظ للبوتاسيوم بيرفعه كمان. صفحة سبيرونولاكتون بتحذر من الـNSAIDs.',
      en: 'NSAIDs reduce renal blood flow and potassium excretion while the potassium-sparing diuretic raises potassium further. The spironolactone reference warns about NSAIDs.',
    },
    {
      ar: 'تجنب الـNSAID لو ممكن، وقياس البوتاسيوم ووظائف الكلى لو الجمع ضروري.',
      en: 'Avoid the NSAID where possible; check potassium and renal function if the combination is needed.',
    },
    MATRIX_SOURCES.aceiSpironolactone),
  batchIRule('nsaid-thiazide', 'class:nsaid', 'class:thiazide', 'moderate',
    { ar: 'ضعف تأثير الثيازيد وخطر كلى: NSAID', en: 'Reduced thiazide effect and renal risk: NSAID' },
    {
      ar: 'الـNSAID بيقلل تدفق الدم للكلى ويحتجز الصوديوم، فيضعف مفعول الثيازيد وقد يرفع الضغط ووظائف الكلى.',
      en: 'NSAIDs reduce renal blood flow and retain sodium, blunting the thiazide effect and possibly raising blood pressure and renal values.',
    },
    {
      ar: 'مراجعة الطبيب، قياس الضغط ووظائف الكلى، واستخدام أقل جرعة NSAID لأقصر مدة.',
      en: 'Prescriber review, check blood pressure and renal function, and use the lowest NSAID dose for the shortest time.',
    },
    MATRIX_SOURCES.warfarinNsaid),
  batchIRule('nsaid-sglt2', 'class:nsaid', 'class:sglt2', 'moderate',
    { ar: 'خطر كلى: NSAID + مثبط SGLT2', en: 'Renal risk: NSAID + SGLT2 inhibitor' },
    {
      ar: 'الاتنين بيأثروا على وظائف الكلى وحالة السوائل، والجمع ممكن يزود خطر تدهور الكلى خاصة مع الجفاف.',
      en: 'Both affect renal function and volume status; together they increase the risk of renal deterioration, especially with dehydration.',
    },
    {
      ar: 'متابعة وظائف الكلى والسوائل، وتجنب الـNSAID لفترات طويلة.',
      en: 'Monitor renal function and hydration, and avoid prolonged NSAID use.',
    },
    MATRIX_SOURCES.warfarinNsaid),
  batchIRule('nsaid-snri', 'class:nsaid', 'class:snri', 'moderate',
    { ar: 'خطر نزيف وضغط: NSAID + SNRI', en: 'Bleeding and blood-pressure risk: NSAID + SNRI' },
    {
      ar: 'الـSNRI بيقلل تجمع الصفائح والـNSAID بيأذي mucosa المعدة، والاتنين بيرفعوا الضغط شوية.',
      en: 'SNRIs impair platelet aggregation while NSAIDs injure the gastric mucosa; both can also raise blood pressure.',
    },
    {
      ar: 'تجنب الجمع لو ممكن، ولو لازم: أقل جرعة وأقصر مدة مع حماية معدة ومتابعة الضغط.',
      en: 'Avoid where possible; if needed, the lowest dose for the shortest time with gastric protection and blood-pressure monitoring.',
    },
    BATCH_K_SOURCES.sertraline),
  batchIRule('nsaid-potassium-supplement', 'class:nsaid', 'class:potassium-supplement', 'moderate',
    { ar: 'خطر فرط بوتاسيوم: NSAID + مكمل بوتاسيوم', en: 'Hyperkalemia risk: NSAID + potassium supplement' },
    {
      ar: 'الـNSAID بيقلل طرد البوتاسيوم في الكلى، فإضافة مكمل بوتاسيوم ممكن ترفعه لمستوى خطر.',
      en: 'NSAIDs reduce renal potassium excretion, so adding a potassium supplement can push levels into a dangerous range.',
    },
    {
      ar: 'قياس البوتاسيوم، وتجنب المكمل إلا بقرار طبيب.',
      en: 'Check potassium and avoid the supplement unless a prescriber decides otherwise.',
    },
    MATRIX_SOURCES.aceiSpironolactone),
];

DRUG_INTERACTION_RULES.push(...BATCH_K_RENAL_RULES);

const BATCH_K_ENZYME_RULES: DrugInteractionRule[] = [
  batchIRule('antiepileptic-cyp3a4-strong', 'class:antiepileptic', 'class:cyp3a4-strong', 'moderate',
    { ar: 'ارتفاع مستوى مضاد الصرع: مثبط CYP3A4 قوي', en: 'Higher antiepileptic levels: strong CYP3A4 inhibitor' },
    {
      ar: 'نشرة تيجريتول بتقول إن مثبطات CYP3A4 بترفع مستوى الكاربامازيبين، فالجرعة ممكن تحتاج تعديل ومتابعة مستوى الدواء.',
      en: 'The Tegretol label states that CYP3A4 inhibitors raise carbamazepine levels, so the dose may need adjusting with level monitoring.',
    },
    {
      ar: 'متابعة مستوى الكاربامازيبين وأعراض السمية (دوخة، رؤية مزدوجة، ترنح) وتعديل الجرعة بقرار الطبيب.',
      en: 'Monitor carbamazepine levels and toxicity signs (dizziness, diplopia, ataxia) and adjust the dose with the prescriber.',
    },
    BATCH_K_SOURCES.tegretol),
  batchIRule('antiepileptic-vka', 'class:antiepileptic', 'class:vitamin-k-antagonist', 'severe',
    { ar: 'فشل مضاد التجلط: مضاد صرع منشط للإنزيمات + وارفارين', en: 'Loss of anticoagulation: enzyme-inducing antiepileptic + warfarin' },
    {
      ar: 'الكاربامازيبين منشط قوي للإنزيمات، ونشرة تيجريتول بتحذر إن مستويات الوارفارين وأدوية تانية بتتأثر بيه، فمفعول مضاد التجلط بيقل وخطر الجلطات بيزيد.',
      en: 'Carbamazepine is a strong enzyme inducer; the Tegretol label warns that warfarin and many other drugs are affected, reducing anticoagulant effect and increasing thrombotic risk.',
    },
    {
      ar: 'قياس INR بشكل متكرر بعد بدء أو إيقاف مضاد الصرع، وتعديل جرعة الوارفارين بقرار الطبيب.',
      en: 'Check INR frequently after starting or stopping the antiepileptic, and adjust the warfarin dose with the prescriber.',
    },
    BATCH_K_SOURCES.tegretol),
  batchIRule('antiepileptic-rifamycin', 'class:antiepileptic', 'class:rifamycin', 'moderate',
    { ar: 'انخفاض مستوى مضاد الصرع: ريفامبيسين منشط للإنزيمات', en: 'Lower antiepileptic levels: enzyme-inducing rifampicin' },
    {
      ar: 'الريفامبيسين منشط قوي للإنزيمات وبيقلل مستوى الكاربامازيبين، ونشرة تيجريتول بتحذر من الأدوية اللي تغيّر مستواه.',
      en: 'Rifampicin is a strong enzyme inducer that lowers carbamazepine levels; the Tegretol label warns about drugs that change its level.',
    },
    {
      ar: 'متابعة مستوى مضاد الصرع والتحكم في النوبات، وتعديل الجرعة بقرار الطبيب.',
      en: 'Monitor antiepileptic levels and seizure control, and adjust the dose with the prescriber.',
    },
    BATCH_K_SOURCES.tegretol),
  batchIRule('antiepileptic-statin', 'class:antiepileptic', 'class:statin', 'moderate',
    { ar: 'انخفاض مفعول الستاتين: مضاد صرع منشط للإنزيمات', en: 'Reduced statin effect: enzyme-inducing antiepileptic' },
    {
      ar: 'منشطات الإنزيمات زي الكاربامازيبين بتقلل مستوى الستاتينات اللي بتتكسر بـCYP3A4، فيقل مفعولها على الكوليسترول.',
      en: 'Enzyme inducers such as carbamazepine lower levels of CYP3A4-metabolised statins, reducing the cholesterol effect.',
    },
    {
      ar: 'مراجعة الطبيب لاختيار ستاتين أقل تأثرًا (زي روزوفاستاتين أو برافاستاتين) ومتابعة الكوليسترول.',
      en: 'Prescriber review to choose a less affected statin (rosuvastatin or pravastatin) and monitor cholesterol.',
    },
    BATCH_K_SOURCES.tegretol),
  batchIRule('rifamycin-statin', 'class:rifamycin', 'class:statin', 'moderate',
    { ar: 'انخفاض مفعول الستاتين: ريفامبيسين', en: 'Reduced statin effect: rifampicin' },
    {
      ar: 'الريفامبيسين منشط قوي للإنزيمات وبيقلل مستوى الستاتينات، فيقل مفعولها على الكوليسترول.',
      en: 'Rifampicin is a strong enzyme inducer that lowers statin levels, reducing the cholesterol effect.',
    },
    {
      ar: 'متابعة الكوليسترول، ومراجعة الطبيب لاختيار ستاتين أو جرعة مناسبة أثناء كورس الريفامبيسين.',
      en: 'Monitor cholesterol and review the statin choice or dose during the rifampicin course.',
    },
    BATCH_K_SOURCES.tegretol),
  batchIRule('cyp3a4-strong-vka', 'class:cyp3a4-strong', 'class:vitamin-k-antagonist', 'moderate',
    { ar: 'ارتفاع INR: مثبط CYP3A4 قوي + وارفارين', en: 'Raised INR: strong CYP3A4 inhibitor + warfarin' },
    {
      ar: 'نشرة سيبروفلوكساسين بتحذر إن مفعول الوارفارين بيزيد مع المضاد الحيوي، ومثبطات CYP3A4 بتزود مستواه كمان، فخطر النزيف بيرتفع.',
      en: 'The ciprofloxacin label warns that warfarin effect increases with the antibiotic, and CYP3A4 inhibitors raise its level further, increasing bleeding risk.',
    },
    {
      ar: 'قياس INR بعد بدء أو إيقاف المضاد، وتعديل جرعة الوارفارين بقرار الطبيب.',
      en: 'Check INR after starting or stopping the antibiotic, and adjust the warfarin dose with the prescriber.',
    },
    BATCH_J_SOURCES.ciprofloxacin),
  batchIRule('cyp3a4-strong-rifamycin', 'class:cyp3a4-strong', 'class:rifamycin', 'moderate',
    { ar: 'تفاعل إنزيمي متعارض: مثبط ومنشط قوي مع بعض', en: 'Opposing enzyme effects: strong inhibitor plus inducer' },
    {
      ar: 'مثبط CYP3A4 قوي مع منشط قوي في نفس الوقت: صافي التأثير على الأدوية اللي بتتكسر بالإنزيم غير متوقع، ومستوى الدواء ممكن يطلع أو ينزل بشكل خطر.',
      en: 'A strong CYP3A4 inhibitor together with a strong inducer makes the net effect on CYP3A4 substrates unpredictable; levels can swing dangerously either way.',
    },
    {
      ar: 'مراجعة الطبيب لخطة بديلة، ومتابعة مستوى أي دواء حسّاس للإنزيم (زي مضادات الصرع ومضادات التجلط).',
      en: 'Prescriber review for an alternative plan, with level monitoring for any enzyme-sensitive drug (antiepileptics, anticoagulants).',
    },
    BATCH_K_SOURCES.tegretol),
];

DRUG_INTERACTION_RULES.push(...BATCH_K_ENZYME_RULES);

const BLEED_TEXT = {
  mechanism: {
    ar: 'الـSSRI والـSNRI بيقللوا تجمع الصفائح، ونشرة سيرترالين بتحذر إن الجمع مع الأسبرين أو مضادات الصفائح أو الوارفارين أو مضادات التجلط التانية بيزود خطر النزيف.',
    en: 'SSRIs and SNRIs impair platelet aggregation; the sertraline label warns that combining them with aspirin, antiplatelets, warfarin or other anticoagulants increases bleeding risk.',
  },
  management: {
    ar: 'متابعة علامات النزيف، ومراجعة أي مسكن NSAID أو مضاد صفائح إضافي مع الطبيب.',
    en: 'Monitor for bleeding and review any added NSAID or antiplatelet with the prescriber.',
  },
};

const BATCH_K_BLEED_RULES: DrugInteractionRule[] = [
  batchIRule('anticoagulant-vka', 'class:anticoagulant', 'class:vitamin-k-antagonist', 'severe',
    { ar: 'خطر نزيف: أكتر من مضاد تجلط (وارفارين + DOAC/هيتارين)', en: 'Bleeding risk: overlapping anticoagulants (warfarin + DOAC/heparin)' },
    {
      ar: 'الجمع بين وارفارين أو أسينوكومارول مع DOAC أو هيتارين معناه مضاد تجلط مزدوج، ونشرة ELIQUIS بتذكر مضادات التجلط التانية ضمن أدوية النزيف.',
      en: 'Warfarin or acenocoumarol together with a DOAC or heparin means double anticoagulation; the ELIQUIS label lists other anticoagulants among bleeding-risk drugs.',
    },
    {
      ar: 'ممنوع الجمع إلا أثناء تبديل مقصود بقرار طبيب ومتابعة INR. غير كده لازم يتوقف فورًا.',
      en: 'Only during an intentional prescriber-led switch with INR monitoring; otherwise it must stop.',
    },
    BATCH_G_SOURCES.eliquisPi),
  batchIRule('antiplatelet-snri', 'class:antiplatelet', 'class:snri', 'moderate',
    { ar: 'خطر نزيف: مضاد صفائح + SNRI', en: 'Bleeding risk: antiplatelet + SNRI' },
    BLEED_TEXT.mechanism, BLEED_TEXT.management, BATCH_K_SOURCES.sertraline),
  batchIRule('snri-vka', 'class:snri', 'class:vitamin-k-antagonist', 'moderate',
    { ar: 'خطر نزيف: SNRI + وارفارين', en: 'Bleeding risk: SNRI + warfarin' },
    BLEED_TEXT.mechanism, BLEED_TEXT.management, BATCH_K_SOURCES.sertraline),
  batchIRule('ssri-vka', 'class:ssri', 'class:vitamin-k-antagonist', 'moderate',
    { ar: 'خطر نزيف: SSRI + وارفارين', en: 'Bleeding risk: SSRI + warfarin' },
    BLEED_TEXT.mechanism, BLEED_TEXT.management, BATCH_K_SOURCES.sertraline),
  cnsRule('class:antiepileptic', 'class:gabapentinoid', 'moderate',
    'تخدير مضاعف: مضاد صرع + جابابنتينويد',
    'Added sedation: antiepileptic + gabapentinoid'),
  cnsRule('class:antiepileptic', 'class:opioid', 'moderate',
    'تخدير وتثبيط تنفسي: مضاد صرع + أفيونات',
    'Sedation and respiratory risk: antiepileptic + opioid'),
  cnsRule('class:antiepileptic', 'class:snri', 'moderate',
    'تخدير مضاعف: مضاد صرع + SNRI',
    'Added sedation: antiepileptic + SNRI'),
  cnsRule('class:anticholinergic', 'class:maoi', 'moderate',
    'تخدير وحمل مضاد كولين: مثبط MAO + مضاد كولين',
    'Sedation and anticholinergic load: MAOI + anticholinergic'),
  cnsRule('class:benzodiazepine', 'class:maoi', 'moderate',
    'تخدير مضاعف: مثبط MAO + بنزوديازيبين',
    'Added sedation: MAOI + benzodiazepine'),
  cnsRule('class:gabapentinoid', 'class:maoi', 'moderate',
    'تخدير مضاعف: مثبط MAO + جابابنتينويد',
    'Added sedation: MAOI + gabapentinoid'),
  cnsRule('class:antiepileptic', 'class:maoi', 'moderate',
    'تخدير وتقلب ضغط: مثبط MAO + مضاد صرع',
    'Sedation and blood-pressure instability: MAOI + antiepileptic'),
  cnsRule('class:maoi', 'class:sedating-antihistamine', 'moderate',
    'تخدير مضاعف: مثبط MAO + مضاد هيستامين مهدئ',
    'Added sedation: MAOI + sedating antihistamine'),
  cnsRule('class:antipsychotic', 'class:maoi', 'moderate',
    'تخدير وتقلب ضغط: مثبط MAO + مضاد ذهان',
    'Sedation and blood-pressure instability: MAOI + antipsychotic'),
  cnsRule('class:antipsychotic', 'class:snri', 'moderate',
    'تخدير وتقلب ضغط: SNRI + مضاد ذهان',
    'Sedation and blood-pressure instability: SNRI + antipsychotic'),
  batchIRule('antipsychotic-beta-blocker', 'class:antipsychotic', 'class:beta-blocker', 'moderate',
    { ar: 'هبوط ضغط وتركيز أعلى: مضاد ذهان + حاصر بيتا', en: 'Hypotension and higher exposure: antipsychotic + beta-blocker' },
    {
      ar: 'مضادات الذهان بتعمل هبوط ضغط عند الوقوف، وحاصرات بيتا بتقلله كمان؛ وبعض مضادات الذهان بتتكسر بـCYP2D6 اللي بيتأثر بالحاصر.',
      en: 'Antipsychotics cause postural hypotension and beta-blockers lower blood pressure further; some antipsychotics are also CYP2D6 substrates affected by the beta-blocker.',
    },
    {
      ar: 'متابعة الضغط والنبض، وتنبيه المريض على الوقوف ببطء.',
      en: 'Monitor blood pressure and pulse, and advise the patient to stand up slowly.',
    },
    BATCH_I_SOURCES.quetiapine),
  batchIRule('snri-triptan', 'class:snri', 'class:triptan', 'moderate',
    { ar: 'خطر متلازمة سيروتونين: SNRI + تريبتان', en: 'Serotonin syndrome risk: SNRI + triptan' },
    {
      ar: 'الاتنين بيزودوا نشاط السيروتونين، والجمع ممكن يسبب متلازمة سيروتونين خصوصًا في أول جرعة أو مع زيادة الجرعة.',
      en: 'Both increase serotonergic activity; combining them can cause serotonin syndrome, especially at initiation or dose increases.',
    },
    {
      ar: 'استخدام أقل جرعة فعالة ومتابعة الأعراض (رجفة، عرق، حمى، اضطراب وعي).',
      en: 'Use the lowest effective dose and monitor for symptoms (tremor, sweating, fever, altered consciousness).',
    },
    BATCH_I_SOURCES.duloxetine),
  batchIRule('beta-blocker-fluoroquinolone', 'class:beta-blocker', 'class:fluoroquinolone', 'moderate',
    { ar: 'تقلب سكر: حاصر بيتا + فلوروكينولون', en: 'Glucose swings: beta-blocker + fluoroquinolone' },
    {
      ar: 'الفلوروكينولون ممكن يسبب هبوط أو ارتفاع سكر، وحاصرات بيتا بتخفي أعراض الهبوط (زي سرعة النبض)، فالمريض ممكن ما يلاحظش الهبوط.',
      en: 'Fluoroquinolones can cause hypoglycemia or hyperglycemia, and beta-blockers mask hypoglycemia symptoms such as tachycardia, so the patient may not notice it.',
    },
    {
      ar: 'متابعة السكر أثناء كورس المضاد الحيوي وتنبيه مريض السكر على أعراض غير معتادة.',
      en: 'Monitor glucose during the antibiotic course and warn diabetic patients about unusual symptoms.',
    },
    BATCH_J_SOURCES.ciprofloxacin),
];

DRUG_INTERACTION_RULES.push(...BATCH_K_BLEED_RULES);

/* Batch L — high-risk gaps: methotrexate/antifolate, thiopurine, thyroid
 * absorption, phenytoin, digoxin/diuretic, warfarin/paracetamol.
 * Sources are the MedlinePlus monographs named in each rule. */
Object.assign(INGREDIENT_ALIASES, {
  levothyroxine: ['levothyroxine', 'ليفوثيروكسين'],
  azathioprine: ['azathioprine', 'ازاثيوبرين'],
  mercaptopurine: ['mercaptopurine', 'ميركابتوبيورين'],
  phenytoin: ['phenytoin', 'فينيتوين'],
  isoniazid: ['isoniazid', 'ايزونيازيد'],
});
Object.assign(CLASS_MEMBERS, {
  'class:thiopurine': ['azathioprine', 'mercaptopurine'],
});
Object.assign(INGREDIENT_ROUTE, {
  levothyroxine: 'systemic', azathioprine: 'systemic', mercaptopurine: 'systemic',
  phenytoin: 'systemic', isoniazid: 'systemic',
});
const BATCH_L_SOURCES = {
  methotrexate: MEDLINE('MedlinePlus — Methotrexate: Drug interactions (trimethoprim-sulfamethoxazole)', 'https://medlineplus.gov/druginfo/meds/a682019.html'),
  allopurinol: MEDLINE('MedlinePlus — Allopurinol: Drug interactions (azathioprine, mercaptopurine)', 'https://medlineplus.gov/druginfo/meds/a682673.html'),
  levothyroxine: MEDLINE('MedlinePlus — Levothyroxine: Drug interactions (iron, calcium, PPIs)', 'https://medlineplus.gov/druginfo/meds/a682461.html'),
  phenytoin: MEDLINE('MedlinePlus — Phenytoin: Drug interactions (isoniazid)', 'https://medlineplus.gov/druginfo/meds/a682022.html'),
  digoxin: MEDLINE('MedlinePlus — Digoxin: Drug interactions (diuretics, potassium)', 'https://medlineplus.gov/druginfo/meds/a682301.html'),
  warfarin: MEDLINE('MedlinePlus — Warfarin: Drug interactions (acetaminophen)', 'https://medlineplus.gov/druginfo/meds/a682277.html'),
};
const BATCH_L_RULES: DrugInteractionRule[] = [
  batchIRule('methotrexate-cotrimoxazole', 'methotrexate', 'co-trimoxazole', 'severe',
    { ar: 'خطر تثبيط نخاع العظم: ميثوتريكسات + كوتريموكسازول', en: 'Bone-marrow suppression risk: methotrexate + co-trimoxazole' },
    { ar: 'الاتنين بيضادوا حمض الفوليك، والتريميثوبريم بيزود سمية الميثوتريكسات على نخاع العظم والدم، وممكن يعمل نقص حاد في كريات الدم وصفائحها.', en: 'Both are antifolates; trimethoprim increases methotrexate toxicity to bone marrow and blood, and can cause severe cytopenias.' },
    { ar: 'تجنب الجمع؛ اختيار مضاد حيوي تاني بقرار طبيب، مع صورة دم لو حصل الجمع.', en: 'Avoid the combination; a prescriber should choose another antibiotic, with blood counts checked if combined.' },
    BATCH_L_SOURCES.methotrexate),
  batchIRule('allopurinol-thiopurine', 'allopurinol', 'class:thiopurine', 'severe',
    { ar: 'خطر سمية نخاع: ألوبيورينول + أزاثيوبرين/ميركابتوبيورين', en: 'Marrow toxicity risk: allopurinol + azathioprine/mercaptopurine' },
    { ar: 'الألوبيورينول بيمنع تكسير الأزاثيوبرين والميركابتوبيورين، فتركيزهم يعلى جدًا ويعمل تثبيط نخاع عظم خطير.', en: 'Allopurinol blocks breakdown of azathioprine and mercaptopurine, so their levels rise sharply and cause dangerous marrow suppression.' },
    { ar: 'لو الجمع لازم، الطبيب بيقلل جرعة الثيوبيورين لحوالي الربع أو التلت ويراقب صورة الدم.', en: 'If combined, the prescriber reduces the thiopurine dose to about one-quarter to one-third and monitors blood counts.' },
    BATCH_L_SOURCES.allopurinol),
  batchIRule('levothyroxine-iron', 'levothyroxine', 'iron', 'moderate',
    { ar: 'قلة امتصاص هرمون الغدة: ليفوثيروكسين + حديد', en: 'Reduced thyroid-hormone absorption: levothyroxine + iron' },
    { ar: 'الحديد بيرتبط بالليفوثيروكسين في المعدة وبيقلل امتصاصه، فممكن أعراض قصور الغدة ترجع رغم ثبات الجرعة.', en: 'Iron binds levothyroxine in the gut and reduces its absorption, so hypothyroid symptoms can return despite a stable dose.' },
    { ar: 'افصل بينهم 4 ساعات على الأقل، وخد الليفوثيروكسين على معدة فاضية في نفس المعاد كل يوم.', en: 'Separate by at least 4 hours and take levothyroxine on an empty stomach at the same time daily.' },
    BATCH_L_SOURCES.levothyroxine),
  batchIRule('levothyroxine-calcium', 'levothyroxine', 'calcium', 'moderate',
    { ar: 'قلة امتصاص هرمون الغدة: ليفوثيروكسين + كالسيوم', en: 'Reduced thyroid-hormone absorption: levothyroxine + calcium' },
    { ar: 'مكملات الكالسيوم بتقلل امتصاص الليفوثيروكسين لو اتاخدت في نفس الوقت.', en: 'Calcium supplements reduce levothyroxine absorption when taken at the same time.' },
    { ar: 'افصل بينهم 4 ساعات على الأقل.', en: 'Separate by at least 4 hours.' },
    BATCH_L_SOURCES.levothyroxine),
  batchIRule('levothyroxine-ppi', 'levothyroxine', 'class:ppi', 'moderate',
    { ar: 'قلة امتصاص هرمون الغدة: ليفوثيروكسين + مثبط حموضة PPI', en: 'Reduced thyroid-hormone absorption: levothyroxine + PPI' },
    { ar: 'تقليل حموضة المعدة بمثبطات PPI ممكن يقلل امتصاص الليفوثيروكسين ويرفع TSH.', en: 'PPI acid suppression can reduce levothyroxine absorption and raise TSH.' },
    { ar: 'متابعة TSH بعد بدء أو إيقاف الـPPI، وتعديل الجرعة بقرار الطبيب.', en: 'Check TSH after starting or stopping the PPI and adjust the dose with the prescriber.' },
    BATCH_L_SOURCES.levothyroxine),
  batchIRule('phenytoin-isoniazid', 'phenytoin', 'isoniazid', 'severe',
    { ar: 'خطر تسمم فينيتوين: فينيتوين + أيزونيازيد', en: 'Phenytoin toxicity risk: phenytoin + isoniazid' },
    { ar: 'الأيزونيازيد بيمنع تكسير الفينيتوين في الكبد، فتركيزه يعلى ويعمل ترنح وازدواج رؤية وتسمم عصبي.', en: 'Isoniazid inhibits hepatic phenytoin metabolism, raising levels and causing ataxia, double vision and neurotoxicity.' },
    { ar: 'مراجعة الطبيب لقياس مستوى الفينيتوين وتقليل جرعته، ومتابعة علامات التسمم.', en: 'Prescriber review to measure phenytoin level and reduce the dose, watching for toxicity signs.' },
    BATCH_L_SOURCES.phenytoin),
  batchIRule('digoxin-loop-diuretic', 'digoxin', 'class:loop-diuretic', 'severe',
    { ar: 'خطر اضطراب نظم: ديجوكسين + مدر عروة', en: 'Arrhythmia risk: digoxin + loop diuretic' },
    { ar: 'مدرات العروة بتنزل البوتاسيوم والمغنيسيوم، ونقصهم بيخلي القلب حساس جدًا لسمية الديجوكسين واضطراب النظم.', en: 'Loop diuretics lower potassium and magnesium; low levels make the heart very sensitive to digoxin toxicity and arrhythmia.' },
    { ar: 'متابعة البوتاسيوم والمغنيسيوم ووظائف الكلى، وتعويض النقص بقرار طبيب.', en: 'Monitor potassium, magnesium and renal function, and correct deficiencies with the prescriber.' },
    BATCH_L_SOURCES.digoxin),
  batchIRule('digoxin-thiazide', 'digoxin', 'class:thiazide', 'severe',
    { ar: 'خطر اضطراب نظم: ديجوكسين + ثيازيد', en: 'Arrhythmia risk: digoxin + thiazide' },
    { ar: 'الثيازيد بينزل البوتاسيوم، ونقصه بيزود حساسية القلب لسمية الديجوكسين واضطراب النظم.', en: 'Thiazides lower potassium, increasing cardiac sensitivity to digoxin toxicity and arrhythmia.' },
    { ar: 'متابعة البوتاسيوم ووظائف الكلى بانتظام.', en: 'Monitor potassium and renal function regularly.' },
    BATCH_L_SOURCES.digoxin),
  batchIRule('warfarin-paracetamol', 'warfarin', 'paracetamol', 'moderate',
    { ar: 'ارتفاع سيولة الدم: وارفارين + باراسيتامول منتظم', en: 'Raised INR: warfarin + regular paracetamol' },
    { ar: 'الباراسيتامول بجرعات منتظمة عالية ممكن يرفع INR ويزود خطر النزيف مع الوارفارين.', en: 'Regular high-dose paracetamol can raise INR and increase bleeding risk with warfarin.' },
    { ar: 'أقل جرعة فعالة لأقصر مدة، وقياس INR لو الاستخدام منتظم أكتر من كام يوم.', en: 'Lowest effective dose for the shortest time, and check INR if used regularly for more than a few days.' },
    BATCH_L_SOURCES.warfarin),
];
DRUG_INTERACTION_RULES.push(...BATCH_L_RULES);
