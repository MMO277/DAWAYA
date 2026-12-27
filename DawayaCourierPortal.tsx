import Icon from './Icon';
import React, { useEffect, useMemo, useState } from 'react';
import { solveCourierOptimalRoute } from './dawayaDecisionEngine';
import { UnslopIcon } from './UnslopIcons';
import {
 COMMERCE_UNIT_LABELS,
 DawayaCommerceOrder,
 ensureOrderContacts,
 useDawayaCommerce,
 isOrderArchived,
 courierReturnOrder,
 confirmPaymentReceipt,
} from './dawayaCommerceStore';
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, orderPaymentOf } from './paymentMethods';

export default function DawayaCourierPortal() {
 const { state, updateState } = useDawayaCommerce({ syncCloud: true });
 const [returnOrder, setReturnOrder] = useState<DawayaCommerceOrder | null>(null);
 // Keyed by line index, not medId: one order can carry the same medicine twice
 // (different units), and a shared key would merge the two return lines.
 const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
 const [returnReason, setReturnReason] = useState('');
 const [toast, setToast] = useState('');
 const [paymentBusyOrderIds, setPaymentBusyOrderIds] = useState<Set<string>>(new Set());
 const [returnBusy, setReturnBusy] = useState(false);

 const notify = (msg: string) => {
 setToast(msg);
 window.setTimeout(() => setToast(''), 3400);
 };

 // The customer's phone and address are in their own document now; the server only
 // returns it once the pharmacy has accepted the order and the courier is assigned.
 const activeOrderIds = (state.orders || []).filter((o) => !isOrderArchived(o)).map((o) => o.id);
 useEffect(() => {
 void ensureOrderContacts(activeOrderIds);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [activeOrderIds.join('|')]);

 if (!state.featureFlags.deliveryAndCourierEnabled) {
 return (
 <main className="wrap narrow"dir="rtl"style={{ paddingBlock: '28px'}}>
 <div className="card"style={{ padding: '24px', borderRadius: '18px', textAlign: 'center'}}>
 <UnslopIcon name="lock"size={24} color="#7A5C44"/>
 <h2 style={{ margin: '10px 0 6px'}}>نظام المناديب متوقف حاليًا</h2>
 <p className="small muted">تم إخفاء شاشة مناديب التوصيل مؤقتًا من لوحة تحكم الأدمن.</p>
 </div>
 </main>
 );
 }

 // Active deliveries only: finished ones move to the archive list below.
 const rawDeliveries = (state.orders || []).filter((o) => !isOrderArchived(o));
 const archivedDeliveries = (state.orders || []).filter((o) => isOrderArchived(o));
 const [useOptimalRoute, setUseOptimalRoute] = useState(true);
 const routePlan = useMemo(() => solveCourierOptimalRoute(rawDeliveries), [rawDeliveries]);
 const courierName = (order: DawayaCommerceOrder) =>
 (state.couriers || []).find((c) => c.id === order.courierId)?.name || '';
 // The medicine actually handed over: an alternative line dispensed the
 // alternative, so returns show/restock/refund that, never the original.
 const actualLine = (it: DawayaCommerceOrder['items'][number]) =>
 it.availability === 'alternative' && it.alternative
 ? { name: it.alternative.name, unit: it.alternative.unit, unitPrice: it.alternative.unitPrice }
 : { name: it.medName, unit: it.unit, unitPrice: it.unitPrice };
 const returnPreview = returnOrder
 ? returnOrder.items.reduce(
 (acc, it, idx) => {
 if (it.availability === 'unavailable') return acc;
 const rq = Math.min(it.qty, Math.max(0, Number(returnQtys[String(idx)]) || 0));
 return {
 qty: acc.qty + rq,
 value: Math.round((acc.value + rq * Number(actualLine(it).unitPrice || 0)) * 100) / 100,
 };
 },
 { qty: 0, value: 0 }
 )
 : { qty: 0, value: 0 };
 const deliveries = useMemo(() => {
 if (!useOptimalRoute || routePlan.orderedStops.length === 0) return rawDeliveries;
 const rankMap = new Map(routePlan.orderedStops.map((s, idx) => [s.orderId, idx]));
 return [...rawDeliveries].sort((a, b) => (rankMap.get(a.id) ?? 999) - (rankMap.get(b.id) ?? 999));
 }, [rawDeliveries, useOptimalRoute, routePlan]);

 const confirmReturn = async () => {
 if (!returnOrder || returnBusy) return;
 const lines = returnOrder.items
 .map((it, idx) => ({
 index: idx,
 returnedQty: it.availability === 'unavailable'
 ? 0
 : Math.min(it.qty, Math.max(0, Number(returnQtys[String(idx)]) || 0)),
 }))
 .filter((l) => l.returnedQty > 0);
 if (!lines.length) { notify('اكتب كمية مرتجع أكبر من صفر الأول'); return; }
 // Server-only: the trusted endpoint records the return and restocks
 // the actually-dispensed medicine atomically. A direct client write
 // of returned/partial_return is denied by the rules, and showing
 // success before the server answers would be a false success.
 setReturnBusy(true);
 try {
 const result = await courierReturnOrder(
 returnOrder.id,
 returnReason.trim() || 'مرتجع عند الاستلام',
 lines
 );
 if (result.ok) {
 setReturnOrder(null);
 setReturnReason('');
 }
 notify(result.message);
 } finally {
 setReturnBusy(false);
 }
 };

 return (
 <main className="wrap narrow"dir="rtl"style={{ paddingBlock: '22px', maxWidth: '860px'}}>
 {toast && (
 <div style={{ position: 'fixed', bottom: '20px', left: '20px', zIndex: 90, background: '#3A2113', color: '#FFFFFF', borderRight: '4px solid #84301A', padding: '12px 16px', borderRadius: '12px', fontWeight: 700, fontSize: '0.84rem'}}>
 {toast}
 </div>
 )}

 <div style={{ background: '#3A2113', color: '#FFFFFF', borderRadius: '20px', padding: '20px', borderBottom: '4px solid #84301A', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '12px'}}>
 <UnslopIcon name="truck"size={24} color="#CFD29D"/>
 <div>
 <h1 style={{ margin: 0, fontSize: '1.2rem'}}>شاشة مندوب التوصيل</h1>
 <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#F3C6A5'}}>
 تظهر هنا الطلبات المعتمدة من الصيدلية مع عنوان ورقم العميل تلقائيًا لتسهيل الاستلام والتوصيل والمرتجعات.
 </p>
 </div>
 </div>

 {routePlan.orderedStops.length > 0 && (
 <section
 style={{
 background: 'linear-gradient(135deg, #241610 0%, #3A2113 100%)',
 color: '#FFFFFF',
 borderRadius: '16px',
 padding: '14px 16px',
 marginBottom: '14px',
 display: 'grid',
 gap: '8px',
 border: '1px solid rgba(184, 74, 38, 0.35)',
 }}
 >
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#B84A26'}}>
 محرك أسرع مسار للمندوب (DAWAYA Route Solver — محلي 100%)
 </div>
 <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
 {routePlan.hasGpsData
 ? `المسافة المثلى: ${routePlan.optimizedDistanceKm} كم • توفير ${routePlan.savedDistanceKm} كم (~${routePlan.savedMinutes} دقيقة)`
 : `تم ترتيب ${routePlan.orderedStops.length} طلبات نشطة للتوصيل`}
 </div>
 </div>
 <button
 type="button"
 onClick={() => setUseOptimalRoute((v) => !v)}
 style={{
 background: useOptimalRoute ? '#84301A': '#5C3420',
 color: useOptimalRoute ? '#052E16': '#FFFFFF',
 border: 'none',
 borderRadius: '10px',
 padding: '6px 12px',
 fontSize: '0.76rem',
 fontWeight: 900,
 cursor: 'pointer',
 }}
 >
 {useOptimalRoute ? 'الترتيب الأمثل مفعّل': 'تفعيل الترتيب الأمثل'}
 </button>
 </div>
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', fontSize: '0.76rem'}}>
 {routePlan.orderedStops.map((st, idx) => (
 <React.Fragment key={st.orderId}>
 <span style={{ background: 'rgba(255,255,255,0.12)', padding: '4px 9px', borderRadius: '8px', fontWeight: 800 }}>
 {idx + 1}. {st.orderId}
 </span>
 {idx < routePlan.orderedStops.length - 1 && <span style={{ color: '#B84A26', fontWeight: 900 }}>←</span>}
 </React.Fragment>
 ))}
 </div>
 </section>
 )}

 {deliveries.length === 0 ? (
 <div className="card"style={{ padding: '32px', textAlign: 'center', color: '#7A5C44', fontWeight: 700, borderRadius: '18px'}}>
 لا توجد طلبات جاهزة للتوصيل حاليًا — سيظهر الطلب هنا فور موافقة الصيدلية وتجهيزه.
 </div>
 ) : (
 <div style={{ display: 'grid', gap: '14px'}}>
 {deliveries.map((o) => (
 <div key={o.id} className="card"style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px'}}>
 <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
 <div>
 <div style={{ fontWeight: 800, fontSize: '1rem', color: '#3A2113'}}>
 {o.id} — العميل: {o.patientName}
 </div>
 <div style={{ fontSize: '0.8rem', color: '#6B4E36'}}>
 {o.items.map((it) => `${it.medName} (${it.qty} ${COMMERCE_UNIT_LABELS[it.unit]})`).join('+ ')}
 </div>
 </div>
 <strong style={{ color: '#84301A', fontSize: '1rem'}}>{o.total ?? o.collectedCash} ج.م — {PAYMENT_METHOD_LABELS[orderPaymentOf(o).method]}</strong>
 </div>

 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '0.78rem', fontWeight: 700, color: '#6B4E36'}}>
 <span>
 المندوب المعيّن:{''}
 <strong style={{ color: courierName(o) ? '#3A2113': '#B45309'}}>
 {courierName(o) || 'لم تحدده الصيدلية'}
 </strong>
 </span>
 <span>الحالة: {o.status === 'ready'? 'جاهز للاستلام': o.status === 'picked_up'? 'معاك في الطريق': o.status}</span>
 </div>

 {(() => {
 const pay = orderPaymentOf(o);
 const busy = paymentBusyOrderIds.has(o.id);
 return (
 <div style={{ background: '#FBF3E9', border: '1px solid #F3C6A5', borderRadius: '12px', padding: '12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', fontSize: '0.84rem', fontWeight: 800, color: '#3A2113' }}>
 <span>
 {pay.method === 'cash'
 ? pay.status === 'receipt_confirmed'
 ? `الكاش اتأكد استلامه (${pay.amountConfirmed ?? o.total ?? o.collectedCash} ج.م) — ما تطلبش من العميل تاني.`
 : `حصّل ${o.total ?? o.collectedCash} ج.م كاش من العميل عند التسليم.`
 : pay.status === 'receipt_confirmed'
 ? 'العميل حوّل للصيدلية والصيدلية أكدت الاستلام — ما تحصّلش كاش.'
 : `الدفع تحويل ${PAYMENT_METHOD_LABELS[pay.method]} لحساب الصيدلية — ${PAYMENT_STATUS_LABELS[pay.status]}. ما تحصّلش كاش من العميل.`}
 </span>
 {pay.method === 'cash' && pay.status !== 'receipt_confirmed' && ['picked_up', 'delivered'].includes(o.status) && (
 <button
 type="button"
 disabled={busy}
 onClick={async () => {
 if (busy) return;
 if (!window.confirm(`استلمت ${o.total ?? o.collectedCash} ج.م كاش من العميل؟`)) return;
 setPaymentBusyOrderIds((prev) => new Set(prev).add(o.id));
 try {
 const result = await confirmPaymentReceipt(o.id);
 notify(result.message);
 } finally {
 setPaymentBusyOrderIds((prev) => { const next = new Set(prev); next.delete(o.id); return next; });
 }
 }}
 style={{ marginInlineStart: 'auto', background: '#5C3420', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.82rem', cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.65 : 1 }}
 >
 {busy ? 'بيتسجل…' : 'استلمت الكاش'}
 </button>
 )}
 </div>
 );
 })()}

 <div style={{ background: '#FBF3E9', border: '1px solid #F3C6A5', borderRadius: '12px', padding: '12px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px'}}>
 <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#3A2113'}}>
 العنوان: {state.orderContacts?.[o.id]?.address || o.savedAddress || 'غير متوفر'}
 </div>
 {(state.orderContacts?.[o.id]?.phone || o.savedPhone) && (
 <a
 href={`tel:${state.orderContacts?.[o.id]?.phone || o.savedPhone}`}
 style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#3A2113', color: '#FFFFFF', padding: '8px 14px', borderRadius: '10px', textDecoration: 'none', fontWeight: 800, fontSize: '0.8rem'}}
 >
 <UnslopIcon name="phone"size={14} />
 <span dir="ltr">{state.orderContacts?.[o.id]?.phone || o.savedPhone}</span>
 </a>
 )}
 </div>

 {o.returnNote && (
 <div style={{ background: '#FBF3E9', color: '#84301A', padding: '8px 12px', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 700 }}>
 تفاصيل المرتجع: {o.returnNote}
 </div>
 )}

 <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
 {(o.status === 'ready'|| o.status === 'partial_ready') && (() => {
 const pay = orderPaymentOf(o);
 const dispatchBlocked = pay.method !== 'cash' && pay.status !== 'receipt_confirmed';
 return (
 <>
 {dispatchBlocked && (
 <div style={{ flex: '1 1 100%', fontSize: '0.78rem', fontWeight: 800, color: '#92400E', lineHeight: 1.7 }}>
 الطلب ده دفع تحويل، ومش هيخرج معاك غير بعد ما الصيدلية تأكد استلام المبلغ من صورة إثبات التحويل.
 </div>
 )}
 <button
 type="button"
 disabled={dispatchBlocked}
 onClick={() => {
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((ord) => (ord.id === o.id ? { ...ord, status: 'picked_up'} : ord)),
 }));
 notify(`تم تسجيل استلام الطلب ${o.id} من الصيدلية`);
 }}
 style={{ flex: 1, background: dispatchBlocked ? '#F9E4D8' : '#84301A', color: dispatchBlocked ? '#7A5C44' : '#FFFFFF', border: 'none', borderRadius: '12px', padding: '11px', fontWeight: 800, fontSize: '0.84rem', cursor: dispatchBlocked ? 'not-allowed' : 'pointer'}}
 >
 تم استلام الطلب من الصيدلية
 </button>
 </>
 );
 })()}

 {o.status === 'picked_up'&& (
 <>
 <button
 type="button"
 onClick={() => {
 updateState((prev) => ({
 ...prev,
 orders: prev.orders.map((ord) => (ord.id === o.id ? { ...ord, status: 'delivered'} : ord)),
 }));
 notify(`تم التوصيل والاستلام الكامل للطلب ${o.id}`);
 }}
 style={{ flex: 1, background: '#84301A', color: '#FFFFFF', border: 'none', borderRadius: '12px', padding: '11px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer'}}
 >
 تم التوصيل بالكامل ({o.collectedCash} ج.م)
 </button>
 <button
 type="button"
 onClick={() => {
 setReturnOrder(o);
 const init: Record<string, number> = {};
 o.items.forEach((it, idx) => { init[String(idx)] = it.availability === 'unavailable' ? 0 : Math.max(Number(it.returnedQty) || 0, idx === 0 ? 1 : 0); });
 setReturnQtys(init);
 }}
 style={{ flex: 1, background: '#FFF1F2', color: '#BE123C', border: '1.5px solid #FDA4AF', borderRadius: '12px', padding: '11px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer'}}
 >
 يوجد مرتجع (علبة أو أكثر)
 </button>
 </>
 )}
 </div>
 </div>
 ))}
 </div>
 )}

 {archivedDeliveries.length > 0 && (
 <details className="card"style={{ marginTop: '14px', padding: '12px 16px', borderRadius: '16px'}}>
 <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: '0.86rem', color: '#5C3420'}}> أرشيف التوصيلات ({archivedDeliveries.length})</summary>
 <div style={{ display: 'grid', gap: '8px', marginTop: '10px'}}>
 {archivedDeliveries.map((o) => (
 <div key={o.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', background: '#FBF3E9', border: '1px solid #F9E4D8', borderRadius: '10px', padding: '9px 12px', fontSize: '0.78rem', color: '#6B4E36'}}>
 <span style={{ fontWeight: 800, color: '#3A2113'}}>{o.patientName}</span>
 <span>({o.id})</span>
 <span>{o.collectedCash} ج.م</span>
 <span>{o.status === 'delivered'? 'تم التوصيل': o.status}</span>
 <span>{o.archivedAt ? new Date(o.archivedAt).toLocaleDateString('ar-EG') : o.time}</span>
 </div>
 ))}
 </div>
 </details>
 )}

 {returnOrder && (
 <div style={{ position: 'fixed', inset: 0, background: 'rgba(36, 22, 16, 0.72)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'}}>
 <div className="card"style={{ width: '100%', maxWidth: '480px', padding: '20px', borderRadius: '20px', display: 'grid', gap: '12px', background: '#FFFFFF'}}>
 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
 <strong style={{ color: '#BE123C'}}>تسجيل مرتجع للطلب {returnOrder.id}</strong>
 <button type="button"onClick={() => setReturnOrder(null)} style={{ border: 'none', background: 'transparent', fontWeight: 800, cursor: 'pointer'}} aria-label="إغلاق"><span aria-hidden="true" style={{ fontSize: '1.25rem', lineHeight: 1, fontWeight: 900 }}>×</span></button>
 </div>
 {returnOrder.items.map((it, lineIdx) => {
 const key = String(lineIdx);
 const maxQty = it.availability === 'unavailable' ? 0 : Number(it.qty) || 0;
 const actual = actualLine(it);
 return (
 <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '10px', background: '#FBF3E9', borderRadius: '10px', border: '1px solid #F9E4D8'}}>
 <div>
 <div style={{ fontWeight: 800, fontSize: '0.84rem'}}>{actual.name}{it.availability === 'unavailable' ? ' (ما اتسلمش)' : ''}</div>
 <div style={{ fontSize: '0.74rem', color: '#7A5C44'}}>
 المطلوب: {it.qty} {COMMERCE_UNIT_LABELS[actual.unit]} · {Number(actual.unitPrice || 0)} ج.م للوحدة
 </div>
 </div>
 <input
 type="number"
 min={0}
 max={maxQty}
 value={returnQtys[key] ?? 0}
 onChange={(e) =>
 setReturnQtys((p) => ({
 ...p,
 [key]: Math.min(maxQty, Math.max(0, Number(e.target.value) || 0)),
 }))
 }
 style={{ width: '64px', textAlign: 'center', border: '1px solid #F3C6A5', borderRadius: '8px', padding: '6px', fontWeight: 800 }}
 />
 </div>
 );
 })}
 <input
 type="text"
 value={returnReason}
 onChange={(e) => setReturnReason(e.target.value)}
 placeholder="سبب المرتجع..."
 style={{ border: '1px solid #F3C6A5', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', fontWeight: 700 }}
 />
 <div style={{ background: '#FFF1F2', border: '1px solid #FDA4AF', borderRadius: '10px', padding: '9px 12px', fontSize: '0.8rem', fontWeight: 800, color: '#9F1239', display: 'grid', gap: '3px'}}>
 <span>المرتجع: {returnPreview.qty} وحدة — {returnPreview.value} ج.م ترجع لمخزون الصيدلية</span>
 <span>
 المطلوب تحصيله بعد المرتجع:{''}
 {Math.max(0, Math.round(((returnOrder.collectedCash || returnOrder.total) - returnPreview.value) * 100) / 100)} ج.م
 </span>
 </div>
 <button
 type="button"
 disabled={returnBusy}
 onClick={() => void confirmReturn()}
 style={{ background: '#BE123C', color: '#FFFFFF', border: 'none', borderRadius: '12px', padding: '11px', fontWeight: 800, cursor: returnBusy ? 'not-allowed' : 'pointer', opacity: returnBusy ? 0.65 : 1 }}
 >
 {returnBusy ? 'بيتسجل المرتجع…' : 'تأكيد المرتجع وردّ الكمية للمخزون تلقائيًا'}
 </button>
 </div>
 </div>
 )}
 </main>
 );
}
