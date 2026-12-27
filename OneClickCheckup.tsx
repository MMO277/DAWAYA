import Icon from './Icon';
import { compareUnitPrices } from './alternativePricing';
import { SmartNativeSelect } from './SmartChoiceSelect';
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLang } from './i18n';
import { pick, tr } from './types';
import {
 ACTIVE_INGREDIENTS,
 EGYPTIAN_COMMERCIAL_PRODUCTS,
 EgyptianCommercialProduct,
} from './egyptianDrugDatabase';
import {
 DawayaCompactIndexItem,
 decodeWarningMask,
 getDawayaClassifiedAlternatives,
 getSmartClinicalRegimenForMedicine,
 searchDawayaIndex,
 useDawayaDrugDatabase,
} from './dawayaDrugDatabaseService';
import { getClinicalProProfile } from './clinicalProData';
import { useSyncedSchedules } from './trackerData';
import { scheduleMultipleNativeDoseAlarms } from './nativeAlarmService';
import Disclaimer from './Disclaimer';

export default function OneClickCheckup() {
 const { lang } = useLang();
 const isAr = lang === 'ar';
 const [searchParams] = useSearchParams();
 const initialMedParam = searchParams.get('med') || 'amoxicillin-clavulanic-acid';
 const { indexItems } = useDawayaDrugDatabase();
 const { addSchedule } = useSyncedSchedules();

 // Universal 26,572 DAWAYA Medicine Search state
 const [dawayaQuery, setDawayaQuery] = useState('');
 const [selectedDawayaItem, setSelectedDawayaItem] = useState<DawayaCompactIndexItem | null>(null);
 const [scheduleSavedToast, setScheduleSavedToast] = useState<string>('');

 const dawayaResults = useMemo(() => {
 if (!dawayaQuery.trim()) return [];
 return searchDawayaIndex(indexItems, { query: dawayaQuery }, isAr).slice(0, 8);
 }, [dawayaQuery, indexItems, isAr]);

 const dawayaEquivalents = useMemo(() => {
 if (!selectedDawayaItem) return [];
 // Exact group only: same ingredient, strength, form and route.
 return getDawayaClassifiedAlternatives(selectedDawayaItem, 8).exactEquivalents;
 }, [selectedDawayaItem]);

 const [selectedIngredientId, setSelectedIngredientId] = useState<string>(() => {
 const found = ACTIVE_INGREDIENTS.find((a) => a.id === initialMedParam);
 return found ? found.id : 'amoxicillin-clavulanic-acid';
 });

 const matchingPackages = useMemo(() => {
 const list = EGYPTIAN_COMMERCIAL_PRODUCTS.filter((p) => p.activeIngredientId === selectedIngredientId);
 return list.length > 0 ? list : EGYPTIAN_COMMERCIAL_PRODUCTS.slice(0, 6);
 }, [selectedIngredientId]);

 const [selectedPkgId, setSelectedPkgId] = useState<string>('');

 const activePkg: EgyptianCommercialProduct = useMemo(() => {
 const found = matchingPackages.find((p) => p.productId === selectedPkgId);
 return found || matchingPackages[0];
 }, [matchingPackages, selectedPkgId]);

 const ingredient = useMemo(
 () => ACTIVE_INGREDIENTS.find((a) => a.id === selectedIngredientId) || ACTIVE_INGREDIENTS[0],
 [selectedIngredientId]
 );

 const proProfile = useMemo(() => getClinicalProProfile(selectedIngredientId), [selectedIngredientId]);

 // Interactive checkup toggles
 const [takesCalciumIron, setTakesCalciumIron] = useState(false);
 const [takesWarfarin, setTakesWarfarin] = useState(false);
 const [hasPenicillinAllergy, setHasPenicillinAllergy] = useState(false);
 const [wakeUpHour, setWakeUpHour] = useState<number>(8);
 const [intervalHours, setIntervalHours] = useState<6 | 8 | 12 | 24>(12);

 // Auto-calibrate intervalHours and wakeUpHour whenever selected medicine changes
 useEffect(() => {
 const target = selectedDawayaItem || activePkg?.tradeNameEn || selectedIngredientId;
 if (!target) return;
 const reg = getSmartClinicalRegimenForMedicine(target);
 if (reg.frequencyKey === 'once_daily') {
 setIntervalHours(24);
 setWakeUpHour(8);
 } else if (reg.frequencyKey === 'thrice_daily') {
 setIntervalHours(8);
 setWakeUpHour(6);
 } else if (reg.frequencyKey === 'four_times_daily') {
 setIntervalHours(6);
 setWakeUpHour(6);
 } else {
 setIntervalHours(12);
 setWakeUpHour(8);
 }
 }, [selectedDawayaItem, activePkg?.productId, selectedIngredientId]);

 // Compute cheaper bioequivalent generic from either selectedDawayaItem (26,572 DB) or activePkg
 const { cheapestGeneric, savingsEgp, savingsPct } = useMemo(() => {
 // Saving is per unit, normalised to the selected pack's size. When a
 // pack size is not stated, or no equivalent is cheaper per unit, the
 // honest answer is no claimed saving — never an invented percentage.
 if (selectedDawayaItem && dawayaEquivalents.length > 0) {
 const target = {
 priceEgp: selectedDawayaItem.p,
 packText: `${selectedDawayaItem.n} ${selectedDawayaItem.a}`,
 };
 let best: { eq: (typeof dawayaEquivalents)[number]; cmp: NonNullable<ReturnType<typeof compareUnitPrices>> } | null = null;
 for (const eq of dawayaEquivalents) {
 const cmp = compareUnitPrices(target, { priceEgp: eq.p, packText: `${eq.n} ${eq.a}` });
 if (!cmp || cmp.savedPerUnit <= 0) continue;
 if (!best || cmp.savedPct > best.cmp.savedPct) best = { eq, cmp };
 }
 if (best) {
 return {
 cheapestGeneric: {
 tradeNameAr: best.eq.a || best.eq.n,
 tradeNameEn: best.eq.n,
 strength: best.eq.s,
 priceEgp: best.eq.p,
 },
 savingsEgp: Math.max(0, best.cmp.savedForTargetPack),
 savingsPct: Math.max(0, best.cmp.savedPct),
 };
 }
 return { cheapestGeneric: null, savingsEgp: 0, savingsPct: 0 };
 }

 const pool = matchingPackages.filter(
 (p) =>
 p.priceEgp &&
 p.priceEgp > 0 &&
 p.productId !== activePkg?.productId &&
 p.equivalenceGroupKey === activePkg?.equivalenceGroupKey
 );
 const packTextOf = (p: (typeof pool)[number]) =>
 `${p.tradeNameEn} ${p.tradeNameAr} ${p.packDetails?.en || ''} ${p.packDetails?.ar || ''}`;
 let bestPkg: { pkg: (typeof pool)[number]; cmp: NonNullable<ReturnType<typeof compareUnitPrices>> } | null = null;
 for (const pkg of pool) {
 const cmp = compareUnitPrices(
 { priceEgp: activePkg?.priceEgp, packText: activePkg ? packTextOf(activePkg) : '' },
 { priceEgp: pkg.priceEgp, packText: packTextOf(pkg) }
 );
 if (!cmp || cmp.savedPerUnit <= 0) continue;
 if (!bestPkg || cmp.savedPct > bestPkg.cmp.savedPct) bestPkg = { pkg, cmp };
 }
 if (!bestPkg) return { cheapestGeneric: null, savingsEgp: 0, savingsPct: 0 };
 return {
 cheapestGeneric: bestPkg.pkg,
 savingsEgp: Math.max(0, bestPkg.cmp.savedForTargetPack),
 savingsPct: Math.max(0, bestPkg.cmp.savedPct),
 };
 }, [selectedDawayaItem, dawayaEquivalents, matchingPackages, activePkg]);

 // Evaluate interaction & allergy safety gauge
 const safetyStatus = useMemo(() => {
 if (selectedDawayaItem) {
 const flags = decodeWarningMask(selectedDawayaItem.w);
 const activeWarnCount = Object.values(flags).filter(Boolean).length;
 if (activeWarnCount >= 3) {
 return {
 level: 'warning'as const,
 color: '#d97706',
 bg: '#fffbeb',
 labelAr: `تنبيه سريري (${activeWarnCount} تحذيرات للحالات الخاصة)`,
 labelEn: `Clinical Caution (${activeWarnCount} Condition Flags)`,
 angle: 95,
 noteAr: `هذا المستحضر (${selectedDawayaItem.a || selectedDawayaItem.n}) يحتوي على المادة الفعالة (${selectedDawayaItem.g}) ويتطلب الانتباه مع الحالات الصحية المسجلة (راجع بطاقة الدواء).`,
 noteEn: `This product (${selectedDawayaItem.n}) contains (${selectedDawayaItem.g}) and carries ${activeWarnCount} clinical condition warnings.`,
 };
 }
 }

 const idStr = selectedIngredientId.toLowerCase();
 const isBetaLactam =
 idStr.includes('amoxicillin') ||
 idStr.includes('ampicillin') ||
 idStr.includes('cef') ||
 idStr.includes('cephalexin') ||
 idStr.includes('meropenem');
 const isChelating =
 idStr.includes('ciprofloxacin') ||
 idStr.includes('levofloxacin') ||
 idStr.includes('moxifloxacin') ||
 idStr.includes('doxycycline') ||
 idStr.includes('tetracycline');

 if (hasPenicillinAllergy && isBetaLactam) {
 return {
 level: 'danger'as const,
 color: '#dc2626',
 bg: '#fef2f2',
 labelAr: 'خطر حساسية متصالبة (ممنوع)',
 labelEn: 'High Cross-Allergy Risk (Avoid)',
 angle: 155,
 noteAr:
 'تحذير حرج: ينتمي هذا الدواء لعائلة البيتا-لاكتام وقد يسبب تفاعلاً تحسسياً خطيراً مع تاريخ حساسية البنسلين. راجع الطبيب فوراً لبديل آمن.',
 noteEn:
 'Critical Alert: Beta-lactam cross-reactivity risk detected with your penicillin allergy history.',
 };
 }
 if ((takesCalciumIron && isChelating) || takesWarfarin) {
 return {
 level: 'warning'as const,
 color: '#d97706',
 bg: '#fffbeb',
 labelAr: 'تنبيه تداخل دوائي / غذائي (افصل ساعتين)',
 labelEn: 'Interaction Alert (Space by 2-4 Hours)',
 angle: 95,
 noteAr: isChelating
 ? 'تفاعل استخلاب: تناول منتجات الألبان أو الكالسيوم أو الحديد مع هذا الدواء يقلل امتصاصه بنسبة 50%. افصل بينهما بساعتين إلى 4 ساعات.'
 : 'تداخل مع أدوية السيولة (Warfarin): قد يرفع سيولة الدم (INR)؛ يلزم متابعة التحليل مع الطبيب.',
 noteEn: isChelating
 ? 'Chelation Alert: Dairy, calcium, or iron supplements slash absorption by 50%. Space doses by at least 2 to 4 hours.'
 : 'Anticoagulant Alert: May increase Warfarin INR levels; monitor coagulation closely.',
 };
 }
 return {
 level: 'safe'as const,
 color: '#84301A',
 bg: '#FBF3E9',
 labelAr: 'آمن للاستخدام القياسي (Green / Safe)',
 labelEn: 'Green / Safe for Standard Dosing',
 angle: 35,
 noteAr:
 'تنبيه دوائي: يُنصح بتناول الجرعة في مواعيدها الثابتة مع كوب ماء كامل، والالتزام بالجرعة الموصوفة.',
 noteEn:
 'Standard Guidance: Take doses at consistent intervals with a full glass of water.',
 };
 }, [selectedDawayaItem, selectedIngredientId, takesCalciumIron, takesWarfarin, hasPenicillinAllergy]);

 // Compute 24h clock dose slots
 const doseTimes = useMemo(() => {
 const count = intervalHours === 6 ? 4 : intervalHours === 8 ? 3 : intervalHours === 12 ? 2 : 1;
 const slots: string[] = [];
 for (let i = 0; i < count; i++) {
 const h = (wakeUpHour + i * intervalHours) % 24;
 slots.push(`${String(h).padStart(2, '0')}:00`);
 }
 return slots;
 }, [wakeUpHour, intervalHours]);

 const displayedBrandAr = selectedDawayaItem ? (selectedDawayaItem.a || selectedDawayaItem.n) : activePkg?.tradeNameAr;
 const displayedBrandEn = selectedDawayaItem ? selectedDawayaItem.n : activePkg?.tradeNameEn;
 const displayedGeneric = selectedDawayaItem ? selectedDawayaItem.g : activePkg?.scientificComposition;
 const displayedStrength = selectedDawayaItem ? selectedDawayaItem.s : activePkg?.strength;
 const displayedCompany = selectedDawayaItem ? selectedDawayaItem.c : activePkg?.manufacturer;
 const displayedBarcode = selectedDawayaItem ? selectedDawayaItem.b : activePkg?.barcode;
 const displayedPrice = selectedDawayaItem ? selectedDawayaItem.p : activePkg?.priceEgp;
 const displayedLinkId = selectedDawayaItem ? selectedDawayaItem.i : selectedIngredientId;

 const handleSaveClockToSchedule = () => {
 const medTitle = `${isAr ? displayedBrandAr : displayedBrandEn}${displayedStrength ? `(${displayedStrength})`: ''}`;
 const freqKey =
 intervalHours === 24
 ? 'once_daily'
 : intervalHours === 8
 ? 'thrice_daily'
 : intervalHours === 6
 ? 'four_times_daily'
 : 'twice_daily';
 const reg = getSmartClinicalRegimenForMedicine(selectedDawayaItem || medTitle);
 const todayStr = new Date().toISOString().slice(0, 10);

 addSchedule(
 {
 antibioticId: selectedDawayaItem ? selectedDawayaItem.i : selectedIngredientId,
 medicineName: medTitle,
 prescribedDose: isAr ? reg.defaultDoseTextAr : reg.defaultDoseTextEn,
 route: reg.route || 'oral',
 frequency: freqKey,
 durationDays: reg.defaultDurationDays || 7,
 startDate: todayStr,
 firstDoseTime: doseTimes[0] || '08:00',
 doseTimes,
 verificationStatus: 'verified_by_patient',
 captureMethod: 'manual_entry',
 notes: isAr ? reg.aiReasonAr.replace(/\s*اقتراح الذكاء الدوائي:\s*/g, '') : reg.aiReasonEn,
 },
 'schedule_created_from_prescription'
 );

 void scheduleMultipleNativeDoseAlarms(
 medTitle,
 isAr ? reg.defaultDoseTextAr : reg.defaultDoseTextEn,
 doseTimes,
 isAr
 );

 setScheduleSavedToast(
 isAr
 ? `تم حفظ وتفعيل مواعيد (${medTitle}) في جدولك اليومي ومنبه الموبايل (${doseTimes.join('• ')})!`
 : `Activated daily schedule & alarms for (${medTitle}) at (${doseTimes.join('• ')})!`
 );
 window.setTimeout(() => setScheduleSavedToast(''), 4500);
 };

 return (
 <main className="wrap"dir={isAr ? 'rtl': 'ltr'} style={{ paddingBottom: '48px'}}>
 <div className="stack"style={{ gap: '20px'}}>
 {/* Header Banner */}
 <section
 className="card"
 style={{
 background: 'linear-gradient(135deg, #3A2113 0%, #3A2113 100%)',
 color: '#fff',
 borderRadius: '22px',
 padding: '24px 26px',
 borderBottom: '4px solid #84301A',
 }}
 >
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px'}}>
 <div>
 <span
 style={{
 background: '#84301A',
 color: '#241610',
 padding: '4px 12px',
 borderRadius: '99px',
 fontSize: '0.78rem',
 fontWeight: 900,
 }}
 >
 {tr(lang, 'الفحص الشامل لأي دواء في خطوة واحدة (26,572+ دواء)', 'ONE-CLICK COMPLETE MEDICATION CHECKUP (26,572+ DB)')}
 </span>
 <h1 style={{ margin: '8px 0 4px', color: '#fff', fontSize: '1.65rem'}}>
 {tr(
 lang,
 'لوحة الفحص الشامل لأي دواء في السوق المصري في شاشة واحدة',
 'One-Click Complete Medication Checkup Dashboard'
 )}
 </h1>
 <p className="small"style={{ margin: 0, color: '#F3C6A5'}}>
 {tr(
 lang,
 'ابحث عن أي دواء من 26,572 مستحضر لفحص التحذيرات والتداخلات، مقارنة المثيل الأرخص، وضبط ساعة الجرعات الـ 24 ساعة في شاشة واحدة.',
 'Search any of 26,572 medicines to check interactions & warnings, compare bioequivalent generic savings, and generate a 24-hour clock schedule.'
 )}
 </p>
 </div>
 <Link
 to="/scan"
 className="btn"
 style={{
 background: '#84301A',
 color: '#3A2113',
 border: '1px solid #F0A173',
 fontWeight: 900,
 borderRadius: '12px',
 }}
 >
 {tr(lang, 'مسح علبة الدواء بالكاميرا', 'Scan Medicine Box')}
 </Link>
 </div>

 {/* Universal 26,572 DAWAYA Search Bar */}
 <div style={{ marginTop: '16px'}}>
 <label className="small"style={{ color: '#F0A173', fontWeight: 800, display: 'block', marginBottom: '6px'}}>
 <Icon name="search"size={15} style={{ verticalAlign: "-0.15em"}} /> {tr(lang, 'ابحث في جميع أدوية السوق المصري (26,572+ دواء):', 'Search All 26,572+ Egyptian Medicines:')}
 </label>
 <input
 type="search"
 value={dawayaQuery}
 onChange={(e) => setDawayaQuery(e.target.value)}
 placeholder={tr(lang, 'اكتب اسم أي دواء (مثال: كونكور)...', 'Type any medicine brand or active ingredient...')}
 style={{
 width: '100%',
 padding: '11px 14px',
 borderRadius: '12px',
 background: '#241610',
 color: '#fff',
 border: '1.5px solid #84301A',
 fontWeight: 700,
 }}
 />
 {dawayaResults.length > 0 && (
 <div className="row wrapRow"style={{ gap: '8px', marginTop: '8px'}}>
 {dawayaResults.map((it) => (
 <button
 key={it.i}
 type="button"
 className="chip"
 style={{ background: '#3A2113', color: '#fff', border: '1px solid #84301A'}}
 onClick={() => {
 setSelectedDawayaItem(it);
 setDawayaQuery('');
 }}
 >
 {isAr ? it.a || it.n : it.n} ({it.s}) — {it.p ? `${it.p} EGP`: ''}
 </button>
 ))}
 </div>
 )}
 </div>

 {/* Selector Bar */}
 <div
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
 gap: '12px',
 marginTop: '14px',
 background: 'rgba(36, 22, 16, 0.65)',
 padding: '14px',
 borderRadius: '16px',
 border: '1px solid rgba(255,255,255,0.14)',
 }}
 >
 <div>
 <label className="small"style={{ color: '#F0A173', fontWeight: 800, display: 'block', marginBottom: '4px'}}>
 1. {tr(lang, 'أو اختر من المواد الفعالة المرجعية:', 'Or Select Reference Active Ingredient:')}
 </label>
 <SmartNativeSelect
 value={selectedIngredientId}
 onChange={(e) => {
 setSelectedDawayaItem(null);
 setSelectedIngredientId(e.target.value);
 setSelectedPkgId('');
 }}
 style={{
 width: '100%',
 padding: '9px 12px',
 borderRadius: '10px',
 background: '#241610',
 color: '#fff',
 border: '1px solid #A63D21',
 fontWeight: 700,
 }}
 >
 {ACTIVE_INGREDIENTS.map((ing) => (
 <option key={ing.id} value={ing.id}>
 {isAr ? ing.nameAr : ing.nameEn}
 </option>
 ))}
 </SmartNativeSelect>
 </div>

 <div>
 <label className="small"style={{ color: '#F0A173', fontWeight: 800, display: 'block', marginBottom: '4px'}}>
 2. {tr(lang, 'اختر العبوة التجارية المصرية:', 'Select Commercial Package:')}
 </label>
 <SmartNativeSelect
 value={activePkg?.productId || ''}
 onChange={(e) => {
 setSelectedDawayaItem(null);
 setSelectedPkgId(e.target.value);
 }}
 style={{
 width: '100%',
 padding: '9px 12px',
 borderRadius: '10px',
 background: '#241610',
 color: '#fff',
 border: '1px solid #B84A26',
 fontWeight: 700,
 }}
 >
 {matchingPackages.map((pkg) => (
 <option key={pkg.productId} value={pkg.productId}>
 {isAr ? pkg.tradeNameAr : pkg.tradeNameEn} — {pkg.strength} ({pkg.priceEgp ? `${pkg.priceEgp} EGP`: ''})
 </option>
 ))}
 </SmartNativeSelect>
 </div>

 <div>
 <label className="small"style={{ color: '#F0A173', fontWeight: 800, display: 'block', marginBottom: '4px'}}>
 3. {tr(lang, 'فلاتر الأمان السريعة للمريض:', 'Quick Patient Safety Checks:')}
 </label>
 <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
 <button
 type="button"
 onClick={() => setTakesCalciumIron((v) => !v)}
 style={{
 background: takesCalciumIron ? '#d97706': '#3A2113',
 color: '#fff',
 border: '1px solid #6B4E36',
 borderRadius: '8px',
 padding: '6px 10px',
 fontSize: '0.78rem',
 fontWeight: 700,
 cursor: 'pointer',
 }}
 >
 {tr(lang, 'ألبان/حديد/كالسيوم', 'Dairy/Iron/Ca')}
 </button>
 <button
 type="button"
 onClick={() => setHasPenicillinAllergy((v) => !v)}
 style={{
 background: hasPenicillinAllergy ? '#dc2626': '#3A2113',
 color: '#fff',
 border: '1px solid #6B4E36',
 borderRadius: '8px',
 padding: '6px 10px',
 fontSize: '0.78rem',
 fontWeight: 700,
 cursor: 'pointer',
 }}
 >
 <Icon name="triangleAlert"size={15} style={{ verticalAlign: "-0.15em"}} /> {tr(lang, 'حساسية دوائية', 'Drug Allergy')}
 </button>
 <button
 type="button"
 onClick={() => setTakesWarfarin((v) => !v)}
 style={{
 background: takesWarfarin ? '#B84A26': '#3A2113',
 color: '#fff',
 border: '1px solid #6B4E36',
 borderRadius: '8px',
 padding: '6px 10px',
 fontSize: '0.78rem',
 fontWeight: 700,
 cursor: 'pointer',
 }}
 >
 {tr(lang, 'دواء سيولة', 'Warfarin')}
 </button>
 </div>
 </div>
 </div>
 </section>

 {/* BENTO DASHBOARD GRID */}
 <div
 style={{
 display: 'grid',
 gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
 gap: '18px',
 alignItems: 'stretch',
 }}
 >
 {/* BENTO CARD 1: Scanned Medicine Box Visual + 24-Hour Clock Schedule */}
 <div
 className="card"
 style={{
 gridColumn: 'span 1',
 borderRadius: '20px',
 border: '1.5px solid #F3C6A5',
 display: 'flex',
 flexDirection: 'column',
 justifyContent: 'space-between',
 gap: '16px',
 }}
 >
 <div
 style={{
 background: 'linear-gradient(135deg, #FBF3E9 0%, #FBF3E9 100%)',
 border: '2px dashed #84301A',
 borderRadius: '18px',
 padding: '20px',
 textAlign: 'center',
 position: 'relative',
 }}
 >
 <div
 style={{
 display: 'inline-flex',
 alignItems: 'center',
 justifyContent: 'space-between',
 width: '100%',
 maxWidth: '330px',
 background: 'linear-gradient(135deg, #ffffff 0%, #FBF3E9 80%)',
 border: '2px solid #84301A',
 borderRight: '18px solid #84301A',
 borderRadius: '14px',
 padding: '16px 18px',
 boxShadow: '0 14px 28px rgba(166, 61, 33, 0.16)',
 textAlign: isAr ? 'right': 'left',
 }}
 >
 <div>
 <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#84301A', textTransform: 'uppercase'}}>
 {displayedCompany || 'DAWAYA Verified'}
 </div>
 <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#241610', marginTop: '2px'}}>
 {isAr ? displayedBrandAr : displayedBrandEn}
 </div>
 <div style={{ fontSize: '0.82rem', color: '#6B4E36', fontWeight: 700, marginTop: '2px'}}>
 {displayedGeneric}
 </div>
 {displayedBarcode && (
 <div
 style={{
 fontFamily: 'monospace',
 fontSize: '0.78rem',
 color: '#5C3420',
 marginTop: '6px',
 fontWeight: 800,
 }}
 >
 ||||| {displayedBarcode}
 </div>
 )}
 </div>
 <div
 style={{
 background: '#84301A',
 color: '#3A2113',
 padding: '10px 12px',
 borderRadius: '10px',
 fontWeight: 900,
 fontSize: '0.98rem',
 direction: 'ltr',
 }}
 >
 {displayedStrength || (displayedPrice ? `${displayedPrice} EGP`: 'Rx')}
 </div>
 </div>

 <div style={{ marginTop: '12px'}}>
 <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap'}}>
 <Link
 to={`/medicine/${displayedLinkId}`}
 className="btn small"
 style={{ background: '#3A2113', color: '#fff', borderRadius: '99px'}}
 >
 {tr(lang, 'فتح البطاقة الإكلينيكية الكاملة', 'Open Full Drug Profile')}
 </Link>
 </div>
 </div>
 </div>

 {/* 24-Hour Circular Clock Schedule */}
 <div
 style={{
 background: '#FBF3E9',
 border: '1px solid #F9E4D8',
 borderRadius: '16px',
 padding: '16px',
 }}
 >
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '10px'}}>
 <b style={{ fontSize: '1rem', color: '#241610'}}>
 {tr(lang, 'ساعة مواعيد الجرعات الـ 24 ساعة', '24-Hour Dose Schedule')}
 </b>
 <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap'}}>
 {([6, 8, 12, 24] as const).map((h) => (
 <button
 key={h}
 type="button"
 onClick={() => setIntervalHours(h)}
 style={{
 background: intervalHours === h ? '#84301A': '#F9E4D8',
 color: intervalHours === h ? '#ffffff': '#5C3420',
 border: 'none',
 borderRadius: '6px',
 padding: '4px 8px',
 fontSize: '0.75rem',
 fontWeight: 800,
 cursor: 'pointer',
 }}
 >
 {tr(lang, `كل ${h} س`, `q${h}h`)}
 </button>
 ))}
 </div>
 </div>

 <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', gap: '12px', flexWrap: 'wrap'}}>
 <div
 style={{
 width: '96px',
 height: '96px',
 borderRadius: '50%',
 border: '6px solid #84301A',
 background: '#fff',
 display: 'flex',
 flexDirection: 'column',
 alignItems: 'center',
 justifyContent: 'center',
 boxShadow: '0 6px 16px rgba(166, 61, 33, 0.15)',
 }}
 >
 <span style={{ fontSize: '0.7rem', color: '#7A5C44', fontWeight: 700 }}>
 {tr(lang, 'أول جرعة', 'First Dose')}
 </span>
 <span style={{ fontSize: '1.15rem', fontWeight: 900, color: '#241610', direction: 'ltr'}}>
 {doseTimes[0]}
 </span>
 </div>

 <div style={{ flex: 1, minWidth: '150px'}}>
 <div className="small muted"style={{ marginBottom: '6px'}}>
 {tr(lang, 'مواعيدك اليومية المضبوطة تلقائياً:', 'Auto-aligned daily dose times:')}
 </div>
 <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
 {doseTimes.map((t, idx) => (
 <span
 key={t}
 style={{
 background: idx === 0 ? '#84301A': '#3A2113',
 color: '#fff',
 padding: '5px 11px',
 borderRadius: '99px',
 fontSize: '0.82rem',
 fontWeight: 800,
 direction: 'ltr',
 }}
 >
 {t}
 </span>
 ))}
 </div>
 <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
 <span className="small">{tr(lang, 'أول جرعة صباحاً:', 'First dose:')}</span>
 <input
 type="number"
 min={5}
 max={12}
 value={wakeUpHour}
 onChange={(e) => setWakeUpHour(Math.min(12, Math.max(5, parseInt(e.target.value, 10) || 8)))}
 style={{ width: '56px', padding: '3px 6px', borderRadius: '6px', border: '1px solid #F3C6A5', fontWeight: 800 }}
 />
 <span className="small">{tr(lang, 'صباحاً', 'AM')}</span>
 </div>
 </div>
 </div>

 <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
 <button
 type="button"
 onClick={handleSaveClockToSchedule}
 className="btn small"
 style={{
 flex: 1,
 background: 'linear-gradient(135deg, #3A2113 0%, #84301A 100%)',
 color: '#ffffff',
 fontWeight: 900,
 borderRadius: '10px',
 border: 'none',
 }}
 >
 {tr(lang, 'حفظ وتفعيل هذه المواعيد في جدولي ومنبهي', 'Save & Activate Schedule Alarms')}
 </button>
 </div>
 {scheduleSavedToast && (
 <div style={{ marginTop: '8px', padding: '8px 10px', borderRadius: '8px', background: '#dcfce7', color: '#166534', fontSize: '0.8rem', fontWeight: 800 }}>
 {scheduleSavedToast}
 </div>
 )}
 </div>
 </div>

 {/* BENTO CARD 2: Interaction Safety Gauge + Bioequivalent Generic Saver */}
 <div style={{ display: 'flex', flexDirection: 'column', gap: '14px'}}>
 <div
 className="card"
 style={{
 borderRadius: '18px',
 border: `1.5px solid ${safetyStatus.color}55`,
 background: '#fff',
 padding: '16px 18px',
 }}
 >
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
 <b style={{ fontSize: '1.02rem', color: '#241610'}}>
 {tr(lang, 'مؤشر أمان التداخلات والتحذيرات السريرية', 'Safety & Clinical Warnings Gauge')}
 </b>
 <span
 style={{
 background: safetyStatus.bg,
 color: safetyStatus.color,
 padding: '4px 10px',
 borderRadius: '99px',
 fontSize: '0.76rem',
 fontWeight: 800,
 }}
 >
 {isAr ? safetyStatus.labelAr : safetyStatus.labelEn}
 </span>
 </div>

 <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '10px', flexWrap: 'wrap'}}>
 <svg viewBox="0 0 160 90"style={{ width: '135px', height: '76px', flexShrink: 0 }}>
 <path
 d="M 15 75 A 65 65 0 0 1 145 75"
 fill="none"
 stroke="#F9E4D8"
 strokeWidth="14"
 strokeLinecap="round"
 />
 <path
 d="M 15 75 A 65 65 0 0 1 145 75"
 fill="none"
 stroke={safetyStatus.color}
 strokeWidth="14"
 strokeLinecap="round"
 strokeDasharray="204"
 strokeDashoffset={safetyStatus.level === 'safe'? '60': safetyStatus.level === 'warning'? '30': '5'}
 />
 <circle cx="80"cy="75"r="7"fill="#241610"/>
 <line
 x1="80"
 y1="75"
 x2={80 - 46 * Math.cos((safetyStatus.angle * Math.PI) / 180)}
 y2={75 - 46 * Math.sin((safetyStatus.angle * Math.PI) / 180)}
 stroke="#241610"
 strokeWidth="4"
 strokeLinecap="round"
 />
 </svg>

 <div
 style={{
 flex: 1,
 minWidth: '170px',
 background: safetyStatus.bg,
 border: `1px solid ${safetyStatus.color}44`,
 borderRadius: '12px',
 padding: '10px 12px',
 fontSize: '0.82rem',
 color: '#3A2113',
 fontWeight: 600,
 lineHeight: 1.5,
 }}
 >
 {isAr ? safetyStatus.noteAr : safetyStatus.noteEn}
 </div>
 </div>

 {proProfile && !selectedDawayaItem && (
 <div
 style={{
 marginTop: '10px',
 paddingTop: '8px',
 borderTop: '1px dashed #F3C6A5',
 fontSize: '0.78rem',
 color: '#6B4E36',
 display: 'flex',
 justifyContent: 'space-between',
 flexWrap: 'wrap',
 gap: '6px',
 }}
 >
 <span>
 <b>PK/PD:</b> {pick(proProfile.pkpd.pkpdDriver, lang)} (t½: {proProfile.pkpd.halfLife})
 </span>
 <span>
 <b>CrCl &lt;10:</b> {pick(proProfile.renalCrCl.esrdHd, lang)}
 </span>
 </div>
 )}
 </div>

 {/* Bioequivalent Generic Saver Card */}
 <div
 className="card"
 style={{
 borderRadius: '18px',
 border: '1.5px solid #86efac',
 background: 'linear-gradient(135deg, #ffffff 0%, #f0fdf4 100%)',
 padding: '16px 18px',
 }}
 >
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
 <b style={{ fontSize: '1.02rem', color: '#241610'}}>
 {tr(lang, 'موفر التكلفة بسعر الوحدة لنفس المادة والتركيز والشكل', 'Per-Unit Generic Saver')}
 </b>
 <span
 style={{
 background: '#84301A',
 color: '#fff',
 padding: '5px 14px',
 borderRadius: '99px',
 fontSize: '0.92rem',
 fontWeight: 900,
 }}
 >
 {tr(lang, savingsPct > 0 ? `توفير ${savingsPct}% بسعر الوحدة` : 'لا توفير مثبت بسعر الوحدة', savingsPct > 0 ? `Save ${savingsPct}% per unit` : 'No proven per-unit saving')}
 </span>
 </div>

 {cheapestGeneric && (
 <div
 style={{
 display: 'flex',
 justifyContent: 'space-between',
 alignItems: 'center',
 marginTop: '12px',
 background: '#fff',
 padding: '12px 14px',
 borderRadius: '12px',
 border: '1px solid #bbf7d0',
 flexWrap: 'wrap',
 gap: '10px',
 }}
 >
 <div>
 <div className="small muted">{tr(lang, 'البديل الأوفر بسعر الوحدة بنفس المادة والتركيز والشكل (تأكد من الصيدلي قبل الاستبدال):', 'Cheapest per unit, same ingredient/strength/form (confirm with your pharmacist):')}</div>
 <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#166534'}}>
 {isAr ? cheapestGeneric.tradeNameAr : cheapestGeneric.tradeNameEn} ({cheapestGeneric.strength})
 </div>
 <div className="small"style={{ color: '#6B4E36', marginTop: '2px'}}>
 {tr(lang, 'السعر المرجعي:', 'Reference:')} <s>{displayedPrice || 198} EGP</s> →{''}
 <b style={{ color: '#15803d'}}>
 {tr(lang, 'سعر المثيل:', 'Generic:')} {cheapestGeneric.priceEgp} EGP
 </b>
 </div>
 </div>
 <Link
 to="/cost-saver"
 className="btn small"
 style={{ background: '#84301A', color: '#fff', borderRadius: '10px', fontWeight: 800 }}
 >
 {tr(lang, 'عرض كل البدائل ←', 'View All Alternatives →')}
 </Link>
 </div>
 )}
 </div>
 </div>
 </div>
 <div className="card"style={{ padding: '14px 16px', display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between'}}>
 <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#3A2113'}}>
 {isAr ? 'خطوات إضافية سريعة لهذا الدواء:': 'Quick next actions for this medication:'}
 </span>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 <Link to="/tracker"className="btn"style={{ background: '#84301A', color: '#FFFFFF', textDecoration: 'none', fontWeight: 700 }}>
 {isAr ? 'ضبط منبه الجرعات': 'Set Dose Alarm'}
 </Link>
 <Link to="/pharmacies"className="btn"style={{ background: '#3A2113', color: '#FFFFFF', textDecoration: 'none', fontWeight: 700 }}>
 {isAr ? 'البحث في الصيدليات': 'Find in Pharmacies'}
 </Link>
 </div>
 </div>

 <Disclaimer />
 </div>
 </main>
 );
}
