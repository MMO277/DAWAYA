import { useMemo, useState } from 'react';
import { SmartNativeSelect } from './SmartChoiceSelect';
import { injectionCheck, suppositoryOptions, dropsDose, tabletDose } from './pediatricDoseCore.mjs';

type Form = 'injection' | 'suppository' | 'drops' | 'tablet';
const num = (s: string) => parseFloat(s) || 0;

const field = (label: string, value: string, set: (v: string) => void, ph = '') => (
  <div className="field-group" key={label}>
    <label><b>{label}</b></label>
    <input type="number" inputMode="decimal" min={0} step="any" value={value} placeholder={ph}
      onChange={(e) => set(e.target.value)} className="number-input" />
  </div>
);

export default function PediatricForms({ isAr, weightKg }: { isAr: boolean; weightKg: number }) {
  const [form, setForm] = useState<Form>('injection');
  const [confirmedKey, setConfirmedKey] = useState('');
  // injection (verification of an already-prescribed dose)
  const [drug, setDrug] = useState('');
  const [route, setRoute] = useState('IV');
  const [basis, setBasis] = useState<'perDose' | 'perDay'>('perDay');
  const [prescribed, setPrescribed] = useState('');
  const [doses, setDoses] = useState('2');
  const [vialMg, setVialMg] = useState('');
  const [diluent, setDiluent] = useState('');
  const [finalVol, setFinalVol] = useState('');
  const [dilutionFinal, setDilutionFinal] = useState('');
  const [capKg, setCapKg] = useState('');
  const [capDay, setCapDay] = useState('');
  const [checks, setChecks] = useState({ allergy: false, lastDose: false, label: false });
  // suppository / drops / tablet
  const [targetMgKg, setTargetMgKg] = useState('');
  const [strengths, setStrengths] = useState('125,250');
  const [doseMg, setDoseMg] = useState('');
  const [mgPerMl, setMgPerMl] = useState('');
  const [dropsPerMl, setDropsPerMl] = useState('');
  const [tabletMg, setTabletMg] = useState('');
  const [scored, setScored] = useState(false);

  const stateKey = JSON.stringify([form, weightKg, drug, route, basis, prescribed, doses, vialMg, diluent, finalVol, dilutionFinal, capKg, capDay, targetMgKg, strengths, doseMg, mgPerMl, dropsPerMl, tabletMg, scored]);
  const confirmed = confirmedKey === stateKey && weightKg > 0 && weightKg <= 60
    && (form !== 'injection' || (drug.trim() !== '' && checks.allergy && checks.lastDose && checks.label));

  const inj = useMemo(() => injectionCheck({
    weightKg, prescribedMgPerKg: num(prescribed), basis, dosesPerDay: num(doses),
    vialMg: num(vialMg), diluentAddedMl: num(diluent), finalVolumeMl: num(finalVol),
    maxMgPerKgPerDay: num(capKg), maxMgPerDay: num(capDay), dilutionFinalMl: num(dilutionFinal),
  }), [weightKg, prescribed, basis, doses, vialMg, diluent, finalVol, capKg, capDay, dilutionFinal]);
  const sup = useMemo(() => suppositoryOptions({
    weightKg, targetMgPerKg: num(targetMgKg),
    strengthsMg: strengths.split(/[,\s]+/).map(Number).filter(Boolean),
  }), [weightKg, targetMgKg, strengths]);
  const drp = useMemo(() => dropsDose({ doseMg: num(doseMg), mgPerMl: num(mgPerMl), dropsPerMl: num(dropsPerMl) }), [doseMg, mgPerMl, dropsPerMl]);
  const tab = useMemo(() => tabletDose({ doseMg: num(doseMg), tabletMg: num(tabletMg), scored }), [doseMg, tabletMg, scored]);

  const warnText: Record<string, [string, string]> = {
    overMgPerKgPerDay: ['تجاوز الحد الأقصى مجم/كجم/يوم المُدخل — لا تُعطَ الجرعة وراجع الواصف.', 'Exceeds the entered mg/kg/day maximum — do not give; check with the prescriber.'],
    overMgPerDay: ['تجاوز الحد الأقصى المطلق مجم/يوم المُدخل — لا تُعطَ الجرعة وراجع الواصف.', 'Exceeds the entered absolute mg/day maximum — do not give; check with the prescriber.'],
    drawExceedsVial: ['حجم السحب أكبر من حجم الفيال النهائي — فيه خطأ في الأرقام.', 'Draw volume exceeds the vial final volume — an input is wrong.'],
    finalLessThanDiluent: ['الحجم النهائي أقل من المذيب المضاف — مستحيل، راجع النشرة.', 'Final volume is less than diluent added — impossible; recheck the leaflet.'],
  };

  return (
    <section className="card stack highlight-card">
      <h2>{isAr ? 'الحقن واللبوس والنقط والأقراص (تحقق حسابي آمن):' : 'Injections, suppositories, drops & tablets (safe check):'}</h2>
      <p className="small muted">
        {isAr
          ? 'الحقن هنا تحقق من جرعة موصوفة أصلًا من الطبيب — الحاسبة ما بتقترحش جرعة حقنة للأهل. ادخل وزن الطفل الحالي فوق، واختار الشكل، وأكد البيانات قبل ما تظهر أي نتيجة.'
          : 'Injections here verify a dose already prescribed by a physician — this never suggests an injection dose to parents. Enter current weight above, choose the form, and confirm before any result shows.'}
      </p>
      <div className="field-group">
        <SmartNativeSelect className="select-input" value={form} onChange={(e) => setForm(e.target.value as Form)} aria-label="Dosage form">
          <option value="injection">{isAr ? 'حقنة — تحقق من جرعة موصوفة (حل وتخفيف وسحب)' : 'Injection — verify prescribed dose (reconstitution/dilution/draw)'}</option>
          <option value="suppository">{isAr ? 'لبوس — مطابقة قوة كاملة من غير تقطيع' : 'Suppository — whole-strength match, never cut'}</option>
          <option value="drops">{isAr ? 'نقط فموية — بالملليلتر من التركيز' : 'Oral drops — mL from concentration'}</option>
          <option value="tablet">{isAr ? 'أقراص — مطابقة عدد صحيح/نصف مقسوم فقط' : 'Tablets — exact whole/scored-half only'}</option>
        </SmartNativeSelect>
      </div>

      {form === 'injection' && (
        <>
          <div className="calc-inputs-row">
            <div className="field-group">
              <label><b>{isAr ? 'اسم الدواء كما في الروشتة:' : 'Drug name as prescribed:'}</b></label>
              <input value={drug} onChange={(e) => setDrug(e.target.value)} placeholder={isAr ? 'مثال: سيفترياكسون' : 'e.g. Ceftriaxone'} />
            </div>
            <div className="field-group">
              <label><b>{isAr ? 'طريق الإعطاء:' : 'Route:'}</b></label>
              <SmartNativeSelect className="select-input" value={route} onChange={(e) => setRoute(e.target.value)} aria-label="Route">
                <option value="IV">{isAr ? 'وريدي IV' : 'IV'}</option>
                <option value="IM">{isAr ? 'عضل IM' : 'IM'}</option>
              </SmartNativeSelect>
            </div>
            <div className="field-group">
              <label><b>{isAr ? 'الجرعة الموصوفة محسوبة على:' : 'Prescribed dose basis:'}</b></label>
              <SmartNativeSelect className="select-input" value={basis} onChange={(e) => setBasis(e.target.value as 'perDose' | 'perDay')} aria-label="Basis">
                <option value="perDay">{isAr ? 'مجم/كجم/يوم' : 'mg/kg/day'}</option>
                <option value="perDose">{isAr ? 'مجم/كجم/جرعة' : 'mg/kg/dose'}</option>
              </SmartNativeSelect>
            </div>
          </div>
          <div className="calc-inputs-row">
            {field(isAr ? `الجرعة الموصوفة (${basis === 'perDay' ? 'مجم/كجم/يوم' : 'مجم/كجم/جرعة'}):` : 'Prescribed dose:', prescribed, setPrescribed)}
            {field(isAr ? 'عدد الجرعات في اليوم:' : 'Doses per day:', doses, setDoses)}
            {field(isAr ? 'قوة الفيال (مجم):' : 'Vial strength (mg):', vialMg, setVialMg)}
          </div>
          <div className="calc-inputs-row">
            {field(isAr ? 'المذيب المضاف للحل (مل) — من النشرة:' : 'Diluent added (mL) — from leaflet:', diluent, setDiluent)}
            {field(isAr ? 'الحجم النهائي بعد الحل (مل) — بعد إزاحة البودرة:' : 'Final volume after reconstitution (mL):', finalVol, setFinalVol)}
            {field(isAr ? 'حجم التخفيف النهائي للتسريب (مل) — اختياري:' : 'Final dilution volume (mL) — optional:', dilutionFinal, setDilutionFinal)}
          </div>
          <div className="calc-inputs-row">
            {field(isAr ? 'الحد الأقصى (مجم/كجم/يوم) — من النشرة:' : 'Maximum (mg/kg/day) — from leaflet:', capKg, setCapKg)}
            {field(isAr ? 'الحد الأقصى المطلق (مجم/يوم):' : 'Absolute maximum (mg/day):', capDay, setCapDay)}
          </div>
          {([
            ['allergy', isAr ? 'راجعت حساسية الطفل للدواء ومجموعته.' : 'Checked allergy to this drug/class.'],
            ['lastDose', isAr ? 'راجعت تاريخ ووقت آخر جرعة من نفس المادة.' : 'Checked date/time of the last dose of this ingredient.'],
            ['label', isAr ? 'أؤكد الدواء والتركيز والطريق والداعي من الروشتة والنشرة، وإن الليدوكايين (لو مستخدم لحقن العضل) لا يُعطى وريديًا أبدًا، وتوافق المحاليل حسب نشرة الدواء.' : 'I confirm drug, strength, route and indication from prescription/leaflet; lidocaine (if used IM) is never IV, and solution compatibility follows the leaflet.'],
          ] as const).map(([k, label]) => (
            <label key={k} className="checkbox-label" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', lineHeight: 1.6 }}>
              <input type="checkbox" checked={checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} style={{ marginTop: 4 }} />
              <span>{label}</span>
            </label>
          ))}
        </>
      )}

      {form === 'suppository' && (
        <>
          <div className="calc-inputs-row">
            {field(isAr ? 'الهدف الموصوف (مجم/كجم/جرعة):' : 'Prescribed target (mg/kg/dose):', targetMgKg, setTargetMgKg)}
            <div className="field-group">
              <label><b>{isAr ? 'قوى اللبوس المتاحة (مجم، بفواصل):' : 'Available strengths (mg, comma-separated):'}</b></label>
              <input value={strengths} onChange={(e) => setStrengths(e.target.value)} />
            </div>
          </div>
          <p className="small" style={{ fontWeight: 700 }}>{isAr ? 'ممنوع تقطيع اللبوس لعمل جرعة جزئية — توزيع المادة قد لا يكون متساويًا. الحاسبة تعرض الفرق فقط والاختيار للطبيب/الصيدلي.' : 'Never cut a suppository for a partial dose — distribution may be uneven. This only shows differences; choice is the physician/pharmacist.'}</p>
        </>
      )}

      {form === 'drops' && (
        <div className="calc-inputs-row">
          {field(isAr ? 'الجرعة الموصوفة (مجم):' : 'Prescribed dose (mg):', doseMg, setDoseMg)}
          {field(isAr ? 'تركيز النقط (مجم/مل) من العبوة:' : 'Concentration (mg/mL) from bottle:', mgPerMl, setMgPerMl)}
          {field(isAr ? 'نقط/مل من نشرة المنتج نفسه — اختياري:' : 'Drops/mL from this product leaflet — optional:', dropsPerMl, setDropsPerMl)}
        </div>
      )}

      {form === 'tablet' && (
        <>
          <div className="calc-inputs-row">
            {field(isAr ? 'الجرعة الموصوفة (مجم):' : 'Prescribed dose (mg):', doseMg, setDoseMg)}
            {field(isAr ? 'قوة القرص (مجم):' : 'Tablet strength (mg):', tabletMg, setTabletMg)}
          </div>
          <label className="checkbox-label" style={{ display: 'flex', gap: 8 }}>
            <input type="checkbox" checked={scored} onChange={(e) => setScored(e.target.checked)} />
            <span>{isAr ? 'القرص مقسوم بخط والنشرة تسمح بالنصف (من غير سحق إلا لو النشرة سمحت).' : 'Tablet is scored and leaflet allows halves (no crushing unless leaflet allows).'}</span>
          </label>
        </>
      )}

      <label className="checkbox-label" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, background: '#fffbeb', border: '1.5px solid #f59e0b', fontWeight: 700, lineHeight: 1.6 }}>
        <input type="checkbox" checked={confirmed} disabled={!(weightKg > 0 && weightKg <= 60)}
          onChange={(e) => setConfirmedKey(e.target.checked ? stateKey : '')} style={{ marginTop: 4 }} />
        <span>{isAr
          ? `أؤكد وزن الطفل الحالي ${weightKg > 0 ? weightKg : '—'} كجم وكل الأرقام المدخلة من الروشتة والعبوة والنشرة. النتيجة تحقق حسابي ومش بديل عن الطبيب أو الصيدلي، والعمر ووظائف الكلى/الكبد والحساسية والجفاف قد تغيّر القرار.`
          : `I confirm current weight ${weightKg > 0 ? weightKg : '—'} kg and every entered number from prescription, package and leaflet. This is an arithmetic check, not a substitute for physician/pharmacist; age, kidney/liver function, allergy and dehydration can change the decision.`}</span>
      </label>

      {!confirmed && (
        <div className="notice tip" style={{ padding: '12px 14px', borderRadius: 12, fontWeight: 700, lineHeight: 1.65 }}>
          {isAr ? 'النتيجة مش هتظهر قبل إدخال الوزن الحالي فوق وتأكيد كل البيانات.' : 'No result is shown before current weight (above) and confirmation of all inputs.'}
        </div>
      )}

      {confirmed && form === 'injection' && inj && (
        <div className="dose-result-box">
          <p style={{ fontWeight: 800, lineHeight: 1.8 }}>
            {isAr
              ? `${drug} ${route}: الجرعة الواحدة ${inj.singleMg} مجم (${inj.mgPerKgPerDay} مجم/كجم/يوم، إجمالي ${inj.totalMgPerDay} مجم/يوم). التركيز بعد الحل = ${vialMg} ÷ ${inj.finalVolumeMl} = ${inj.concentrationMgPerMl} مجم/مل. حجم السحب = ${inj.singleMg} ÷ ${inj.concentrationMgPerMl} = ${inj.drawMl} مل.`
              : `${drug} ${route}: single dose ${inj.singleMg} mg (${inj.mgPerKgPerDay} mg/kg/day, total ${inj.totalMgPerDay} mg/day). Concentration = ${vialMg} ÷ ${inj.finalVolumeMl} = ${inj.concentrationMgPerMl} mg/mL. Draw = ${inj.drawMl} mL.`}
            {inj.displacementMl !== null && (isAr
              ? ` المذيب المضاف ${inj.diluentAddedMl} مل والحجم النهائي ${inj.finalVolumeMl} مل (إزاحة بودرة ${inj.displacementMl} مل) — التركيز محسوب على النهائي.`
              : ` Diluent added ${inj.diluentAddedMl} mL, final ${inj.finalVolumeMl} mL (displacement ${inj.displacementMl} mL) — concentration uses final volume.`)}
            {inj.dilution && (isAr
              ? ` بعد التخفيف لحجم نهائي ${inj.dilution.finalMl} مل: التركيز ${inj.dilution.concentrationMgPerMl} مجم/مل (أضف نحو ${inj.dilution.addMl} مل محلول متوافق حسب النشرة، ومدة الإعطاء من النشرة).`
              : ` Diluted to ${inj.dilution.finalMl} mL: ${inj.dilution.concentrationMgPerMl} mg/mL (add about ${inj.dilution.addMl} mL compatible solution per leaflet; administration time per leaflet).`)}
          </p>
          {inj.warnings.map((w) => (
            <div key={w} role="alert" style={{ padding: '12px 14px', borderRadius: 12, background: '#fef2f2', border: '1.5px solid #ef4444', color: '#991b1b', fontWeight: 800, lineHeight: 1.65 }}>
              {warnText[w]?.[isAr ? 0 : 1] || w}
            </div>
          ))}
        </div>
      )}
      {confirmed && form === 'suppository' && sup && (
        <div className="dose-result-box">
          <p style={{ fontWeight: 800 }}>{isAr ? `الهدف الحسابي: ${sup.targetMg} مجم. القوى الكاملة المتاحة:` : `Arithmetic target: ${sup.targetMg} mg. Whole strengths:`}</p>
          <ul>{sup.options.map((o) => <li key={o.strengthMg}>{o.strengthMg} {isAr ? 'مجم' : 'mg'} ({o.diffMg >= 0 ? '+' : ''}{o.diffMg} {isAr ? 'مجم' : 'mg'}، {o.diffPct >= 0 ? '+' : ''}{o.diffPct}%)</li>)}</ul>
          <p className="small">{isAr ? 'لا تختار من نفسك بين قوة أقل أو أعلى، وراجع مجموع المادة في اليوم من كل الأشكال.' : 'Do not choose lower/higher yourself; count the ingredient total for the day across all forms.'}</p>
        </div>
      )}
      {confirmed && form === 'drops' && drp && (
        <div className="dose-result-box"><p style={{ fontWeight: 800 }}>
          {isAr ? `الحجم = ${drp.ml} مل بالسرنجة/القطارة المدرجة.` : `Volume = ${drp.ml} mL by graduated syringe/dropper.`}
          {drp.drops !== null
            ? (isAr ? ` يعادل نحو ${drp.drops} نقطة بقطارة هذا المنتج فقط.` : ` About ${drp.drops} drops with this product's dropper only.`)
            : (isAr ? ' عدد النقط لا يُحسب إلا لو نشرة المنتج ذكرت نقط/مل لقطارته.' : ' Drop count is not calculated unless the product leaflet states drops/mL.')}
        </p></div>
      )}
      {confirmed && form === 'tablet' && tab && (
        <div className="dose-result-box"><p style={{ fontWeight: 800 }}>
          {tab.usable
            ? (isAr ? `العدد المطابق: ${tab.tablets} قرص.` : `Exact count: ${tab.tablets} tablet(s).`)
            : (isAr ? `الحساب ${tab.exactTablets} قرص — غير مطابق لقوة كاملة${scored ? '/نصف مقسوم' : ''}، فلا تكسر أو تسحق؛ راجع الطبيب/الصيدلي لشكل أو تركيز مناسب.` : `Arithmetic is ${tab.exactTablets} tablets — not an exact whole${scored ? '/scored-half' : ''}; do not split/crush, ask physician/pharmacist for a suitable form/strength.`)}
        </p></div>
      )}
    </section>
  );
}
