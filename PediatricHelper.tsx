import { glyphName } from './medicalGlyph';
import Icon from './Icon';
import { SmartNativeSelect } from './SmartChoiceSelect';
import { pick } from './types';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from './i18n';
import {
  PEDIATRIC_SUSPENSIONS,
  RECONSTITUTION_STEPS,
  PediatricSuspension,
} from './pediatricData';
import PediatricForms from './PediatricForms';
import { oralDose } from './pediatricDoseCore.mjs';
import {
  searchDawayaIndex,
  useDawayaDrugDatabase,
} from './dawayaDrugDatabaseService';


function VisualDosingSyringe({ doseMl, isAr }: { doseMl: number; isAr: boolean }) {
  // Syringe scale: 0 to 10 ml
  const maxScale = 10;
  const pct = Math.min(100, Math.max(0, (doseMl / maxScale) * 100));

  return (
    <div
      style={{
        padding: '14px',
        borderRadius: '16px',
        background: 'linear-gradient(135deg, rgba(58, 33, 19, 0.05) 0%, rgba(132, 48, 26, 0.08) 100%)',
        border: '1.5px solid rgba(132, 48, 26, 0.25)',
        marginTop: '12px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px'}}>
        <b style={{ fontSize: '0.9rem', color: '#3A2113', display: 'flex', alignItems: 'center', gap: '6px'}}>
 {isAr ? 'معيار السرنجة الفموية بالملليلتر (سنتي):': 'Oral Syringe Volume Level (mL):'}
        </b>
        <span
          className="badge"
          style={{ background: '#84301A', color: '#fff', fontWeight: 800, fontSize: '0.86rem'}}
        >
          {doseMl.toFixed(1)} {isAr ? 'مل (سم³)': 'mL'}
        </span>
      </div>

      {/* Graphical Syringe Barrel */}
      <div
        style={{
          position: 'relative',
          height: '32px',
          background: '#FFFFFF',
          borderRadius: '8px',
          border: '2px solid #3A2113',
          overflow: 'hidden',
          boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.1)',
        }}
      >
        {/* Liquid Fill */}
        <div
          style={{
            height: '100%',
            width: `${pct}%`,
            background: 'linear-gradient(90deg, #84301A 0%, #22c55e 100%)',
            transition: 'width 0.3s ease',
            borderRadius: '4px',
          }}
        />

        {/* Ticks 0 to 10 ml */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            justifyContent: 'space-between',
            paddingInline: '4px',
            alignItems: 'center',
            pointerEvents: 'none',
          }}
        >
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((t) => (
            <div
              key={t}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                height: '100%',
                justifyContent: 'space-between',
                paddingBlock: '2px',
              }}
            >
              <span style={{ width: '1.5px', height: t % 5 === 0 ? '12px': '6px', background: '#3A2113', opacity: 0.7 }} />
              <span style={{ fontSize: '0.62rem', fontWeight: 800, color: '#3A2113'}}>{t}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="small muted"style={{ marginTop: '6px', textAlign: isAr ? 'right': 'left'}}>
        {isAr
 ? 'اسحبي الدواء بالسرنجة الفموية حتى علامة الرقم الموضحة بالأعلى بدقة (1 مل = 1 سم³).'
 : 'Draw medication in an oral dosing syringe exactly to the indicated mark above (1 mL = 1 cc).'}
      </div>
    </div>
  );
}

export default function PediatricHelper() {
  const { lang } = useLang();
  const isAr = lang === 'ar';
  const { indexItems } = useDawayaDrugDatabase();

  // Selected suspension
  // Starts empty on purpose: no preselected medicine/concentration and no
  // preset weight, so a dose can never be read off someone else's defaults.
  const [selectedId, setSelectedId] = useState('');
  const selectedMed: PediatricSuspension | undefined =
    PEDIATRIC_SUSPENSIONS.find((m) => m.id === selectedId);

  // Live search across all 26,572 DAWAYA pediatric syrups/suspensions/drops
  const [pedQuery, setPedQuery] = useState('');
  const pedDawayaMatches = useMemo(() => {
    const q = pedQuery.trim();
    if (!q) return [];
    return searchDawayaIndex(indexItems, { query: `${q}`}, isAr)
      .filter((it) =>
        /syrup|susp|drop|ped|injection|vial|suppositor|tablet|شراب|معلق|نقط|أطفال|حقن|فيال|لبوس|أقراص/i.test(`${it.n} ${it.a} ${it.f}`)
      )
      .slice(0, 8);
  }, [pedQuery, indexItems, isAr]);

  // Weight calculator states
  const [weightInput, setWeightInput] = useState<string>('');
  const weightKg = Math.max(0, parseFloat(weightInput) || 0);
  const weightValid = weightKg > 0 && weightKg <= 60;
  const [useHighDose, setUseHighDose] = useState<boolean>(false);
  // Explicit confirmation bound to the exact medicine+weight being calculated;
  // changing either invalidates it, so the result cannot outlive its inputs.
  const [confirmedKey, setConfirmedKey] = useState<string>('');
  const confirmKey = `${selectedId}|${weightInput}|${useHighDose ? 'high' : 'std'}`;
  const confirmed = Boolean(selectedMed) && weightValid && confirmedKey === confirmKey;

  // Shelf-life countdown states
  const [reconstitutedDate, setReconstitutedDate] = useState<string>(() =>
    new Date().toISOString().split('T')[0],
  );

  // Calculate doses
  const doseMgPerKg = !selectedMed
    ? 0
    : useHighDose && selectedMed.highDoseMgPerKgPerDay
      ? selectedMed.highDoseMgPerKgPerDay
      : selectedMed.standardDoseMgPerKgPerDay;
  // Highest daily amount this calculator will ever show for the chosen bottle.
  const maxMgPerKgPerDay = selectedMed
    ? selectedMed.highDoseMgPerKgPerDay || selectedMed.standardDoseMgPerKgPerDay
    : 0;
  const effectiveDosesPerDay = selectedMed
    ? (useHighDose && selectedMed.highDosesPerDay ? selectedMed.highDosesPerDay : selectedMed.dosesPerDay)
    : 0;
  const effectiveFrequencyHours = selectedMed
    ? (useHighDose && selectedMed.highFrequencyHours ? selectedMed.highFrequencyHours : selectedMed.frequencyHours)
    : 0;
  const oral = selectedMed ? oralDose({
    weightKg, mgPerKgPerDay: doseMgPerKg, dosesPerDay: effectiveDosesPerDay,
    mgPerMl: selectedMed.mgPerMl, maxSingleMgPerKg: selectedMed.maxSingleMgPerKg,
    maxMgPerDay: selectedMed.maxMgPerDay,
  }) : null;
  const maxMgPerDay = Math.round(Math.min(weightKg * maxMgPerKgPerDay, selectedMed?.maxMgPerDay || Infinity) * 10) / 10;
  const totalMgPerDay = oral?.totalMgPerDay || 0;
  const singleDoseMg = oral?.deliveredMg || 0;
  const singleDoseMl = oral?.syringeMl || 0;

  // Calculate expiration date
  const [reYear, reMonth, reDay] = reconstitutedDate.split('-').map(Number);
  const reDateObj = new Date(reYear, reMonth - 1, reDay);
  const expDateObj = new Date(reDateObj.getTime() + (selectedMed?.shelfLifeDays || 0) * 24 * 60 * 60 * 1000);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const diffTime = expDateObj.getTime() - today.getTime();
  const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  const isExpired = daysRemaining <= 0;

  return (
    <main className="wrap stack">
      <header className="page-head">
        <h1>
 {' '}
          {isAr
            ? 'حاسبة جرعات الأطفال الشاملة: شراب وحقن ولبوس ونقط وأقراص'
            : 'Comprehensive Pediatric Dosing: Syrup, Injections, Suppositories, Drops & Tablets'}
        </h1>
        <p className="muted">
          {isAr
            ? 'حاسبة مساعدة لحساب حجم جرعة شراب الأطفال بالسيرنجة (مل) حسب الوزن والتركيز اللي تأكدهم بنفسك — مش بديل عن توجيه طبيب الأطفال أو الصيدلي، والجرعة النهائية من نشرة المستحضر أو الطبيب.'
            : 'A calculation aid for weight-based oral syringe volumes (mL) using the weight and bottle strength you confirm — not a substitute for a pediatrician or pharmacist; the final dose comes from the product leaflet or physician.'}
        </p>
      </header>

      {/* Drug Selection Card */}
      <section className="card stack">
 <h2> {isAr ? '1. اختر دواء الشراب لحساب الجرعة بالسنتي (مل):': '1. Select Pediatric Syrup / Suspension:'}</h2>
        <div className="field-group">
          <SmartNativeSelect
            className="select-input"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            aria-label="Select Pediatric Suspension"
          >
            <option value="">
              {isAr
                ? '— اختر الدواء والتركيز المكتوبين على الزجاجة اللي في إيدك —'
                : '— Choose the medicine and strength printed on your bottle —'}
            </option>
            {PEDIATRIC_SUSPENSIONS.map((med) => (
              <option key={med.id} value={med.id}>
                {pick(med.tradeName, lang)} — ({pick(med.genericName, lang)})
              </option>
            ))}
          </SmartNativeSelect>
        </div>

        {/* Live 26,572 DAWAYA Pediatric Syrup Lookup */}
        <div style={{ marginTop: '10px', paddingTop: '12px', borderTop: '1px solid var(--line)'}}>
          <label className="small"style={{ fontWeight: 700, display: 'block', marginBottom: '6px'}}>
 <Icon name="search" size={15} style={{ verticalAlign: "-0.15em" }} /> {isAr ? 'أو ابحث في جميع أدوية الشراب والنقط للأطفال في قاعدة دوايا (26,572+ دواء):': 'Or search all pediatric syrups & drops in DAWAYA (26,572+ DB):'}
          </label>
          <input
            type="search"
            value={pedQuery}
            onChange={(e) => setPedQuery(e.target.value)}
            placeholder={isAr ? 'اكتب اسم الشراب أو النقط...': 'Type syrup or drops name (e.g. Cetal, Brufen, Telfast, Ventolin)...'}
          />
          {pedDawayaMatches.length > 0 && (
            <div className="grid"style={{ marginTop: '10px'}}>
              {pedDawayaMatches.map((it) => (
                <Link
                  key={it.i}
                  to={`/medicine/${it.i}`}
                  className="subcard"
                  style={{ textDecoration: 'none', color: 'inherit', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}
                >
                  <div>
                    <b>{isAr ? it.a || it.n : it.n}</b>
                    <div className="small muted">{it.g} · {it.s}</div>
                  </div>
 <span className="badge approved">{it.p ? `${it.p} EGP`: ''}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* SECTION 1: Weight-Based Syringe Volume Calculator */}
      <section className="card stack highlight-card">
        <div className="card-head-row">
          <div>
 <h2> {isAr ? '2. حاسبة جرعة الطفل بالسيرنجة بالملليلتر (ml):': '2. Weight-Based Syringe Dosing Calculator:'}</h2>
            <p className="small muted">
              {isAr
                ? 'تحسب حجم الجرعة بالمل من الوزن والتركيز اللي تدخلهم وتأكدهم — راجع النتيجة مع الصيدلي أو طبيب الأطفال قبل الإعطاء.'
                : 'Calculates the dose volume in mL from the weight and strength you enter and confirm — verify with a pharmacist or pediatrician before giving.'}
            </p>
          </div>
          {selectedMed && (
            <span className="cat-pill safe">
              {effectiveDosesPerDay}{' '}
              {isAr
                ? `مرات يومياً (كل ${effectiveFrequencyHours} ساعة)`
                : `times daily (every ${effectiveFrequencyHours}h)`}
            </span>
          )}
        </div>

        <div className="calc-inputs-row">
          <div className="field-group">
            <label><b>{isAr ? 'وزن الطفل بالكيلوجرام (كجم):': 'Child Weight (kg):'}</b></label>
            <input
              type="number"
              inputMode="decimal"
              min={1}
              max={60}
              step={0.5}
              placeholder={isAr ? 'أدخل وزن الطفل بالكيلوجرام (مثلاً: 12)': 'Enter child weight in kg (e.g. 12)'}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              className="number-input"
            />
            <div className="row wrapRow"style={{ gap: '6px', marginTop: '8px'}}>
              <span className="small muted">{isAr ? 'اختيار سريع:': 'Quick pick:'}</span>
              {[5, 8, 10, 12, 15, 20, 25].map((w) => (
                <button
                  key={w}
                  type="button"
                  className={'chip '+ (weightInput === String(w) ? 'on': '')}
                  style={{ padding: '2px 10px', fontSize: '0.8rem'}}
                  onClick={() => setWeightInput(String(w))}
                >
                  {w} {isAr ? 'كجم': 'kg'}
                </button>
              ))}
            </div>
          </div>

          {selectedMed?.highDoseMgPerKgPerDay && (
            <div className="field-group checkbox-group">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={useHighDose}
                  onChange={(e) => setUseHighDose(e.target.checked)}
                />
                <span>
                  {isAr
                    ? 'الجرعة القصوى الموصوفة طبياً (حسب إرشاد طبيب الأطفال)'
                    : 'Maximum Pediatric Regimen (under pediatrician direction)'}
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Mandatory confirmation of weight + bottle concentration */}
        {selectedMed && (
          <label
            className="checkbox-label"
            style={{
              display: 'flex',
              gap: '8px',
              alignItems: 'flex-start',
              padding: '12px 14px',
              borderRadius: '12px',
              background: '#fffbeb',
              border: '1.5px solid #f59e0b',
              fontWeight: 700,
              lineHeight: 1.6,
            }}
          >
            <input
              type="checkbox"
              checked={confirmed}
              disabled={!weightValid}
              onChange={(e) => setConfirmedKey(e.target.checked ? confirmKey : '')}
              style={{ marginTop: '4px' }}
            />
            <span>
              {isAr
                ? `أؤكد إن وزن الطفل الحالي ${weightValid ? weightKg : '—'} كجم، وإن الزجاجة اللي في إيدي هي ${pick(selectedMed.tradeName, lang)} بتركيز ${selectedMed.concentrationMgPer5ml} مجم/5 مل${selectedMed.basisNote ? ` (${pick(selectedMed.basisNote, lang)})` : ''}. فاهم إن النتيجة حساب مساعد ومش بديل عن توجيه طبيب الأطفال أو الصيدلي.`
                : `I confirm the child's current weight is ${weightValid ? weightKg : '—'} kg and the bottle in my hand is ${pick(selectedMed.tradeName, lang)} at ${selectedMed.concentrationMgPer5ml} mg/5 mL${selectedMed.basisNote ? ` (${pick(selectedMed.basisNote, lang)})` : ''}. I understand this is a calculation aid, not a substitute for a pediatrician's or pharmacist's direction.`}
            </span>
          </label>
        )}

        {!confirmed && (
          <div
            className="notice tip"
            style={{ padding: '12px 14px', borderRadius: '12px', fontWeight: 700, lineHeight: 1.65 }}
          >
            {isAr
              ? !selectedMed
                ? 'اختر الدواء والتركيز من الزجاجة الأول، وبعدين ادخل وزن الطفل الحالي وأكد الاتنين — الجرعة مش هتظهر قبل كده.'
                : !weightValid
                  ? 'ادخل وزن الطفل الحالي بالكيلوجرام (وزنه النهارده، مش وزن قديم أو تخمين)، وبعدين أكد الوزن وتركيز الزجاجة عشان تظهر الجرعة.'
                  : 'أكد الوزن وتركيز الزجاجة في الخانة اللي فوق عشان تظهر الجرعة.'
              : !selectedMed
                ? 'Choose the medicine and strength from your bottle first, then enter the current weight and confirm both — no dose is shown before that.'
                : !weightValid
                  ? "Enter the child's current weight in kg (today's weight, not an old or guessed one), then confirm weight and bottle strength to see the dose."
                  : 'Confirm the weight and bottle strength above to see the dose.'}
          </div>
        )}

        {/* Calculation Result Box — only after confirmation */}
        {selectedMed && confirmed && (
        <div className="dose-result-box">
          <div className="result-kpi-row">
            <div className="kpi-block highlight">
              <span className="kpi-sub">{isAr ? 'الجرعة في المرة الواحدة بالسيرنجة': 'Single Dose Volume'}</span>
              <span className="kpi-main">{singleDoseMl} <small>{isAr ? 'مل (سنتي)': 'ml'}</small></span>
              <span className="kpi-freq">
                {isAr ? `كل ${effectiveFrequencyHours} ساعة`: `Every ${effectiveFrequencyHours} hours`}
              </span>
            </div>

            <div className="kpi-block">
              <span className="kpi-sub">{isAr ? 'إجمالي المادة الفعالة باليوم': 'Total Daily Dose'}</span>
              <span className="kpi-val">{totalMgPerDay} <small>{isAr ? 'مجم/يوم': 'mg/day'}</small></span>
              <span className="kpi-sub">{singleDoseMg} {isAr ? 'مجم في كل جرعة': 'mg per dose'}</span>
            </div>

            <div className="kpi-block">
              <span className="kpi-sub">{isAr ? 'تركيز الزجاجة': 'Bottle Strength'}</span>
              <span className="kpi-val">{selectedMed.concentrationMgPer5ml} <small>{isAr ? 'مجم / 5 مل': 'mg / 5ml'}</small></span>
              <span className="kpi-sub">{pick(selectedMed.genericName, lang)}</span>
            </div>
          </div>

          <div
            role="note"
            style={{
              marginTop: '12px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: '#fef2f2',
              border: '1.5px solid #ef4444',
              color: '#991b1b',
              fontWeight: 800,
              lineHeight: 1.65,
            }}
          >
            {isAr
              ? `الحد الأقصى اليومي في الحاسبة لوزن ${weightKg} كجم: ${maxMgPerDay} مجم/يوم (${maxMgPerKgPerDay} مجم/كجم/يوم) — ما تتجاوزهوش أبداً، واحسب أي جرعة من منتج تاني فيه نفس المادة ضمن الحد ده. لو الحرارة أو الأعراض مستمرة أو الطفل أقل من 3 شهور، راجع طبيب أطفال قبل أي جرعة.`
              : `Calculator daily maximum at ${weightKg} kg: ${maxMgPerDay} mg/day (${maxMgPerKgPerDay} mg/kg/day) — never exceed it, and count any dose from another product with the same ingredient toward it. If fever/symptoms persist, or the child is under 3 months, see a pediatrician before any dose.`}
          </div>

          {selectedMed.basisNote && <p className="small" style={{ fontWeight: 800 }}>{pick(selectedMed.basisNote, lang)}</p>}
          {oral?.capped && <p className="small" style={{ fontWeight: 800 }}>{isAr ? 'النتيجة واقفة عند سقف أمان الحاسبة (جرعة مفردة/يوم) ومش هتزيد عنه.' : 'Result is held at the calculator safety cap (single/daily) and will not exceed it.'}</p>}
          <VisualDosingSyringe doseMl={singleDoseMl} isAr={isAr} />

          {/* 1-Tap WhatsApp Mother Dose Button */}
          <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                isAr
 ? `جرعة ${pick(selectedMed.tradeName, lang)} للطفل (وزن ${weightInput} كجم):\n• الجرعة بالسيرنجة: ${singleDoseMl} مل (سنتي) كل ${effectiveFrequencyHours} ساعات عند اللزوم.\n• التركيز: ${selectedMed.concentrationMgPer5ml} مجم/5مل (${pick(selectedMed.genericName, lang)}).\n• الحد الأقصى اليومي: ${maxMgPerDay} مجم/يوم — ما تتجاوزهوش، وانتبهي لتكرار نفس المادة في منتجات تانية.\n• نصيحة: ${pick(selectedMed.specialNursingTip, lang)}\n• راجعي طبيب الأطفال أو الصيدلي قبل الإعطاء.\n منصة دوايا: https://dawaya.online/#/pediatric-helper`
 : `Dose for ${pick(selectedMed.tradeName, lang)} (Weight: ${weightInput} kg):\n• Syringe Dose: ${singleDoseMl} mL every ${effectiveFrequencyHours}h as needed.\n• Strength: ${selectedMed.concentrationMgPer5ml} mg/5mL.\n• Daily maximum: ${maxMgPerDay} mg/day — do not exceed; watch for the same ingredient in other products.\n• Tip: ${pick(selectedMed.specialNursingTip, lang)}\n• Check with a pediatrician or pharmacist before giving.\n DAWAYA: https://dawaya.online/#/pediatric-helper`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
              style={{ background: '#84301A', color: '#fff', fontWeight: 800, flex: '1 1 220px', textAlign: 'center'}}
            >
 {isAr ? 'إرسال الجرعة للأم على واتساب': 'Send Dose to Mother on WhatsApp'}
            </a>
          </div>

          <div className="nursing-tip-banner"style={{ marginTop: '14px'}}>
 <b> {isAr ? 'نصيحة صيدلانية وتمريضية هامة:': 'Important Pediatric Dosing Tip:'}</b>{' '}
            {pick(selectedMed.specialNursingTip, lang)}
          </div>
        </div>
        )}
      </section>


      <PediatricForms isAr={isAr} weightKg={weightValid ? weightKg : 0} />

      {/* Egyptian Antipyretic Safety Guide Card */}
      <section className="card stack"style={{ borderInlineStart: '4px solid #84301A'}}>
 <h2> {isAr ? 'دليل الأمان الطبي لخوافض الحرارة للأطفال في مصر:': 'Egyptian Pediatric Antipyretic Safety Matrix:'}</h2>
        <div className="grid">
          <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(22, 163, 74, 0.08)', border: '1px solid rgba(22, 163, 74, 0.25)'}}>
            <strong style={{ color: '#15803d', display: 'block', marginBottom: '4px'}}>
 {isAr ? 'باراسيتامول (سيتال / بيرال / بارامول)': 'Paracetamol (Cetal / Pyral)'}
            </strong>
            <p className="small"style={{ margin: 0 }}>
              {isAr
 ? 'حديث الولادة أو رضيع أقل من 3 شهور: ما تديلوش من نفسك — الحرارة في السن ده محتاجة تقييم طبيب أطفال الأول. للأكبر: عادة 10–15 مجم/كجم للجرعة عند اللزوم، بحد أقصى 60 مجم/كجم/يوم، مع حساب أي باراسيتامول من منتجات تانية.'
 : 'Newborns and infants under 3 months: do not give on your own — fever at this age needs pediatric assessment first. For older children: usually 10–15 mg/kg/dose as needed, max 60 mg/kg/day, counting paracetamol from any other product.'}
            </p>
          </div>

          <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(217, 119, 6, 0.08)', border: '1px solid rgba(217, 119, 6, 0.25)'}}>
            <strong style={{ color: '#b45309', display: 'block', marginBottom: '4px'}}>
 {isAr ? 'إيبوبروفين (بروفين / بروف)': 'Ibuprofen (Brufen / Prof)'}
            </strong>
            <p className="small"style={{ margin: 0 }}>
              {isAr
 ? 'لا يُستخدم عادة قبل عمر 6 أشهر إلا بتوجيه طبيب. بعد كده الجرعة بالوزن وحسب نشرة المستحضر، ويُفضل بعد الرضاعة أو الأكل، ويتجنب مع الجفاف أو قلة البول.'
 : 'Not usually used under 6 months except on a physician\'s direction. After that, dose by weight per the product leaflet, preferably after milk/food, and avoid in dehydration or low urine output.'}
            </p>
          </div>

          <div style={{ padding: '12px', borderRadius: '12px', background: 'rgba(220, 38, 38, 0.08)', border: '1px solid rgba(220, 38, 38, 0.25)'}}>
            <strong style={{ color: '#b91c1c', display: 'block', marginBottom: '4px'}}>
 {isAr ? 'ديكلوفيناك (دولفين / كتافلاي)': 'Diclofenac (Dolphin / Catafly)'}
            </strong>
            <p className="small"style={{ margin: 0 }}>
              {isAr
 ? 'ممنوع قبل عمر سنة كاملة (12 شهراً) ويُعطى بدقة تحت إشراف الطبيب لأقصر مدة ممكنة عند الحرارة الشديدة فقط.'
 : 'Strictly prohibited under 1 year of age. Use strictly under pediatrician supervision for high persistent fevers.'}
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 2: Storage & Shelf-Life Tracker */}
      {selectedMed && (
      <section className="card stack">
 <h2> {isAr ? '3. متتبع صلاحية الزجاجة بعد الفتح أو الحل:': '3. Opened Bottle Shelf-Life & Storage Tracker:'}</h2>
        <div className="calc-inputs-row">
          <div className="field-group">
            <label><b>{isAr ? 'تاريخ فتح الزجاجة أو حلها بالماء:': 'Date Bottle Opened / Reconstituted:'}</b></label>
            <input
              type="date"
              value={reconstitutedDate}
              onChange={(e) => setReconstitutedDate(e.target.value)}
            />
          </div>
          <div className="subcard"style={{ flex: 1 }}>
            <div>
              <b>{isAr ? 'حالة صلاحية الزجاجة الحالية:': 'Current Bottle Status:'}</b>{' '}
              {isExpired ? (
                <span className="badge danger">{isAr ? 'منتهية الصلاحية — تخلص منها فوراً': 'Expired — Discard Immediately'}</span>
              ) : (
                <span className="badge approved">
                  {isAr ? `صالحة للاستخدام (متبقي ${daysRemaining} يوم)`: `Valid (${daysRemaining} days left)`}
                </span>
              )}
            </div>
            <p className="small muted"style={{ marginTop: '6px', marginBottom: 0 }}>
              {pick(selectedMed.storageNote, lang)}
            </p>
          </div>
        </div>
      </section>
      )}

      {/* SECTION 3: Step-by-Step Guide */}
      <section className="card stack">
 <h2> {isAr ? '4. القواعد الذهبية لإعطاء شراب الأطفال بأمان:': '4. Golden Rules for Safe Pediatric Liquid Dosing:'}</h2>
        <div className="grid">
          {RECONSTITUTION_STEPS.map((st) => (
            <div key={st.stepNumber} className="subcard stack">
              <div style={{ fontWeight: 800, fontSize: '1.02rem'}}>
                <Icon name={glyphName(st.icon)} size={18} style={{ verticalAlign: '-0.15em', marginInlineEnd: 4 }} /> {st.stepNumber}. {pick(st.title, lang)}
              </div>
              <p className="small"style={{ margin: 0 }}>{pick(st.instruction, lang)}</p>
              <div className="small"style={{ color: '#b45309', fontWeight: 700 }}>
 <Icon name="triangleAlert" size={15} style={{ verticalAlign: "-0.15em" }} /> {pick(st.nursingWarning, lang)}
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
