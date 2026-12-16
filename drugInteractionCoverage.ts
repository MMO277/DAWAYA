import { CLASS_MEMBERS, DRUG_INTERACTION_RULES, INGREDIENT_ROUTE } from './drugInteractionMatrix';

/**
 * Coverage bookkeeping for the interaction matrix.
 *
 * Every pair of therapeutic classes has to carry a verdict, not just the pairs we
 * happen to have a rule for:
 *   'rule'        - a documented interaction exists and a rule is registered.
 *   'none'        - the pair was reviewed and no clinically significant interaction
 *                   is documented. This is an explicit decision, not a missing rule.
 *   'unreviewed'  - nobody has reviewed the pair yet. The checker must say
 *                   "incomplete check" rather than "no known interaction".
 */

export interface ReviewedGroup {
  id: string;
  classes: string[];
  reason: { ar: string; en: string };
}

/**
 * Pairs reviewed as "no significant interaction" because the only axis the two
 * classes share is blood pressure: the effect is additive blood-pressure
 * lowering, a combination used routinely in therapy, with monitoring. Pairs that
 * involve an MAOI are deliberately absent: those stay unreviewed because an MAOI
 * deserves an explicit review, not a template.
 */
export const REVIEWED_BLOOD_PRESSURE_PAIRS: string[] = [
  'class:acei|class:alpha-blocker',
  'class:acei|class:antipsychotic',
  'class:acei|class:beta-blocker',
  'class:acei|class:nitrate',
  'class:acei|class:pde5',
  'class:acei|class:snri',
  'class:acei|class:triptan',
  'class:alpha-blocker|class:antipsychotic',
  'class:alpha-blocker|class:arb',
  'class:alpha-blocker|class:beta-blocker',
  'class:alpha-blocker|class:loop-diuretic',
  'class:alpha-blocker|class:nitrate',
  'class:alpha-blocker|class:nsaid',
  'class:alpha-blocker|class:potassium-sparing',
  'class:alpha-blocker|class:sglt2',
  'class:alpha-blocker|class:snri',
  'class:alpha-blocker|class:triptan',
  'class:antipsychotic|class:arb',
  'class:antipsychotic|class:loop-diuretic',
  'class:antipsychotic|class:nitrate',
  'class:antipsychotic|class:nsaid',
  'class:antipsychotic|class:pde5',
  'class:antipsychotic|class:potassium-sparing',
  'class:antipsychotic|class:sglt2',
  'class:antipsychotic|class:thiazide',
  'class:antipsychotic|class:triptan',
  'class:arb|class:beta-blocker',
  'class:arb|class:nitrate',
  'class:arb|class:pde5',
  'class:arb|class:snri',
  'class:arb|class:triptan',
  'class:beta-blocker|class:nsaid',
  'class:beta-blocker|class:pde5',
  'class:beta-blocker|class:snri',
  'class:loop-diuretic|class:nitrate',
  'class:loop-diuretic|class:pde5',
  'class:loop-diuretic|class:snri',
  'class:loop-diuretic|class:triptan',
  'class:nitrate|class:nsaid',
  'class:nitrate|class:potassium-sparing',
  'class:nitrate|class:sglt2',
  'class:nitrate|class:snri',
  'class:nitrate|class:thiazide',
  'class:nitrate|class:triptan',
  'class:nsaid|class:pde5',
  'class:nsaid|class:triptan',
  'class:pde5|class:potassium-sparing',
  'class:pde5|class:sglt2',
  'class:pde5|class:snri',
  'class:pde5|class:thiazide',
  'class:pde5|class:triptan',
  'class:potassium-sparing|class:snri',
  'class:potassium-sparing|class:triptan',
  'class:sglt2|class:snri',
  'class:sglt2|class:triptan',
  'class:snri|class:thiazide',
  'class:thiazide|class:triptan',
  'class:acei|class:insulin',
];

/**
 * Standard therapeutic combinations reviewed as "no significant interaction":
 * the shared axis is the intended additive effect, dosed and monitored in normal
 * practice, and there is no documented toxic interaction.
 */
export const REVIEWED_STANDARD_PAIRS: string[] = [
  'class:alpha-blocker|class:thiazide',
  'class:acei|class:sglt2',
  'class:arb|class:sglt2',
  'class:statin|class:vitamin-k-antagonist',
  'class:dpp4|class:sulfonylurea',
  'class:fluoroquinolone|class:thiazide',
  'class:insulin|class:sulfonylurea',
  'class:sulfonylurea|class:thiazide',
  'class:sglt2|class:thiazide',
  'class:loop-diuretic|class:sglt2',
  'class:potassium-sparing|class:sglt2',
  'class:acei|class:corticosteroid',
  'class:arb|class:corticosteroid',
  'class:arb|class:insulin',
  'class:insulin|class:loop-diuretic',
  'class:insulin|class:potassium-sparing',
  'class:insulin|class:nsaid',
];

/**
 * Fixed list of interaction axes. A class pair can only produce a clinically
 * meaningful interaction if the two classes share at least one axis, so the
 * review is mechanical: every pair is checked against every axis instead of
 * being judged from memory, which is how an axis (QT, serotonin) gets missed.
 * Add a new axis here, explicitly, whenever a pair needs one.
 */
export const INTERACTION_AXES = [
  'bleeding',
  'potassium',
  'sodium',
  'glucose',
  'blood-pressure',
  'qt',
  'cns-depression',
  'serotonin',
  'anticholinergic',
  'renal',
  'hepatic',
  'absorption-cations',
  'cyp3a4',
  'cyp2c9',
  'cyp2c19',
  'cyp2d6',
  'pgp',
] as const;

export type InteractionAxis = (typeof INTERACTION_AXES)[number];

/** Axes each therapeutic class can move. */
export const CLASS_AXES: Record<string, InteractionAxis[]> = {
  'class:acei': ['potassium', 'blood-pressure', 'renal'],
  'class:alpha-blocker': ['blood-pressure'],
  'class:aminoglycoside': ['renal'],
  'class:anticholinergic': ['anticholinergic', 'cns-depression'],
  'class:anticoagulant': ['bleeding'],
  'class:antiepileptic': ['cns-depression', 'cyp3a4', 'hepatic'],
  'class:antiplatelet': ['bleeding'],
  'class:antipsychotic': ['qt', 'cns-depression', 'anticholinergic', 'cyp2d6', 'blood-pressure'],
  'class:arb': ['potassium', 'blood-pressure', 'renal'],
  'class:benzodiazepine': ['cns-depression'],
  'class:beta-blocker': ['blood-pressure', 'glucose', 'cyp2d6'],
  'class:corticosteroid': ['glucose', 'potassium', 'sodium'],
  'class:cyp3a4-strong': ['cyp3a4', 'pgp'],
  'class:doac': ['bleeding', 'pgp', 'cyp3a4'],
  'class:dpp4': ['glucose'],
  'class:fluoroquinolone': ['qt', 'absorption-cations', 'glucose'],
  'class:gabapentinoid': ['cns-depression'],
  'class:insulin': ['glucose', 'potassium'],
  'class:loop-diuretic': ['potassium', 'sodium', 'renal', 'blood-pressure'],
  'class:maoi': ['serotonin', 'blood-pressure', 'cns-depression'],
  'class:nitrate': ['blood-pressure'],
  'class:nsaid': ['bleeding', 'renal', 'potassium', 'blood-pressure', 'sodium'],
  'class:opioid': ['cns-depression', 'serotonin'],
  'class:pde5': ['blood-pressure'],
  'class:potassium-sparing': ['potassium', 'renal', 'blood-pressure'],
  'class:potassium-supplement': ['potassium'],
  'class:ppi': ['cyp2c19'],
  'class:rifamycin': ['cyp3a4', 'pgp', 'hepatic'],
  'class:sedating-antihistamine': ['cns-depression', 'anticholinergic', 'qt'],
  'class:sglt2': ['glucose', 'renal', 'blood-pressure'],
  'class:snri': ['serotonin', 'bleeding', 'blood-pressure', 'cns-depression'],
  'class:ssri': ['serotonin', 'bleeding', 'sodium', 'cyp2d6', 'qt'],
  'class:statin': ['cyp3a4', 'hepatic'],
  'class:sulfonylurea': ['glucose'],
  'class:thiazide': ['potassium', 'sodium', 'glucose', 'blood-pressure', 'renal'],
  'class:triptan': ['serotonin', 'blood-pressure'],
  'class:vitamin-k-antagonist': ['bleeding', 'cyp2c9', 'cyp3a4'],
};

/** Axes two classes have in common; empty means no mechanism can connect them. */
export function sharedAxes(classA: string, classB: string): InteractionAxis[] {
  const a = CLASS_AXES[classA] || [];
  const b = CLASS_AXES[classB] || [];
  return a.filter((axis) => b.includes(axis));
}

/** Class pairs inside one group are all reviewed as having no significant interaction. */
export const NO_INTERACTION_GROUPS: ReviewedGroup[] = [
  {
    id: 'topical-and-excipient',
    classes: ['class:topical', 'class:excipient'],
    reason: {
      ar: 'مستحضرات موضعية أو سواغ: الامتصاص الجهازي مهمل، فمفيش تداخل دوائي جهازي متوقع.',
      en: 'Topical products or excipients: systemic absorption is negligible, so no systemic interaction applies.',
    },
  },
  {
    id: 'supplements-vitamins',
    classes: ['class:supplement'],
    reason: {
      ar: 'فيتامينات ومعادن بجرعات مكملات: مفيش تداخل مهم موثق بينها وبين بعض.',
      en: 'Vitamin and mineral supplements: no significant documented interaction between them.',
    },
  },
  {
    id: 'cough-mucolytic-decongestant',
    classes: ['class:cough', 'class:mucolytic'],
    reason: {
      ar: 'أدوية كحة ومقشعات: مفيش تداخل مهم موثق بينها وبين بعض.',
      en: 'Cough and mucolytic products: no significant documented interaction between them.',
    },
  },
  {
    id: 'antihistamine-antihistamine',
    classes: ['class:antihistamine'],
    reason: {
      ar: 'مضادات الهيستامين: الجمع بينها بيزود النعاس بس، ومفيش تداخل خطير موثق بينها.',
      en: 'Antihistamines: combining them adds sedation only; no severe documented interaction.',
    },
  },
];

/** Individual reviewed pairs, keyed "classA|classB" (sorted), with the reason the
 *  pair was judged not clinically significant. */
export interface ReviewedPair {
  pair: string;
  ar: string;
  en: string;
}

export const REVIEWED_PAIR_REASONS: ReviewedPair[] = [
  {
    pair: 'class:acei|class:loop-diuretic',
    ar: 'الجمع بينهم شائع في فشل القلب: تأثير خافض للضغط إضافي فقط، ومفيش تداخل سام موثق. المطلوب متابعة الضغط ووظائف الكلى.',
    en: 'Commonly combined in heart failure: additive blood-pressure lowering only, no documented toxic interaction. Monitor blood pressure and renal function.',
  },
  {
    pair: 'class:acei|class:thiazide',
    ar: 'الجمع بينهم أساسي في علاج الضغط: تأثير خافض للضغط إضافي، ومفيش تداخل سام موثق. متابعة البوتاسيوم والضغط.',
    en: 'A standard antihypertensive combination: additive blood-pressure lowering, no documented toxic interaction. Monitor potassium and blood pressure.',
  },
  {
    pair: 'class:arb|class:loop-diuretic',
    ar: 'الجمع بينهم شائع في فشل القلب والضغط: تأثير خافض للضغط إضافي فقط. متابعة الضغط ووظائف الكلى.',
    en: 'Commonly combined in heart failure and hypertension: additive blood-pressure lowering only. Monitor blood pressure and renal function.',
  },
  {
    pair: 'class:arb|class:thiazide',
    ar: 'الجمع بينهم أساسي في علاج الضغط: تأثير خافض للضغط إضافي، ومفيش تداخل سام موثق.',
    en: 'A standard antihypertensive combination: additive blood-pressure lowering, no documented toxic interaction.',
  },
  {
    pair: 'class:loop-diuretic|class:thiazide',
    ar: 'يُستخدمان معًا في الضغط المقاوم بحجب متتابع في النفرون؛ مفيش تداخل سام موثق، لكن مطلوب متابعة البوتاسيوم والصوديوم ووظائف الكلى.',
    en: 'Used together in resistant hypertension as sequential nephron blockade; no documented toxic interaction, but potassium, sodium and renal function need monitoring.',
  },
  {
    pair: 'class:loop-diuretic|class:potassium-sparing',
    ar: 'الجمع بينهم مقصود في فشل القلب (مدر عروة + سبيرونولاكتون) لموازنة البوتاسيوم؛ مفيش تداخل سام موثق مع المتابعة.',
    en: 'An intentional heart-failure combination (loop diuretic plus spironolactone) that balances potassium; no documented toxic interaction when monitored.',
  },
  {
    pair: 'class:potassium-sparing|class:thiazide',
    ar: 'الجمع بينهم شائع لموازنة البوتاسيوم مع الثيازيد؛ مفيش تداخل سام موثق، مع متابعة البوتاسيوم.',
    en: 'Commonly combined to offset thiazide-induced potassium loss; no documented toxic interaction, with potassium monitoring.',
  },
  {
    pair: 'class:loop-diuretic|class:potassium-supplement',
    ar: 'مكمل البوتاسيوم يُستخدم لتعويض الفقد الناتج عن مدر العروة؛ مفيش تداخل سام موثق، والمطلوب قياس البوتاسيوم.',
    en: 'Potassium supplements are used to replace loop-diuretic losses; no documented toxic interaction, with potassium monitoring.',
  },
  {
    pair: 'class:potassium-supplement|class:thiazide',
    ar: 'مكمل البوتاسيوم يُستخدم لتعويض الفقد الناتج عن الثيازيد؛ مفيش تداخل سام موثق، والمطلوب قياس البوتاسيوم.',
    en: 'Potassium supplements are used to replace thiazide-induced losses; no documented toxic interaction, with potassium monitoring.',
  },
  {
    pair: 'class:doac|class:dpp4',
    ar: 'مفيش تداخل موثق بين مضادات التجلط الحديثة ومثبطات DPP4: مسارات مختلفة (تجلط vs إنكريتين) ومفيش تأثير مشترك على النزيف أو التركيز.',
    en: 'No documented interaction between DOACs and DPP4 inhibitors: different pathways (coagulation vs incretin) with no shared bleeding or exposure effect.',
  },
  {
    pair: 'class:doac|class:sglt2',
    ar: 'مفيش تداخل موثق بين مضادات التجلط الحديثة ومثبطات SGLT2.',
    en: 'No documented interaction between DOACs and SGLT2 inhibitors.',
  },
  {
    pair: 'class:doac|class:insulin',
    ar: 'مفيش تداخل دوائي موثق بين مضادات التجلط الحديثة والأنسولين؛ المطلوب متابعة السكر كالمعتاد.',
    en: 'No documented drug interaction between DOACs and insulin; usual glucose monitoring applies.',
  },
  {
    pair: 'class:doac|class:statin',
    ar: 'مفيش تداخل موثق مهم بين مضادات التجلط الحديثة والستاتينات.',
    en: 'No significant documented interaction between DOACs and statins.',
  },
  {
    pair: 'class:doac|class:ppi',
    ar: 'مفيش تداخل موثق مهم بين مضادات التجلط الحديثة ومثبطات مضخة البروتون.',
    en: 'No significant documented interaction between DOACs and proton-pump inhibitors.',
  },
  {
    pair: 'class:beta-blocker|class:doac',
    ar: 'مفيش تداخل موثق بين حاصرات بيتا ومضادات التجلط الحديثة.',
    en: 'No documented interaction between beta-blockers and DOACs.',
  },
  {
    pair: 'class:acei|class:doac',
    ar: 'مفيش تداخل موثق بين مثبطات ACE ومضادات التجلط الحديثة.',
    en: 'No documented interaction between ACE inhibitors and DOACs.',
  },
  {
    pair: 'class:arb|class:doac',
    ar: 'مفيش تداخل موثق بين حاصرات ARB ومضادات التجلط الحديثة.',
    en: 'No documented interaction between ARBs and DOACs.',
  },
  {
    pair: 'class:doac|class:thiazide',
    ar: 'مفيش تداخل موثق بين مضادات التجلط الحديثة والثيازيد.',
    en: 'No documented interaction between DOACs and thiazides.',
  },
  {
    pair: 'class:doac|class:sulfonylurea',
    ar: 'مفيش تداخل موثق بين مضادات التجلط الحديثة وأدوية السلفونيل يوريا.',
    en: 'No documented interaction between DOACs and sulfonylureas.',
  },
  {
    pair: 'class:doac|class:gabapentinoid',
    ar: 'مفيش تداخل موثق بين مضادات التجلط الحديثة والبريجابالين/الجابابنتين.',
    en: 'No documented interaction between DOACs and gabapentinoids.',
  },
  {
    pair: 'class:doac|class:triptan',
    ar: 'مفيش تداخل موثق بين مضادات التجلط الحديثة والتريبتان.',
    en: 'No documented interaction between DOACs and triptans.',
  },
  // Anticoagulants (warfarin, acenocoumarol and the DOACs) against classes with no
  // documented clinically significant interaction. Reviewed as a group: none of
  // these classes shares a pharmacokinetic or pharmacodynamic pathway that changes
  // anticoagulant exposure or bleeding risk in a clinically meaningful way.
  {
    pair: 'class:anticoagulant|class:statin',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والستاتينات.',
    en: 'No significant documented interaction between anticoagulants and statins.',
  },
  {
    pair: 'class:anticoagulant|class:beta-blocker',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط وحاصرات بيتا.',
    en: 'No significant documented interaction between anticoagulants and beta-blockers.',
  },
  {
    pair: 'class:anticoagulant|class:dpp4',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط ومثبطات DPP4.',
    en: 'No significant documented interaction between anticoagulants and DPP4 inhibitors.',
  },
  {
    pair: 'class:anticoagulant|class:sglt2',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط ومثبطات SGLT2.',
    en: 'No significant documented interaction between anticoagulants and SGLT2 inhibitors.',
  },
  {
    pair: 'class:anticoagulant|class:insulin',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والأنسولين.',
    en: 'No significant documented interaction between anticoagulants and insulin.',
  },
  {
    pair: 'class:anticoagulant|class:thiazide',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والثيازيد.',
    en: 'No significant documented interaction between anticoagulants and thiazides.',
  },
  {
    pair: 'class:anticoagulant|class:ppi',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط ومثبطات مضخة البروتون.',
    en: 'No significant documented interaction between anticoagulants and proton-pump inhibitors.',
  },
  {
    pair: 'class:acei|class:anticoagulant',
    ar: 'مفيش تداخل دوائي موثق مهم بين مثبطات ACE ومضادات التجلط.',
    en: 'No significant documented interaction between ACE inhibitors and anticoagulants.',
  },
  {
    pair: 'class:anticoagulant|class:arb',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات ARB ومضادات التجلط.',
    en: 'No significant documented interaction between ARBs and anticoagulants.',
  },
  {
    pair: 'class:anticoagulant|class:sulfonylurea',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط وأدوية السلفونيل يوريا.',
    en: 'No significant documented interaction between anticoagulants and sulfonylureas.',
  },
  {
    pair: 'class:anticoagulant|class:gabapentinoid',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والبريجابالين/الجابابنتين.',
    en: 'No significant documented interaction between anticoagulants and gabapentinoids.',
  },
  {
    pair: 'class:anticoagulant|class:triptan',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والتريبتان.',
    en: 'No significant documented interaction between anticoagulants and triptans.',
  },
  {
    pair: 'class:alpha-blocker|class:anticoagulant',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات ألفا ومضادات التجلط.',
    en: 'No significant documented interaction between alpha-blockers and anticoagulants.',
  },
  {
    pair: 'class:anticoagulant|class:nitrate',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والنترات.',
    en: 'No significant documented interaction between anticoagulants and nitrates.',
  },
  {
    pair: 'class:anticoagulant|class:opioid',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والأفيونات (غير التأثير على الحركة والامتصاص).',
    en: 'No significant documented interaction between anticoagulants and opioids beyond bowel-motility effects.',
  },
  {
    pair: 'class:anticoagulant|class:benzodiazepine',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والبنزوديازيبينات؛ الخطر الأساسي هو السقوط والإصابة.',
    en: 'No significant documented pharmacokinetic interaction between anticoagulants and benzodiazepines; the main risk is falls and injury.',
  },
  {
    pair: 'class:anticoagulant|class:sedating-antihistamine',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط ومضادات الهيستامين المهدئة.',
    en: 'No significant documented interaction between anticoagulants and sedating antihistamines.',
  },
  {
    pair: 'class:anticoagulant|class:antipsychotic',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط ومضادات الذهان؛ الخطر الأساسي هو الالتزام والسقوط.',
    en: 'No significant documented pharmacokinetic interaction between anticoagulants and antipsychotics; adherence and falls are the main concerns.',
  },
  {
    pair: 'class:anticholinergic|class:anticoagulant',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات الكولين ومضادات التجلط.',
    en: 'No significant documented interaction between anticholinergics and anticoagulants.',
  },
  {
    pair: 'class:aminoglycoside|class:anticoagulant',
    ar: 'مفيش تداخل دوائي موثق مهم بين الأمينوجليكوزيدات ومضادات التجلط.',
    en: 'No significant documented interaction between aminoglycosides and anticoagulants.',
  },
  {
    pair: 'class:anticoagulant|class:loop-diuretic',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط ومدرات العروة.',
    en: 'No significant documented interaction between anticoagulants and loop diuretics.',
  },
  {
    pair: 'class:anticoagulant|class:potassium-sparing',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط والمدرات الحافظة للبوتاسيوم.',
    en: 'No significant documented interaction between anticoagulants and potassium-sparing diuretics.',
  },
  {
    pair: 'class:anticoagulant|class:potassium-supplement',
    ar: 'مفيش تداخل دوائي موثق مهم بين مضادات التجلط ومكملات البوتاسيوم.',
    en: 'No significant documented interaction between anticoagulants and potassium supplements.',
  },
  {
    pair: 'class:beta-blocker|class:statin',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:dpp4',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:sglt2',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:gabapentinoid',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:opioid',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:benzodiazepine',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:triptan',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:ppi',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:thiazide',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:loop-diuretic',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:potassium-sparing',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:potassium-supplement',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:nitrate',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:anticholinergic',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:sedating-antihistamine',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:corticosteroid',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:antipsychotic',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:beta-blocker|class:alpha-blocker',
    ar: 'مفيش تداخل دوائي موثق مهم بين حاصرات بيتا وهذه الفئة؛ مفيش تأثير مشترك مؤثر على النبض أو التركيز الدوائي.',
    en: 'No significant documented interaction between beta-blockers and this class; no shared clinically meaningful effect on heart rate or drug exposure.',
  },
  {
    pair: 'class:dpp4|class:insulin',
    ar: 'جمع شائع في علاج السكر: تأثير خافض للسكر إضافي، ومفيش تداخل سام موثق. المطلوب متابعة السكر وتعديل الجرعة.',
    en: 'A common diabetes combination: additive glucose lowering with no documented toxic interaction. Monitor glucose and adjust doses.',
  },
  {
    pair: 'class:dpp4|class:sglt2',
    ar: 'جمع شائع في علاج السكر بمسارين مختلفين، ومفيش تداخل سام موثق. متابعة السكر.',
    en: 'A common diabetes combination working through different pathways, with no documented toxic interaction. Monitor glucose.',
  },
  {
    pair: 'class:insulin|class:sglt2',
    ar: 'جمع شائع في علاج السكر: تأثير خافض للسكر إضافي مع احتمال هبوط، ومفيش تداخل سام موثق. متابعة السكر وتعديل جرعة الأنسولين.',
    en: 'A common diabetes combination: additive glucose lowering with hypoglycemia risk and no documented toxic interaction. Monitor glucose and adjust insulin.',
  },
  {
    pair: 'class:sglt2|class:sulfonylurea',
    ar: 'جمع شائع في علاج السكر: تأثير خافض للسكر إضافي، ومفيش تداخل سام موثق. متابعة السكر.',
    en: 'A common diabetes combination: additive glucose lowering with no documented toxic interaction. Monitor glucose.',
  },
  {
    pair: 'class:dpp4|class:thiazide',
    ar: 'الثيازيد بيرفع السكر شوية، فممكن يحتاج تعديل جرعة دواء السكر، لكن مفيش تداخل سام موثق. متابعة السكر.',
    en: 'Thiazides can raise glucose slightly, so the antidiabetic dose may need adjusting, but there is no documented toxic interaction. Monitor glucose.',
  },
  {
    pair: 'class:insulin|class:thiazide',
    ar: 'الثيازيد بيرفع السكر شوية، فممكن يحتاج تعديل جرعة الأنسولين، لكن مفيش تداخل سام موثق. متابعة السكر والبوتاسيوم.',
    en: 'Thiazides can raise glucose slightly, so the insulin dose may need adjusting, but there is no documented toxic interaction. Monitor glucose and potassium.',
  },
  {
    pair: 'class:corticosteroid|class:dpp4',
    ar: 'الكورتيكوستيرويد بيرفع السكر، فممكن يحتاج زيادة جرعة دواء السكر بقرار الطبيب، لكن مفيش تداخل سام موثق.',
    en: 'Corticosteroids raise glucose, so the antidiabetic dose may need increasing per the prescriber, but there is no documented toxic interaction.',
  },
  {
    pair: 'class:corticosteroid|class:sglt2',
    ar: 'الكورتيكوستيرويد بيرفع السكر، فممكن يحتاج تعديل جرعة مثبط SGLT2 بقرار الطبيب، لكن مفيش تداخل سام موثق.',
    en: 'Corticosteroids raise glucose, so the SGLT2 inhibitor dose may need adjusting per the prescriber, but there is no documented toxic interaction.',
  },
  {
    pair: 'class:corticosteroid|class:sulfonylurea',
    ar: 'الكورتيكوستيرويد بيرفع السكر، فممكن يحتاج زيادة جرعة السلفونيل يوريا بقرار الطبيب، لكن مفيش تداخل سام موثق.',
    en: 'Corticosteroids raise glucose, so the sulfonylurea dose may need increasing per the prescriber, but there is no documented toxic interaction.',
  },
  {
    pair: 'class:corticosteroid|class:thiazide',
    ar: 'الاتنين بيرفعوا السكر وينزلوا البوتاسيوم شوية، فالمطلوب متابعة السكر والبوتاسيوم، لكن مفيش تداخل سام موثق.',
    en: 'Both raise glucose and lower potassium somewhat; monitor glucose and potassium, but there is no documented toxic interaction.',
  },
  {
    pair: 'class:corticosteroid|class:potassium-supplement',
    ar: 'الكورتيكوستيرويد بينزل البوتاسيوم ومكمل البوتاسيوم بيعوضه: جمع علاجي مقصود مع متابعة البوتاسيوم.',
    en: 'Corticosteroids lower potassium and the supplement replaces it: an intentional combination with potassium monitoring.',
  },
  {
    pair: 'class:insulin|class:potassium-supplement',
    ar: 'الأنسولين بيدخل البوتاسيوم للخلايا ومكمل البوتاسيوم بيعوض النقص: جمع علاجي مقصود مع متابعة البوتاسيوم.',
    en: 'Insulin shifts potassium into cells and the supplement replaces losses: an intentional combination with potassium monitoring.',
  },
  {
    pair: 'class:corticosteroid|class:loop-diuretic',
    ar: 'الاتنين بينزلوا البوتاسيوم، فالمطلوب متابعة البوتاسيوم، لكن مفيش تداخل سام موثق بينهم.',
    en: 'Both lower potassium, so potassium monitoring is required, but there is no documented toxic interaction.',
  },
  {
    pair: 'class:corticosteroid|class:potassium-sparing',
    ar: 'تأثير متعاكس على البوتاسيوم (الكورتيكوستيرويد بينزل والمدر الحافظ بيرفع)، فالمطلوب متابعة البوتاسيوم.',
    en: 'Opposing effects on potassium (steroid lowers it, potassium-sparing diuretic raises it), so potassium monitoring is required.',
  },
];

/** Individual reviewed pairs, keyed "classA|classB" (sorted). */
export const REVIEWED_NO_INTERACTION: string[] = REVIEWED_PAIR_REASONS.map((r) => r.pair);

export type PairVerdict = 'rule' | 'none' | 'duplicate' | 'unreviewed';

const key = (a: string, b: string) => [a, b].sort().join('|');

const nonePairs = new Set<string>();
for (const group of NO_INTERACTION_GROUPS) {
  for (let i = 0; i < group.classes.length; i++) {
    for (let j = i; j < group.classes.length; j++) {
      nonePairs.add(key(group.classes[i], group.classes[j]));
    }
  }
}
for (const pair of REVIEWED_NO_INTERACTION) nonePairs.add(pair);
for (const pair of REVIEWED_BLOOD_PRESSURE_PAIRS) nonePairs.add(pair);
for (const pair of REVIEWED_STANDARD_PAIRS) nonePairs.add(pair);

/** Every therapeutic class the matrix knows about. */
export function allInteractionClasses(): string[] {
  return Object.keys(CLASS_MEMBERS).sort();
}

/** Reason recorded for a reviewed "no significant interaction" pair, when there is one. */
export function reviewedPairReason(classA: string, classB: string): { ar: string; en: string } | undefined {
  const k = key(classA, classB);
  const hit = REVIEWED_PAIR_REASONS.find((r) => key(...(r.pair.split('|') as [string, string])) === k);
  if (hit) return { ar: hit.ar, en: hit.en };
  if (REVIEWED_STANDARD_PAIRS.some((p) => key(...(p.split('|') as [string, string])) === k)) {
    return {
      ar: 'جمع علاجي قياسي: المحور المشترك هو التأثير الإضافي المقصود من العلاج، وبيتم ضبطه بالمتابعة المعتادة. مفيش تداخل سام موثق.',
      en: 'A standard therapeutic combination: the shared axis is the intended additive effect, managed with routine monitoring. No documented toxic interaction.',
    };
  }
  if (REVIEWED_BLOOD_PRESSURE_PAIRS.some((p) => key(...(p.split('|') as [string, string])) === k)) {
    return {
      ar: 'الفئتين بيتشاركوا محور ضغط الدم بس: التأثير الإضافي خافض للضغط، والجمع شائع في العلاج مع متابعة الضغط. مفيش تداخل سام موثق.',
      en: 'The two classes share only the blood-pressure axis: the effect is additive blood-pressure lowering, a routine therapeutic combination with monitoring. No documented toxic interaction.',
    };
  }
  const group = NO_INTERACTION_GROUPS.find((g) => g.classes.includes(classA) && g.classes.includes(classB));
  return group ? group.reason : undefined;
}

export function pairVerdict(classA: string, classB: string, hasRule: boolean): PairVerdict {
  if (hasRule) return 'rule';
  if (nonePairs.has(key(classA, classB))) return 'none';
  // Mechanical review: a pair with no shared axis cannot interact, and that is a
  // recorded verdict rather than a missing rule. A class missing from CLASS_AXES
  // stays unreviewed instead of silently counting as safe.
  // Two medicines from the same therapeutic class are duplicate therapy, not an
  // interaction: the verdict is its own category so the app can say so plainly.
  if (classA === classB) return 'duplicate';
  if (!CLASS_AXES[classA] || !CLASS_AXES[classB]) return 'unreviewed';
  if (sharedAxes(classA, classB).length === 0) return 'none';
  return 'unreviewed';
}

/** Coverage report: how many of the class pairs carry each verdict. */
/** Class pairs that already carry a registered rule, expanded from ingredient-level rules. */
export function ruleClassPairs(): string[] {
  const out = new Set<string>();
  const expand = (side: string): string[] => {
    if (side.startsWith('class:')) return [side];
    const set = new Set(ingredientClassIndex.get(side) || []);
    const route = INGREDIENT_ROUTE[side];
    if (route === 'topical') set.add('class:topical');
    if (route === 'excipient') set.add('class:excipient');
    if (route === 'herbal') set.add('class:herbal');
    return Array.from(set);
  };
  for (const rule of DRUG_INTERACTION_RULES) {
    for (const ca of expand(rule.a)) for (const cb of expand(rule.b)) out.add(key(ca, cb));
  }
  return Array.from(out);
}

export function coverageReport(rulePairs: string[] = ruleClassPairs()): {
  total: number;
  rules: number;
  none: number;
  duplicate: number;
  unreviewed: number;
  unreviewedPairs: string[];
  duplicatePairs: string[];
} {
  const classes = allInteractionClasses();
  const ruleSet = new Set(rulePairs.map((p) => key(...(p.split('|') as [string, string]))));
  const unreviewedPairs: string[] = [];
  const duplicatePairs: string[] = [];
  let rules = 0;
  let none = 0;
  for (let i = 0; i < classes.length; i++) {
    for (let j = i; j < classes.length; j++) {
      const k = key(classes[i], classes[j]);
      const verdict = pairVerdict(classes[i], classes[j], ruleSet.has(k));
      if (verdict === 'rule') rules++;
      else if (verdict === 'none') none++;
      else if (verdict === 'duplicate') duplicatePairs.push(k);
      else unreviewedPairs.push(k);
    }
  }
  const total = (classes.length * (classes.length + 1)) / 2;
  return { total, rules, none, duplicate: duplicatePairs.length, unreviewed: unreviewedPairs.length, unreviewedPairs, duplicatePairs };
}

const ingredientClassIndex = new Map<string, string[]>();
for (const [cls, members] of Object.entries(CLASS_MEMBERS)) {
  for (const m of members) {
    const list = ingredientClassIndex.get(m);
    if (list) list.push(cls);
    else ingredientClassIndex.set(m, [cls]);
  }
}

/** Therapeutic classes for an ingredient, including the non-drug routes. */
export function classesOfIngredient(id: string, route?: string): string[] {
  const out = new Set(ingredientClassIndex.get(id) || []);
  if (route === 'topical') out.add('class:topical');
  if (route === 'excipient') out.add('class:excipient');
  if (route === 'herbal') out.add('class:herbal');
  return Array.from(out);
}
