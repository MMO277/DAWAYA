import Icon from './Icon';
import React, { useMemo, useState } from 'react';
import { SheetMedRef, SheetRowPlan, countSheetPlan } from './pharmacySheetImportPlan';

export interface PharmacySheetImportReviewProps {
  fileName: string;
  plan: SheetRowPlan[];
  suggest: (query: string, limit: number) => SheetMedRef[];
  onResolve: (line: number, med: SheetMedRef) => void;
  onSkip: (line: number) => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** Warning shown above the table, e.g. a column the importer does not apply. */
  notice?: string;
}

const KIND_META: Record<string, { label: string; bg: string; color: string }> = {
  barcode: { label: 'بالباركود', bg: '#D1FAE5', color: '#065F46'},
  exact: { label: 'بالاسم بالظبط', bg: '#D1FAE5', color: '#065F46'},
  fuzzy: { label: 'تشابه عالي', bg: '#E0F2FE', color: '#075985'},
  mapped: { label: 'اختيارك', bg: '#EDE9FE', color: '#5B21B6'},
  review: { label: 'يحتاج قرارك', bg: '#FEF3C7', color: '#92400E'},
  unmatched: { label: 'مفيش مطابقة', bg: '#FEE2E2', color: '#991B1B'},
  ignored: { label: 'متجاهَل', bg: '#F1F5F9', color: '#475569'},
};

export default function PharmacySheetImportReview({
  fileName,
  plan,
  suggest,
  onResolve,
  onSkip,
  onConfirm,
  onCancel,
  notice,
}: PharmacySheetImportReviewProps) {
  const [pickerLine, setPickerLine] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const counts = useMemo(() => countSheetPlan(plan), [plan]);
  // Rows the pharmacist must decide on, plus fuzzy rows that bound themselves so they stay
  // visible and can be overridden instead of changing stock without anyone seeing them.
  const unresolved = plan.filter((p) => p.kind === 'review'|| p.kind === 'unmatched');
  const needsEye = plan.filter((p) => p.kind === 'review'|| p.kind === 'unmatched'|| p.kind === 'fuzzy');
  const blocked = unresolved.length > 0;

  const pickerResults = useMemo(() => {
    const q = pickerQuery.trim();
    if (q.length < 2) return [];
    return suggest(q, 6);
  }, [pickerQuery, suggest]);

  const chip = (label: string, value: number, bg: string, color: string) => (
    <span style={{ background: bg, color, borderRadius: '999px', padding: '4px 11px', fontSize: '0.74rem', fontWeight: 900 }}>
      {label}: {value}
    </span>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.72)', zIndex: 120, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '18px', overflowY: 'auto'}}>
      <div className="card"style={{ width: '100%', maxWidth: '1060px', padding: '18px', borderRadius: '18px', background: '#FFFFFF', display: 'grid', gap: '12px'}}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
          <div>
            <div style={{ fontWeight: 900, fontSize: '1rem', color: '#0D1F38'}}>مراجعة استيراد المخزون قبل الحفظ</div>
            <div style={{ fontSize: '0.78rem', color: '#475569', fontWeight: 700 }}>
              {fileName} — لسه مفيش أي حاجة اتكتبت. راجع المطابقات وبعدين أكّد.
            </div>
          </div>
          <button type="button"onClick={onCancel} style={{ border: 'none', background: 'transparent', fontWeight: 900, fontSize: '1rem', cursor: 'pointer', color: '#475569'}}>
 ✕
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
          {chip('بالباركود', counts.barcode, '#D1FAE5', '#065F46')}
          {chip('بالاسم بالظبط', counts.exact, '#D1FAE5', '#065F46')}
          {chip('تشابه عالي', counts.fuzzy, '#E0F2FE', '#075985')}
          {counts.mapped > 0 && chip('اختيارك', counts.mapped, '#EDE9FE', '#5B21B6')}
          {chip('يحتاج قرارك', counts.review, '#FEF3C7', '#92400E')}
          {chip('مفيش مطابقة', counts.unmatched, '#FEE2E2', '#991B1B')}
          {chip('متجاهَل', counts.ignored, '#F1F5F9', '#475569')}
          {chip('هيتكتب', counts.willWrite, '#ECFDF5', '#065F46')}
        </div>

        {notice && (
          <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: '10px', padding: '9px 11px', fontSize: '0.78rem', fontWeight: 800 }}>
            {notice}
          </div>
        )}

        {needsEye.length > 0 && (
          <div style={{ border: '1.5px solid #F59E0B', background: '#FFFBEB', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px'}}>
            <div style={{ fontWeight: 900, fontSize: '0.86rem', color: '#92400E'}}>
              أصناف محتاجة عينك ({needsEye.length})
            </div>
            {needsEye.map((p) => (
              <div key={p.line} style={{ display: 'grid', gap: '6px', background: '#FFFFFF', border: '1px solid #FDE68A', borderRadius: '10px', padding: '9px 11px'}}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '6px', fontSize: '0.8rem', fontWeight: 800 }}>
                  <span>
                    سطر {p.line}: {p.row.medName || p.row.barcode}
                  </span>
                  <span style={{ color: p.kind === 'unmatched'? '#991B1B': '#92400E'}}>
                    {p.kind === 'unmatched'
                      ? 'مفيش صنف مطابق — مش هيتسجل'
                      : p.kind === 'fuzzy'
                        ? `اتطابق تلقائي على ${p.medName} (${Math.round(p.score * 100)}%) — هيتسجل`
                        : `أقرب صنف: ${p.suggestionName} (${Math.round(p.score * 100)}%) — مش هيتسجل من غير قرارك`}
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center'}}>
                  {p.suggestionId && (
                    <button
                      type="button"
                      onClick={() => onResolve(p.line, { i: p.suggestionId as string, a: p.suggestionName })}
                      style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
                    >
 <Icon name="check" size={15} style={{ verticalAlign: "-0.15em" }} /> اعتمد الاقتراح
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPickerLine(pickerLine === p.line ? null : p.line);
                      setPickerQuery(p.row.medName || '');
                    }}
                    style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
                  >
 <Icon name="search" size={15} style={{ verticalAlign: "-0.15em" }} /> اختار الصنف من الموسوعة
                  </button>
                  <button
                    type="button"
                    onClick={() => onSkip(p.line)}
                    style={{ background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
                  >
                    تجاهل السطر
                  </button>
                </div>
                {pickerLine === p.line && (
                  <div style={{ display: 'grid', gap: '6px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '9px'}}>
                    <input
                      type="text"
                      value={pickerQuery}
                      onChange={(e) => setPickerQuery(e.target.value)}
                      placeholder="اكتب اسم الدواء..."
                      style={{ border: '1.5px solid #CBD5E1', borderRadius: '9px', padding: '8px 10px', fontSize: '0.8rem', fontWeight: 700 }}
                    />
                    {pickerResults.length === 0 ? (
                      <div style={{ fontSize: '0.76rem', color: '#64748B', fontWeight: 700 }}>اكتب حرفين على الأقل من اسم الدواء.</div>
                    ) : (
                      pickerResults.map((m) => (
                        <button
                          key={m.i}
                          type="button"
                          onClick={() => {
                            onResolve(p.line, m);
                            setPickerLine(null);
                          }}
                          style={{ textAlign: 'right', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer'}}
                        >
                          {m.a || m.n} {m.b ? <span style={{ color: '#94A3B8'}} dir="ltr"> · {m.b}</span> : null}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div style={{ maxHeight: '430px', overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: '12px'}}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', textAlign: 'right'}}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', position: 'sticky', top: 0 }}>
                <th style={{ padding: '8px'}}>السطر</th>
                <th style={{ padding: '8px'}}>الصنف في الشيت</th>
                <th style={{ padding: '8px'}}>هيتسجل على</th>
                <th style={{ padding: '8px'}}>طريقة المطابقة</th>
                <th style={{ padding: '8px'}}>الرصيد</th>
                <th style={{ padding: '8px'}}>السعر</th>
              </tr>
            </thead>
            <tbody>
              {plan.map((p) => {
                const meta = KIND_META[p.kind];
                const bound = Boolean(p.medId) && p.kind !== 'ignored';
                return (
                  <tr key={p.line} style={{ borderBottom: '1px solid #F1F5F9', background: p.kind === 'ignored'? '#F8FAFC': 'transparent'}}>
                    <td style={{ padding: '7px 8px', color: '#64748B', fontWeight: 800 }}>{p.line}</td>
                    <td style={{ padding: '7px 8px', fontWeight: 800, color: '#0D1F38'}}>
                      {p.row.medName || '—'}
                      {p.row.barcode ? <span style={{ color: '#94A3B8', fontWeight: 600 }} dir="ltr"> · {p.row.barcode}</span> : null}
                    </td>
                    <td style={{ padding: '7px 8px', fontWeight: 800, color: bound ? '#138866': '#94A3B8'}}>{bound ? p.medName : '—'}</td>
                    <td style={{ padding: '7px 8px'}}>
                      <span style={{ background: meta.bg, color: meta.color, borderRadius: '7px', padding: '3px 8px', fontWeight: 900, fontSize: '0.72rem'}}>{meta.label}</span>
                      {p.note ? <span style={{ display: 'block', color: '#94A3B8', fontSize: '0.7rem', marginTop: '2px'}}>{p.note}</span> : null}
                    </td>
                    <td style={{ padding: '7px 8px', fontWeight: 800 }}>
                      {bound ? (
                        <>
                          <span style={{ color: '#94A3B8', fontWeight: 700 }}>قبل </span>
                          {p.oldBoxes}
                          <span style={{ display: 'block'}}>
                            <span style={{ color: '#94A3B8', fontWeight: 700 }}>بعد </span>
                            <span style={{ color: '#065F46'}}>{p.newBoxes}</span>
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={{ padding: '7px 8px', fontWeight: 800 }}>
                      {bound ? (
                        <>
                          <span style={{ color: '#94A3B8', fontWeight: 700 }}>قبل </span>
                          {p.oldPrice || 0}
                          <span style={{ display: 'block'}}>
                            <span style={{ color: '#94A3B8', fontWeight: 700 }}>بعد </span>
                            <span style={{ color: '#065F46'}}>{p.newPrice > 0 ? p.newPrice : p.oldPrice || 0}</span>
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between'}}>
          <div style={{ fontSize: '0.76rem', color: blocked ? '#B45309': '#065F46', fontWeight: 800 }}>
            {blocked
              ? `لسه ${unresolved.length} سطر محتاج قرار (اعتمد الاقتراح أو اختار صنف أو تجاهله) قبل الحفظ.`
              : `${counts.willWrite} صنف جاهز للحفظ — ${counts.changed} منهم رصيده أو سعره هيتغير.`}
          </div>
          <div style={{ display: 'flex', gap: '8px'}}>
            <button type="button"onClick={onCancel} style={{ background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '10px 16px', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer'}}>
              إلغاء — مفيش كتابة
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={blocked || counts.willWrite === 0}
              style={{
                background: blocked || counts.willWrite === 0 ? '#CBD5E1': '#138866',
                color: blocked || counts.willWrite === 0 ? '#64748B': '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '10px 18px',
                fontSize: '0.82rem',
                fontWeight: 900,
                cursor: blocked || counts.willWrite === 0 ? 'not-allowed': 'pointer',
              }}
            >
              تأكيد وحفظ {counts.willWrite} صنف
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
