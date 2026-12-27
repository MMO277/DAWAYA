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
 barcode: { label: 'بالباركود', bg: '#D1FAE5', color: '#3A2113'},
 exact: { label: 'بالاسم بالظبط', bg: '#D1FAE5', color: '#3A2113'},
 fuzzy: { label: 'تشابه عالي', bg: '#F9E4D8', color: '#5C3420'},
 mapped: { label: 'اختيارك', bg: '#FBF3E9', color: '#A63D21'},
 review: { label: 'يحتاج قرارك', bg: '#FEF3C7', color: '#92400E'},
 unmatched: { label: 'مفيش مطابقة', bg: '#FEE2E2', color: '#991B1B'},
 ignored: { label: 'متجاهَل', bg: '#FBF3E9', color: '#6B4E36'},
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
 <div style={{ position: 'fixed', inset: 0, background: 'rgba(36, 22, 16, 0.72)', zIndex: 120, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '18px', overflowY: 'auto'}}>
 <div className="card"style={{ width: '100%', maxWidth: '1060px', padding: '18px', borderRadius: '18px', background: '#FFFFFF', display: 'grid', gap: '12px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <div style={{ fontWeight: 900, fontSize: '1rem', color: '#3A2113'}}>مراجعة استيراد المخزون قبل الحفظ</div>
 <div style={{ fontSize: '0.78rem', color: '#6B4E36', fontWeight: 700 }}>
 {fileName} — لسه مفيش أي حاجة اتكتبت. راجع المطابقات وبعدين أكّد.
 </div>
 </div>
 <button type="button"onClick={onCancel} style={{ border: 'none', background: 'transparent', fontWeight: 900, fontSize: '1rem', cursor: 'pointer', color: '#6B4E36'}} aria-label="إغلاق"><span aria-hidden="true" style={{ fontSize: '1.25rem', lineHeight: 1, fontWeight: 900 }}>×</span></button>
 </div>

 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
 {chip('بالباركود', counts.barcode, '#D1FAE5', '#3A2113')}
 {chip('بالاسم بالظبط', counts.exact, '#D1FAE5', '#3A2113')}
 {chip('تشابه عالي', counts.fuzzy, '#F9E4D8', '#5C3420')}
 {counts.mapped > 0 && chip('اختيارك', counts.mapped, '#FBF3E9', '#A63D21')}
 {chip('يحتاج قرارك', counts.review, '#FEF3C7', '#92400E')}
 {chip('مفيش مطابقة', counts.unmatched, '#FEE2E2', '#991B1B')}
 {chip('متجاهَل', counts.ignored, '#FBF3E9', '#6B4E36')}
 {chip('هيتكتب', counts.willWrite, '#FBF3E9', '#3A2113')}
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
 style={{ background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
 >
 <Icon name="check"size={15} style={{ verticalAlign: "-0.15em"}} /> اعتمد الاقتراح
 </button>
 )}
 <button
 type="button"
 onClick={() => {
 setPickerLine(pickerLine === p.line ? null : p.line);
 setPickerQuery(p.row.medName || '');
 }}
 style={{ background: '#3A2113', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
 >
 <Icon name="search"size={15} style={{ verticalAlign: "-0.15em"}} /> اختار الصنف من الموسوعة
 </button>
 <button
 type="button"
 onClick={() => onSkip(p.line)}
 style={{ background: '#FBF3E9', color: '#5C3420', border: '1px solid #F3C6A5', borderRadius: '8px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer'}}
 >
 تجاهل السطر
 </button>
 </div>
 {pickerLine === p.line && (
 <div style={{ display: 'grid', gap: '6px', background: '#FBF3E9', border: '1px solid #F9E4D8', borderRadius: '10px', padding: '9px'}}>
 <input
 type="text"
 value={pickerQuery}
 onChange={(e) => setPickerQuery(e.target.value)}
 placeholder="اكتب اسم الدواء..."
 style={{ border: '1.5px solid #F3C6A5', borderRadius: '9px', padding: '8px 10px', fontSize: '0.8rem', fontWeight: 700 }}
 />
 {pickerResults.length === 0 ? (
 <div style={{ fontSize: '0.76rem', color: '#7A5C44', fontWeight: 700 }}>اكتب حرفين على الأقل من اسم الدواء.</div>
 ) : (
 pickerResults.map((m) => (
 <button
 key={m.i}
 type="button"
 onClick={() => {
 onResolve(p.line, m);
 setPickerLine(null);
 }}
 style={{ textAlign: 'right', background: '#FFFFFF', border: '1px solid #F9E4D8', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer'}}
 >
 {m.a || m.n} {m.b ? <span style={{ color: '#A98A6D'}} dir="ltr"> · {m.b}</span> : null}
 </button>
 ))
 )}
 </div>
 )}
 </div>
 ))}
 </div>
 )}

 <div style={{ maxHeight: '430px', overflowY: 'auto', border: '1px solid #F9E4D8', borderRadius: '12px'}}>
 <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', textAlign: 'right'}}>
 <thead>
 <tr style={{ background: '#FBF3E9', borderBottom: '1px solid #F9E4D8', position: 'sticky', top: 0 }}>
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
 <tr key={p.line} style={{ borderBottom: '1px solid #FBF3E9', background: p.kind === 'ignored'? '#FBF3E9': 'transparent'}}>
 <td style={{ padding: '7px 8px', color: '#7A5C44', fontWeight: 800 }}>{p.line}</td>
 <td style={{ padding: '7px 8px', fontWeight: 800, color: '#3A2113'}}>
 {p.row.medName || '—'}
 {p.row.barcode ? <span style={{ color: '#A98A6D', fontWeight: 600 }} dir="ltr"> · {p.row.barcode}</span> : null}
 </td>
 <td style={{ padding: '7px 8px', fontWeight: 800, color: bound ? '#84301A': '#A98A6D'}}>{bound ? p.medName : '—'}</td>
 <td style={{ padding: '7px 8px'}}>
 <span style={{ background: meta.bg, color: meta.color, borderRadius: '7px', padding: '3px 8px', fontWeight: 900, fontSize: '0.72rem'}}>{meta.label}</span>
 {p.note ? <span style={{ display: 'block', color: '#A98A6D', fontSize: '0.7rem', marginTop: '2px'}}>{p.note}</span> : null}
 </td>
 <td style={{ padding: '7px 8px', fontWeight: 800 }}>
 {bound ? (
 <>
 <span style={{ color: '#A98A6D', fontWeight: 700 }}>قبل </span>
 {p.oldBoxes}
 <span style={{ display: 'block'}}>
 <span style={{ color: '#A98A6D', fontWeight: 700 }}>بعد </span>
 <span style={{ color: '#3A2113'}}>{p.newBoxes}</span>
 </span>
 </>
 ) : (
 '—'
 )}
 </td>
 <td style={{ padding: '7px 8px', fontWeight: 800 }}>
 {bound ? (
 <>
 <span style={{ color: '#A98A6D', fontWeight: 700 }}>قبل </span>
 {p.oldPrice || 0}
 <span style={{ display: 'block'}}>
 <span style={{ color: '#A98A6D', fontWeight: 700 }}>بعد </span>
 <span style={{ color: '#3A2113'}}>{p.newPrice > 0 ? p.newPrice : p.oldPrice || 0}</span>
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
 <div style={{ fontSize: '0.76rem', color: blocked ? '#B45309': '#3A2113', fontWeight: 800 }}>
 {blocked
 ? `لسه ${unresolved.length} سطر محتاج قرار (اعتمد الاقتراح أو اختار صنف أو تجاهله) قبل الحفظ.`
 : `${counts.willWrite} صنف جاهز للحفظ — ${counts.changed} منهم رصيده أو سعره هيتغير.`}
 </div>
 <div style={{ display: 'flex', gap: '8px'}}>
 <button type="button"onClick={onCancel} style={{ background: '#FBF3E9', color: '#5C3420', border: '1px solid #F3C6A5', borderRadius: '10px', padding: '10px 16px', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer'}}>
 إلغاء — مفيش كتابة
 </button>
 <button
 type="button"
 onClick={onConfirm}
 disabled={blocked || counts.willWrite === 0}
 style={{
 background: blocked || counts.willWrite === 0 ? '#F3C6A5': '#84301A',
 color: blocked || counts.willWrite === 0 ? '#7A5C44': '#FFFFFF',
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
