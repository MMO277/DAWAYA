import { glyphName } from './medicalGlyph';
import Icon from './Icon';
import { SafeInjectionSyringeGuardCard } from './egyptianClinicalInnovations';
import { SmartNativeSelect } from './SmartChoiceSelect';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from './i18n';
import { useApproved } from './medicinesApi';
import { pick } from './types';
import {
 TARGETS,
 COMMON_QUICK_CHECKS,
 InteractionRule,
 Severity,
 findInteractionRule,
 INTERACTION_SOURCES,
} from './interactionsData';
import { evaluateMedicationSafety } from './medicationSafetyEngine';
import { useSyncedHealthProfile } from './allergyData';
import { searchDawayaIndex, useDawayaDrugDatabase, __debugQueryExpansion } from './dawayaDrugDatabaseService';
import { brandAliasIngredient } from './ingredientArabic';

export default function Interactions() {
 const { lang } = useLang();
 const isAr = lang === 'ar';
 const { items } = useApproved();
 const meds = items ?? [];
 const { profile } = useSyncedHealthProfile();
 const { indexItems, totalCount } = useDawayaDrugDatabase();

 const [selectedMed, setSelectedMed] = useState('ciprofloxacin');
 const [selectedTarget, setSelectedTarget] = useState('dairy');

 // Multi-Drug Duplicate Ingredient & Safety Analyzer across all 26,572 DAWAYA medicines
 const [multiList, setMultiList] = useState<string[]>([]);
 const [multiSearchQ, setMultiSearchQ] = useState('');

 const multiSuggestions = useMemo(() => {
 if (!multiSearchQ.trim() || multiSearchQ.trim().length < 2) return [];
 return searchDawayaIndex(indexItems, { query: multiSearchQ.trim() }, isAr).slice(0, 6);
 }, [indexItems, multiSearchQ, isAr]);

 const multiSafetyReport = useMemo(
 () =>
 evaluateMedicationSafety({
 medications: multiList,
 healthProfile: profile,
 includeProfileActiveMedications: false,
 }),
 [multiList, profile]
 );

 // Acceptance-test hook, only when the page is opened with ?qa=1.
 useEffect(() => {
 if (typeof window === 'undefined') return;
 if (!new URLSearchParams(window.location.search).has('qa')) return;
 (window as unknown as { __lastSafetyReport?: unknown }).__lastSafetyReport = multiSafetyReport;

 }, [multiSafetyReport]);

 // Acceptance-test hook for the search index, kept separate so it always sees
 // the currently loaded catalogue rather than a stale closure.
 useEffect(() => {
 if (typeof window === 'undefined') return;
 if (!new URLSearchParams(window.location.search).has('qa')) return;
 (window as unknown as { __search?: unknown }).__search = (q: string) =>
 searchDawayaIndex(indexItems, { query: q }, isAr).slice(0, 6);
 (window as unknown as { __alias?: unknown }).__alias = (q: string) => __debugQueryExpansion(q);
 (window as unknown as { __indexMeta?: unknown }).__indexMeta = {
 count: indexItems.length,
 withIngredient: indexItems.filter((i) => (i.g || '').trim().length > 0).length,
 };
 }, [indexItems, isAr]);

 const matchedRule: InteractionRule | undefined = findInteractionRule(selectedMed, selectedTarget);
 const currentMedObj = meds.find((m) => m.id === selectedMed);
 const currentTargetObj = TARGETS.find((t) => t.id === selectedTarget);

 const applyQuickCheck = (medId: string, targetId: string) => {
 setSelectedMed(medId);
 setSelectedTarget(targetId);
 };

 const severityBadge = (s: Severity) => {
 switch (s) {
 case 'severe':
 return (
 <span className="sev-badge severe">
 {isAr ? 'مراجعة مهنية عاجلة (Urgent Professional Review)': 'Urgent Professional Review'}
 </span>
 );
 case 'moderate':
 return (
 <span className="sev-badge moderate">
 {isAr ? 'مراجعة عالية الأولوية / حذر (High-Priority / Caution)': 'High-Priority Review / Caution'}
 </span>
 );
 case 'safe':
 return (
 <span className="sev-badge safe">
 {isAr ? 'معلوماتي / آمن وفق المراجع (Informational)': 'Informational / Safe per Reference'}
 </span>
 );
 }
 };

 return (
 <main className="wrap stack">
 <header className="page-head">
 <h1>
 {''}
 {isAr
 ? 'فاحص التداخلات الدوائية وتكرار المادة الفعالة — دوايا'
 : 'DAWAYA Drug Interactions & Duplicate Ingredient Checker'}
 </h1>
 <p className="muted">
 {isAr
 ? `افحص التداخلات الدوائية والغذائية وتكرار المواد الفعالة بين أي أدوية في موسوعة دوايا الشاملة (${totalCount.toLocaleString()}+ دواء مصري ومضاد حيوي).`
 : `Screen for drug-drug interactions, food interactions, and duplicate active ingredients across all ${totalCount.toLocaleString()}+ DAWAYA medicines.`}
 </p>
 </header>

 <SafeInjectionSyringeGuardCard isAr={isAr} />

 {/* NEW: Multi-Medicine Duplicate Ingredient & Interaction Analyzer (All 26,572+ Medicines) */}
 <section className="card highlight-card stack">
 <h2>
 {''}
 {isAr
 ? `فاحص تكرار المادة الفعالة والتعارضات بين عدة أدوية (${totalCount.toLocaleString()}+ دواء)`
 : `Multi-Medicine Duplicate Ingredient & Safety Analyzer (${totalCount.toLocaleString()}+ Medicines)`}
 </h2>
 <p className="small muted"style={{ margin: 0 }}>
 {isAr
 ? 'أضف دواءين أو أكثر (بأسمائها التجارية أو العلمية) ليكتشف محرك الأمان الدوائي المركزي أي تكرار في المادة الفعالة أو تداخل دوائي أو تعارض مع حالتك الصحية:'
 : 'Add two or more medicines by brand or generic name to detect duplicate active ingredients, drug interactions, and health profile warnings:'}
 </p>

 <div className="row wrapRow"style={{ gap: '8px'}}>
 <input
 type="search"
 value={multiSearchQ}
 onChange={(e) => setMultiSearchQ(e.target.value)}
 placeholder={
 isAr
 ? 'ابحث عن دواء لإضافته للفحص...'
 : 'Search a medicine to add to check list (e.g. 1 2 3, Augmentin, Abilify)...'
 }
 style={{ flex: 1, minWidth: '240px'}}
 />
 {multiSearchQ.trim() && (
 <button
 type="button"
 className="btn small"
 onClick={() => {
 setMultiList((prev) => [...prev, multiSearchQ.trim()]);
 setMultiSearchQ('');
 }}
 >
 {isAr ? 'إضافة للفحص': 'Add'}
 </button>
 )}
 </div>

 {multiSuggestions.length > 0 && (
 <div className="chips">
 {multiSuggestions.map((s) => (
 <button
 key={s.i}
 type="button"
 className="chip"
 onClick={() => {
 if (!multiList.includes(s.i)) {
 setMultiList((prev) => [...prev, s.i]);
 }
 setMultiSearchQ('');
 }}
 >
 {isAr ? s.a : s.n} ({s.g || s.i})
 </button>
 ))}
 </div>
 )}

 {/* Selected Medications Chips */}
 <div className="chips">
 {multiSafetyReport.resolvedMedications.map((rm, idx) => (
 <span
 key={`${rm.inputKey}-${idx}`}
 className="badge"
 style={{
 padding: '6px 12px',
 display: 'inline-flex',
 alignItems: 'center',
 gap: '8px',
 background: 'var(--tint)',
 color: 'var(--ink)',
 }}
 >
 <span>
 <b>{pick(rm.displayName, lang)}</b> ({rm.componentsDisplayText.join('+ ') || rm.rawInput})
 </span>
 <button
 type="button"
 onClick={() => setMultiList((prev) => prev.filter((_, i) => i !== idx))}
 style={{
 background: 'transparent',
 border: 'none',
 color: '#DC2626',
 cursor: 'pointer',
 fontWeight: 900,
 }}
 aria-label="Remove"
 >
 
 </button>
 </span>
 ))}
 </div>

 {/* Ambiguous name: never pick a similar-looking medicine silently - ask. */}
 {multiSafetyReport.resolvedMedications.map((rm) =>
 rm.nameCandidates && rm.nameCandidates.length > 0 ? (
 <div className="notice"key={`cand-${rm.inputKey}`} style={{ borderInlineStart: '5px solid #D97706'}}>
 <b>
 {isAr
 ? `الاسم «${rm.rawInput}» ممكن يقصد أكتر من دوا — اختر الصح:`
 : `"${rm.rawInput}" could mean more than one medicine — pick the right one:`}
 </b>
 <div className="chips"style={{ marginTop: '6px'}}>
 {rm.nameCandidates.map((cand) => (
 <button
 key={cand.id}
 type="button"
 className="chip"
 onClick={() =>
 setMultiList((prev) => prev.map((v) => (v === rm.rawInput ? cand.id : v)))
 }
 >
 {isAr ? cand.tradeNameAr : cand.tradeNameEn} ({cand.ingredient})
 </button>
 ))}
 </div>
 </div>
 ) : null,
 )}

 {/* Completeness notice: shown whenever any pair or identity could not be verified.
 It never disappears because a different pair produced a finding. */}
 {(multiSafetyReport.completeness.unverifiedInteractionPairs.length > 0 ||
 multiSafetyReport.findings.some((f) => f.type === 'identity_uncertainty')) && (
 <div className="notice"style={{ borderInlineStart: '5px solid #D97706'}}>
 <b>{isAr ? 'الفحص غير مكتمل': 'Incomplete check'}</b>
 <div className="small"style={{ marginTop: '4px'}}>
 {pick(multiSafetyReport.completeness.summaryBanner, lang)}
 </div>
 {multiSafetyReport.completeness.unverifiedInteractionPairs.length > 0 && (
 <ul className="small"style={{ margin: '6px 0 0', paddingInlineStart: '18px'}}>
 {multiSafetyReport.completeness.unverifiedInteractionPairs.map((p) => (
 <li key={p}>{p}</li>
 ))}
 </ul>
 )}
 </div>
 )}

 {/* Duplicate-class notice: two medicines from the same therapeutic class are a
 duplication, not an interaction, and the app says so instead of staying silent. */}
 {(multiSafetyReport.completeness.duplicateClassPairs || []).length > 0 && (
 <div className="notice"style={{ borderInlineStart: '5px solid #B45309'}}>
 <b>{isAr ? 'تكرار علاجي': 'Therapeutic duplication'}</b>
 <div className="small"style={{ marginTop: '4px'}}>
 {isAr
 ? 'الأدوية دي من نفس الفئة الدوائية، فالجمع بينها تكرار علاجي مش تداخل. راجع الطبيب أو الصيدلي قبل ما تاخدهم مع بعض.'
 : 'These medicines belong to the same therapeutic class, so taking them together is duplication rather than an interaction. Check with the prescriber or pharmacist before combining.'}
 </div>
 </div>
 )}

 {/* Known brand with no product in the catalogue: say so instead of showing an
 empty list the user reads as a broken search. */}
 {multiSearchQ.trim().length >= 2 && multiSuggestions.length === 0 && brandAliasIngredient(multiSearchQ) && (
 <div className="notice"style={{ borderInlineStart: '5px solid #D97706'}}>
 <b>{isAr ? 'الدواء ده مش موجود في كتالوج دوايا': 'This medicine is not in the DAWAYA catalogue'}</b>
 <div className="small"style={{ marginTop: '4px'}}>
 {isAr
 ? `الاسم ده معروف كمادة فعالة (${brandAliasIngredient(multiSearchQ)}) لكن مفيش منتج مسجل بيه في الكتالوج. جرّب اسم تجاري تاني أو اكتب المادة الفعالة.`
 : `This name is a known ingredient (${brandAliasIngredient(multiSearchQ)}) but no product is registered under it. Try another trade name or type the active ingredient.`}
 </div>
 </div>
 )}

 {/* Multi-Medicine Safety Engine Findings */}
 {multiSafetyReport.findings.length > 0 ? (
 <div className="stack"style={{ gap: '10px'}}>
 {multiSafetyReport.findings.map((f) => (
 <div
 key={f.id}
 className="card"
 style={{
 borderInlineStart: `5px solid ${
 f.severity === 'urgent'
 ? '#DC2626'
 : f.severity === 'warning'
 ? '#D97706'
 : '#138866'
 }`,
 }}
 >
 <div className="row wrapRow"style={{ justifyContent: 'space-between'}}>
 <b>{pick(f.title, lang)}</b>
 <span className="badge">
 {f.matrixSeverity === 'contraindicated'
 ? isAr
 ? 'منع الاستخدام'
 : 'Do not combine'
 : f.severity === 'urgent'
 ? isAr
 ? 'مراجعة مهنية عاجلة'
 : 'Urgent Professional Review'
 : f.severity === 'warning'
 ? isAr
 ? 'مراجعة عالية الأولوية'
 : 'High-Priority Review'
 : isAr
 ? 'تنبيه حذر'
 : 'Caution'}
 </span>
 </div>
 <p className="small"style={{ margin: '6px 0'}}>{pick(f.reason, lang)}</p>
 <div className="small">
 <b>{isAr ? 'التوجيه الطبي:': 'Next Step:'}</b> {pick(f.nextStep, lang)}
 </div>
 <div className="small muted"style={{ marginTop: '4px'}}>
 <b>{isAr ? 'المصدر:': 'Source:'}</b> {pick(f.source.title, lang)}
 </div>
 </div>
 ))}
 </div>
 ) : (
 multiSafetyReport.resolvedMedications.length >= 2 && (() => {
 const c = multiSafetyReport.completeness;
 const screened = (c.screenedPairsWithoutRule || []).length;
 const nonSystemic = (c.nonSystemicPairs || []).length;
 const duplicates = (c.duplicateClassPairs || []).length;
 // Duplicate-class pairs already have their own notice above; the verdict block
 // must not repeat them as "no known interaction" or as "incomplete".
 if (duplicates > 0 && screened === 0 && nonSystemic === 0 && c.unverifiedInteractionPairs.length === 0) {
 return null;
 }
 // A pair only earns the "no known interaction" wording once it was actually
 // screened or reviewed. If nothing was screened, say the check is incomplete
 // instead of letting an empty run read as a clean bill of health.
 const nothingScreened = c.unverifiedInteractionPairs.length === 0 && screened === 0 && nonSystemic === 0;
 return (
 <div
 className="notice"
 style={{ borderInlineStart: `5px solid ${nothingScreened || c.unverifiedInteractionPairs.length > 0 ? '#D97706': '#0F766E'}` }}
 >
 <b>{nothingScreened || c.unverifiedInteractionPairs.length > 0
 ? (isAr ? 'الفحص غير مكتمل': 'Incomplete check')
 : (isAr ? 'مفيش تعارض معروف': 'No known interaction')}</b>
 <div className="small"style={{ marginTop: '4px'}}>
 {nothingScreened
 ? (isAr
 ? 'الزوج ده لسه مش متغطي في قاعدة القواعد بتاعتنا، فمش بنقدر نقول مفيش تعارض. اعرضه على الصيدلي أو الطبيب.'
 : 'This pair is not covered by our rule set yet, so no verdict can be given. Have it reviewed by a pharmacist or physician.')
 : pick(c.summaryBanner, lang)}
 </div>
 </div>
 );
 })()
 )}
 </section>

 {/* Quick check chips */}
 <section className="card stack">
 <h2> {isAr ? 'فحص سريع لأشهر التداخلات الشائعة:': 'Common Quick Checks:'}</h2>
 <div className="chips">
 {COMMON_QUICK_CHECKS.map((c, i) => (
 <button
 key={i}
 type="button"
 className={`chip ${selectedMed === c.antibioticId && selectedTarget === c.targetId ? 'active-chip': ''}`}
 onClick={() => applyQuickCheck(c.antibioticId, c.targetId)}
 >
 {pick(c.label, lang)}
 </button>
 ))}
 </div>
 </section>

 {/* Selection card */}
 <section className="card stack">
 <h2> {isAr ? 'فاحص التداخلات الثنائية مع الأطعمة والمكملات والأدوية:': 'Pairwise Drug & Food Interaction Checker:'}</h2>
 <div className="check-grid">
 <div className="field-group">
 <label>
 <b>1. {isAr ? 'الدواء الأساسي:': 'Primary Medication:'}</b>
 </label>
 <SmartNativeSelect
 className="select-input"
 value={selectedMed}
 onChange={(e) => setSelectedMed(e.target.value)}
 aria-label="Select Medication"
 >
 {meds.map((m) => (
 <option key={m.id} value={m.id}>
 {pick(m.genericName, lang)} ({m.id})
 </option>
 ))}
 </SmartNativeSelect>
 </div>

 <div className="field-group">
 <label>
 <b>2. {isAr ? 'الطعام أو الدواء المتفاعل:': 'Interacting Food or Medication:'}</b>
 </label>
 <SmartNativeSelect
 className="select-input"
 value={selectedTarget}
 onChange={(e) => setSelectedTarget(e.target.value)}
 aria-label="Select Interacting Target"
 >
 <optgroup label={isAr ? 'الأطعمة والمشروبات': 'Foods & Beverages'}>
 {TARGETS.filter((t) => t.category === 'food').map((t) => (
 <option key={t.id} value={t.id}>
 <Icon name={glyphName(t.icon)} size={18} style={{ verticalAlign: '-0.15em', marginInlineEnd: 4 }} /> {pick(t.name, lang)}
 </option>
 ))}
 </optgroup>
 <optgroup label={isAr ? 'المعادن والمكملات': 'Minerals & Supplements'}>
 {TARGETS.filter((t) => t.category === 'supplement').map((t) => (
 <option key={t.id} value={t.id}>
 <Icon name={glyphName(t.icon)} size={18} style={{ verticalAlign: '-0.15em', marginInlineEnd: 4 }} /> {pick(t.name, lang)}
 </option>
 ))}
 </optgroup>
 <optgroup label={isAr ? 'الأدوية الشائعة': 'Common Medications'}>
 {TARGETS.filter((t) => t.category === 'drug').map((t) => (
 <option key={t.id} value={t.id}>
 <Icon name={glyphName(t.icon)} size={18} style={{ verticalAlign: '-0.15em', marginInlineEnd: 4 }} /> {pick(t.name, lang)}
 </option>
 ))}
 </optgroup>
 </SmartNativeSelect>
 </div>
 </div>
 </section>

 {/* Result Card */}
 {matchedRule ? (
 <section className={`card result-card ${matchedRule.severity}`}>
 <div className="result-header">
 {severityBadge(matchedRule.severity)}
 <h3>{pick(matchedRule.title, lang)}</h3>
 </div>

 <div className="result-body stack">
 <div className="result-section">
 <h4> {isAr ? 'الآلية والتأثير العلمي:': 'Mechanism of Interaction:'}</h4>
 <p>{pick(matchedRule.mechanism, lang)}</p>
 </div>

 <div className="result-section">
 <h4> {isAr ? 'التصرف الطبي الموصى به وكيفية الفصل:': 'Clinical Management & Spacing:'}</h4>
 <p>
 <b>{pick(matchedRule.management, lang)}</b>
 </p>
 </div>

 <div className="nursing-box">
 <h4> {isAr ? 'توجيه وتمريض سريري (Nursing Stewardship Note):': 'Nursing Clinical Stewardship Note:'}</h4>
 <p>{pick(matchedRule.nursingTip, lang)}</p>
 </div>

 {matchedRule.source && (
 <div className="small muted"style={{ borderTop: '1px solid var(--line)', paddingTop: '8px'}}>
 <b>{isAr ? 'المصدر الموثق:': 'Supporting Source:'}</b>{''}
 <a href={matchedRule.source.url} target="_blank"rel="noopener noreferrer">
 {matchedRule.source.title}
 </a>
 {matchedRule.source.updated ? `· ${isAr ? 'تاريخ التحديث:': 'Updated:'} ${matchedRule.source.updated}`: ''}
 </div>
 )}

 <div className="med-link-row row wrapRow"style={{ gap: '8px'}}>
 {currentMedObj && (
 <Link to={`/medicine/${currentMedObj.id}`} className="btn-secondary">
 {isAr ? `فتح صفحة دواء ${pick(currentMedObj.genericName, lang)}`: `View ${pick(currentMedObj.genericName, lang)} details`}
 </Link>
 )}
 <Link to="/prescription-radar"className="btn ghost">
 {isAr ? 'فحص الروشتة الكاملة في الرادار': 'Check Full Prescription in Radar'}
 </Link>
 </div>
 </div>
 </section>
 ) : (
 <section className="card result-card moderate">
 <div className="result-header">
 <span className="sev-badge moderate">
 ℹ {isAr ? 'لا يوجد تداخل مباشر مسجل في قاعدة البيانات لهذه الثنائية': 'No Direct Interaction Rule Recorded for This Pair'}
 </span>
 <h3>
 {isAr
 ? `لم يُرصد تعارض مباشر موثق في السجل الحالي بين ${currentMedObj ? pick(currentMedObj.genericName, lang) : ''} و ${currentTargetObj ? pick(currentTargetObj.name, lang) : ''}`
 : `No direct interaction rule recorded in the current dataset between ${currentMedObj ? pick(currentMedObj.genericName, lang) : ''} and ${currentTargetObj ? pick(currentTargetObj.name, lang) : ''}`}
 </h3>
 </div>
 <div className="result-body stack">
 <p>
 {isAr
 ? 'تنبيه شفافية: عدم وجود تداخل مسجل في هذه الأداة لا يعني ضمان الأمان التام في جميع الحالات المرضية. راجع دائماً النشرة السريرية للدواء واستشر الطبيب أو الصيدلي.'
 : 'Transparency Note: Absence of a recorded rule in this dataset does not guarantee complete safety for every patient context. Always consult your doctor or pharmacist.'}
 </p>
 <div className="small muted">
 <b>{isAr ? 'المرجع:': 'Reference:'}</b>{''}
 <a href={INTERACTION_SOURCES.medlineplus_fda.url} target="_blank"rel="noopener noreferrer">
 {INTERACTION_SOURCES.medlineplus_fda.title}
 </a>
 </div>
 </div>
 </section>
 )}

 {/* Egyptian Table Food & Beverage Drug Interaction Guide */}
 <section className="card stack"style={{ borderInlineStart: '4px solid #138866', marginTop: '16px'}}>
 <div className="head"style={{ flexWrap: 'wrap', gap: '8px'}}>
 <div>
 <h2 style={{ margin: 0 }}>
 {isAr ? 'دليل تعارض الأدوية مع أطعمة ومشروبات المائدة المصرية والعادات الشائعة': 'Egyptian Table Food & Beverage Drug Interaction Guide'}
 </h2>
 <p className="small muted"style={{ margin: '4px 0 0'}}>
 {isAr
 ? 'أهم التداخلات الموثقة سريرياً بين الأدوية المتداولة والأطعمة والمشروبات اليومية في المطبخ والبيت المصري:'
 : 'Clinically verified interactions between common medications and traditional Egyptian foods and beverages:'}
 </p>
 </div>
 </div>

 <div className="grid">
 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint)', border: '1px solid var(--line)'}}>
 <b style={{ color: '#0D1F38', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
 {isAr ? 'الشاي بالنعناع والقهوة vs الحديد والكالسيوم': 'Black Tea & Coffee vs. Iron & Calcium'}
 </b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {isAr
 ? 'التانينات والكافيين ترتبط بالحديد (فيروترون، فيروجلوبين) وتمنع امتصاصه بالأمعاء بنسبة 80%، كما تزيد حموضة المعدة مع المسكنات. الحل: افصل ساعتين على الأقل بين الشاي وحبوب الحديد.'
 : 'Tannins bind dietary iron reducing absorption up to 80%. Space tea and iron supplements by at least 2 hours.'}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint)', border: '1px solid var(--line)'}}>
 <b style={{ color: '#0D1F38', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
 {isAr ? 'الحليب ومنتجات الألبان vs السيبروفلوكساسين والدوكسيسيكلين': 'Milk & Dairy vs. Ciprofloxacin & Doxycycline'}
 </b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {isAr
 ? 'الكالسيوم يخلب المضادات الحيوية الفلوروكينولونات والتتراسيكلين، مما يبطل مفعول المضاد في علاج الصديد والمسالك. الحل: تناول المضاد قبل الحليب بساعتين أو بعده بـ 3 ساعات.'
 : 'Calcium chelates quinolones & tetracyclines, blocking absorption. Space dairy and antibiotic doses by 2-3 hours.'}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint)', border: '1px solid var(--line)'}}>
 <b style={{ color: '#0D1F38', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
 {isAr ? 'عصير الجريب فروت والبرتقال المر vs أدوية الضغط والدهون': 'Grapefruit vs. Statins & Blood Pressure Drugs'}
 </b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {isAr
 ? 'يثبط إنزيم الكبد (CYP3A4) فيضاعف تركيز أدوية الدهون (أتور، كريستور) وأدوية الضغط (أملوديبين) بالدم مما يسبب سمية عضلية أو هبوطاً مفاجئاً. ممنوع تناوله مع هذه الأدوية.'
 : 'Potently inhibits intestinal CYP3A4, multiplying systemic levels of statins and CCBs, risking rhabdomyolysis or severe hypotension.'}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint)', border: '1px solid var(--line)'}}>
 <b style={{ color: '#0D1F38', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
 {isAr ? 'عرقسوس رمضان vs أدوية الضغط ومدرات البول': 'Licorice vs. Antihypertensives & Diuretics'}
 </b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {isAr
 ? 'يحتوي على حمض الجليسريزيك الذي يحبس الصوديوم ويطرد البوتاسيوم، فيرفع ضغط الدم بشدة ويبطل مفعول مدرات البول (لازيكس) وأدوية الضغط (كونكور وكابوتن).'
 : 'Glycyrrhizin causes pseudoaldosteronism, retaining sodium and wasting potassium, triggering hypertensive crisis in cardiac patients.'}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint)', border: '1px solid var(--line)'}}>
 <b style={{ color: '#0D1F38', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
 {isAr ? 'الموز والتمر vs سبيرونولاكتون وأدوية الضغط (ACEI/ARBs)': 'Bananas & Dates vs. Potassium-Sparing Drugs'}
 </b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {isAr
 ? 'الإفراط في الأطعمة الغنية بالبوتاسيوم مع أدوية (ألداكتون، زستريل، إكسفورج) قد يسبب تراكم البوتاسيوم بالدم واضطراب كهربية القلب. احرص على الفحص المعملي الدوري.'
 : 'Hyperkalemia risk when combined with spironolactone or ACEI/ARBs. Moderate dietary potassium intake and monitor electrolytes.'}
 </p>
 </div>

 <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--tint)', border: '1px solid var(--line)'}}>
 <b style={{ color: '#0D1F38', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: '6px'}}>
 {isAr ? 'الثوم والزنجبيل المركز vs مسيلات الدم (وارفارين، بلافيكس، أسبرين)': 'Concentrated Garlic & Ginger vs. Anticoagulants'}
 </b>
 <p className="small"style={{ margin: '6px 0 0'}}>
 {isAr
 ? 'كبسولات ومشروبات الثوم والزنجبيل والجنكة المركزة تزيد سيولة الدم وخطر النزيف مع مميعات التجلط والأسبرين. اعتدل في الطهي وتجنب المكملات المركزة.'
 : 'High-dose garlic, ginger, and ginkgo extracts inhibit platelet aggregation and potentiate warfarin/clopidogrel bleeding risks.'}
 </p>
 </div>
 </div>
 </section>

 </main>
 );
}
