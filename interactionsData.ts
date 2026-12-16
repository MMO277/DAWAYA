/**
 * Interaction data facade.
 *
 * The documented active-ingredient pair rules (thousands) are split across
 * `interactionsRulesShard1..12.ts`, each emitted as its own chunk (see
 * `vite.config.ts` manualChunks), so they download in parallel, cache
 * independently, and a future batch only invalidates its own shard instead
 * of one multi-MB file. Core types/sources/targets live in
 * `interactionsCore.ts`. Public API is unchanged for existing importers.
 * A pair with no documented rule is unknown/incomplete — never "safe".
 */
import {
 ActiveIngredientInteractionRule,
 AMINOGLYCOSIDE_IDS,
 ANTIMICROBIAL_IDS,
 INTERACTION_SOURCES,
 MACROLIDE_IDS,
 NITROIMIDAZOLE_IDS,
 PENICILLIN_IDS,
 QUINOLONE_IDS,
 RULES,
 TETRACYCLINE_IDS,
 expandIngredientTokens,
 resolveTargetId,
} from './interactionsCore';
import { INTERACTION_RULES_SHARD_1 } from './interactionsRulesShard1';
import { INTERACTION_RULES_SHARD_2 } from './interactionsRulesShard2';
import { INTERACTION_RULES_SHARD_3 } from './interactionsRulesShard3';
import { INTERACTION_RULES_SHARD_4 } from './interactionsRulesShard4';
import { INTERACTION_RULES_SHARD_5 } from './interactionsRulesShard5';
import { INTERACTION_RULES_SHARD_6 } from './interactionsRulesShard6';
import { INTERACTION_RULES_SHARD_7 } from './interactionsRulesShard7';
import { INTERACTION_RULES_SHARD_8 } from './interactionsRulesShard8';
import { INTERACTION_RULES_SHARD_9 } from './interactionsRulesShard9';
import { INTERACTION_RULES_SHARD_10 } from './interactionsRulesShard10';
import { INTERACTION_RULES_SHARD_11 } from './interactionsRulesShard11';
import { INTERACTION_RULES_SHARD_12 } from './interactionsRulesShard12';
import { INTERACTION_RULES_SHARD_13 } from './interactionsRulesShard13';
import { INTERACTION_RULES_SHARD_14 } from './interactionsRulesShard14';
import { INTERACTION_RULES_SHARD_15 } from './interactionsRulesShard15';
import { INTERACTION_RULES_SHARD_16 } from './interactionsRulesShard16';
import { INTERACTION_RULES_SHARD_17 } from './interactionsRulesShard17';
import { INTERACTION_RULES_SHARD_18 } from './interactionsRulesShard18';
import { INTERACTION_RULES_SHARD_19 } from './interactionsRulesShard19';
import { INTERACTION_RULES_SHARD_20 } from './interactionsRulesShard20';
import { INTERACTION_RULES_SHARD_21 } from './interactionsRulesShard21';
import { INTERACTION_RULES_SHARD_22 } from './interactionsRulesShard22';
import { INTERACTION_RULES_SHARD_23 } from './interactionsRulesShard23';
import { INTERACTION_RULES_SHARD_24 } from './interactionsRulesShard24';
import { INTERACTION_RULES_SHARD_25 } from './interactionsRulesShard25';
import { INTERACTION_RULES_SHARD_26 } from './interactionsRulesShard26';
import { INTERACTION_RULES_SHARD_27 } from './interactionsRulesShard27';
import { INTERACTION_RULES_SHARD_28 } from './interactionsRulesShard28';
import { INTERACTION_RULES_SHARD_29 } from './interactionsRulesShard29';
import { INTERACTION_RULES_SHARD_30 } from './interactionsRulesShard30';
import { INTERACTION_RULES_SHARD_31 } from './interactionsRulesShard31';
import { INTERACTION_RULES_SHARD_32 } from './interactionsRulesShard32';
import { INTERACTION_RULES_SHARD_33 } from './interactionsRulesShard33';
import { INTERACTION_RULES_SHARD_34 } from './interactionsRulesShard34';
import { INTERACTION_RULES_SHARD_35 } from './interactionsRulesShard35';
import { INTERACTION_RULES_SHARD_36 } from './interactionsRulesShard36';
import { INTERACTION_RULES_SHARD_37 } from './interactionsRulesShard37';
import { INTERACTION_RULES_SHARD_38 } from './interactionsRulesShard38';
import { INTERACTION_RULES_SHARD_39 } from './interactionsRulesShard39';
import { INTERACTION_RULES_SHARD_40 } from './interactionsRulesShard40';
import { INTERACTION_RULES_SHARD_41 } from './interactionsRulesShard41';
import { INTERACTION_RULES_SHARD_42 } from './interactionsRulesShard42';
import { INTERACTION_RULES_SHARD_43 } from './interactionsRulesShard43';
import { INTERACTION_RULES_SHARD_44 } from './interactionsRulesShard44';
import { INTERACTION_RULES_SHARD_45 } from './interactionsRulesShard45';
import { INTERACTION_RULES_SHARD_46 } from './interactionsRulesShard46';
import { INTERACTION_RULES_SHARD_47 } from './interactionsRulesShard47';
import { INTERACTION_RULES_SHARD_48 } from './interactionsRulesShard48';
import { INTERACTION_RULES_SHARD_49 } from './interactionsRulesShard49';
import { INTERACTION_RULES_SHARD_50 } from './interactionsRulesShard50';
import { INTERACTION_RULES_SHARD_51 } from './interactionsRulesShard51';
import { INTERACTION_RULES_SHARD_52 } from './interactionsRulesShard52';
import { INTERACTION_RULES_SHARD_53 } from './interactionsRulesShard53';
import { INTERACTION_RULES_SHARD_54 } from './interactionsRulesShard54';
import { INTERACTION_RULES_SHARD_55 } from './interactionsRulesShard55';
import { INTERACTION_RULES_SHARD_56 } from './interactionsRulesShard56';
import { INTERACTION_RULES_SHARD_57 } from './interactionsRulesShard57';
import { INTERACTION_RULES_SHARD_58 } from './interactionsRulesShard58';
import { INTERACTION_RULES_SHARD_59 } from './interactionsRulesShard59';
import { INTERACTION_RULES_SHARD_60 } from './interactionsRulesShard60';
import { INTERACTION_RULES_SHARD_61 } from './interactionsRulesShard61';
import { INTERACTION_RULES_SHARD_62 } from './interactionsRulesShard62';
import { INTERACTION_RULES_SHARD_63 } from './interactionsRulesShard63';
import { INTERACTION_RULES_SHARD_64 } from './interactionsRulesShard64';
import { INTERACTION_RULES_SHARD_65 } from './interactionsRulesShard65';
import { INTERACTION_RULES_SHARD_66 } from './interactionsRulesShard66';
import { INTERACTION_RULES_SHARD_67 } from './interactionsRulesShard67';
import { INTERACTION_RULES_SHARD_68 } from './interactionsRulesShard68';

export * from './interactionsCore';

/**
 * Documented active-ingredient pair rules beyond the antibiotic-centric
 * rules above. Each rule names the active ingredients/classes, the clinical
 * effect, and its source. Absence of a rule means the pair is unverified
 * (incomplete check), never proven safe.
 */
export const ACTIVE_INGREDIENT_INTERACTION_RULES: ActiveIngredientInteractionRule[] = [
 ...INTERACTION_RULES_SHARD_1,
 ...INTERACTION_RULES_SHARD_2,
 ...INTERACTION_RULES_SHARD_3,
 ...INTERACTION_RULES_SHARD_4,
 ...INTERACTION_RULES_SHARD_5,
 ...INTERACTION_RULES_SHARD_6,
 ...INTERACTION_RULES_SHARD_7,
 ...INTERACTION_RULES_SHARD_8,
 ...INTERACTION_RULES_SHARD_9,
 ...INTERACTION_RULES_SHARD_10,
 ...INTERACTION_RULES_SHARD_11,
 ...INTERACTION_RULES_SHARD_12,
 ...INTERACTION_RULES_SHARD_13,
 ...INTERACTION_RULES_SHARD_14,
 ...INTERACTION_RULES_SHARD_15,
 ...INTERACTION_RULES_SHARD_16,
 ...INTERACTION_RULES_SHARD_17,
 ...INTERACTION_RULES_SHARD_18,
 ...INTERACTION_RULES_SHARD_19,
 ...INTERACTION_RULES_SHARD_20,
 ...INTERACTION_RULES_SHARD_21,
 ...INTERACTION_RULES_SHARD_22,
 ...INTERACTION_RULES_SHARD_23,
 ...INTERACTION_RULES_SHARD_24,
 ...INTERACTION_RULES_SHARD_25,
 ...INTERACTION_RULES_SHARD_26,
 ...INTERACTION_RULES_SHARD_27,
 ...INTERACTION_RULES_SHARD_28,
 ...INTERACTION_RULES_SHARD_29,
 ...INTERACTION_RULES_SHARD_30,
 ...INTERACTION_RULES_SHARD_31,
 ...INTERACTION_RULES_SHARD_32,
 ...INTERACTION_RULES_SHARD_33,
 ...INTERACTION_RULES_SHARD_34,
 ...INTERACTION_RULES_SHARD_35,
 ...INTERACTION_RULES_SHARD_36,
 ...INTERACTION_RULES_SHARD_37,
 ...INTERACTION_RULES_SHARD_38,
 ...INTERACTION_RULES_SHARD_39,
 ...INTERACTION_RULES_SHARD_40,
 ...INTERACTION_RULES_SHARD_41,
 ...INTERACTION_RULES_SHARD_42,
 ...INTERACTION_RULES_SHARD_43,
 ...INTERACTION_RULES_SHARD_44,
 ...INTERACTION_RULES_SHARD_45,
 ...INTERACTION_RULES_SHARD_46,
 ...INTERACTION_RULES_SHARD_47,
 ...INTERACTION_RULES_SHARD_48,
 ...INTERACTION_RULES_SHARD_49,
 ...INTERACTION_RULES_SHARD_50,
 ...INTERACTION_RULES_SHARD_51,
 ...INTERACTION_RULES_SHARD_52,
 ...INTERACTION_RULES_SHARD_53,
 ...INTERACTION_RULES_SHARD_54,
 ...INTERACTION_RULES_SHARD_55,
 ...INTERACTION_RULES_SHARD_56,
 ...INTERACTION_RULES_SHARD_57,
 ...INTERACTION_RULES_SHARD_58,
 ...INTERACTION_RULES_SHARD_59,
 ...INTERACTION_RULES_SHARD_60,
 ...INTERACTION_RULES_SHARD_61,
 ...INTERACTION_RULES_SHARD_62,
 ...INTERACTION_RULES_SHARD_63,
 ...INTERACTION_RULES_SHARD_64,
 ...INTERACTION_RULES_SHARD_65,
 ...INTERACTION_RULES_SHARD_66,
 ...INTERACTION_RULES_SHARD_67,
 ...INTERACTION_RULES_SHARD_68,
];

/** Token -> rules index, built once, so pair lookup does not scan every rule. */
const RULES_BY_TOKEN: Map<string, ActiveIngredientInteractionRule[]> = (() => {
 const map = new Map<string, ActiveIngredientInteractionRule[]>();
 for (const rule of ACTIVE_INGREDIENT_INTERACTION_RULES) {
 for (const token of [...rule.ingredientsA, ...rule.ingredientsB]) {
 const list = map.get(token);
 if (list) list.push(rule);
 else map.set(token, [rule]);
 }
 }
 return map;
})();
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
 const candidates = new Set<ActiveIngredientInteractionRule>();
 for (const token of [...tokensA, ...tokensB]) {
 for (const rule of RULES_BY_TOKEN.get(token) || []) candidates.add(rule);
 }
 return [...candidates].find((rule) => {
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
