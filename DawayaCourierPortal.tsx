import React, { useEffect, useMemo, useState } from 'react';
import { solveCourierOptimalRoute } from './dawayaDecisionEngine';
import { UnslopIcon } from './UnslopIcons';
import {
  COMMERCE_UNIT_LABELS,
  DawayaCommerceOrder,
  ensureOrderContacts,
  useDawayaCommerce,
  isOrderArchived,
  requestServerStockReturn,
} from './dawayaCommerceStore';

export default function DawayaCourierPortal() {
  const { state, updateState } = useDawayaCommerce({ syncCloud: true });
  const [returnOrder, setReturnOrder] = useState<DawayaCommerceOrder | null>(null);
  // Keyed by line index, not medId: one order can carry the same medicine twice
  // (different units), and a shared key would merge the two return lines.
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState('');
  const [toast, setToast] = useState('');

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
      <main className="wrap narrow" dir="rtl" style={{ paddingBlock: '28px' }}>
        <div className="card" style={{ padding: '24px', borderRadius: '18px', textAlign: 'center' }}>
          <UnslopIcon name="lock" size={24} color="#64748B" />
          <h2 style={{ margin: '10px 0 6px' }}>نظام المناديب متوقف حاليًا</h2>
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
  const returnPreview = returnOrder
    ? returnOrder.items.reduce(
        (acc, it, idx) => {
          const rq = Math.min(it.qty, Math.max(0, Number(returnQtys[String(idx)]) || 0));
          return {
            qty: acc.qty + rq,
            value: Math.round((acc.value + rq * Number(it.unitPrice || 0)) * 100) / 100,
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

  const confirmReturn = () => {
    if (!returnOrder) return;
    let totalRet = 0;
    let totalOrd = 0;
    let retVal = 0;
    const labels: string[] = [];

    // The courier records the return on the order only. Shelf stock belongs to the
    // pharmacy's own document, which the courier account cannot write, so the
    // pharmacy portal applies these returned quantities to its stock once.
    updateState((prev) => {
      const updatedItems = returnOrder.items.map((it, lineIdx) => {
        totalOrd += it.qty;
        const rq = Math.min(it.qty, Math.max(0, Number(returnQtys[String(lineIdx)]) || 0));
        if (rq > 0) {
          totalRet += rq;
          retVal += it.unitPrice * rq;
          labels.push(`${it.medName} (${rq} ${COMMERCE_UNIT_LABELS[it.unit]})`);
        }
        return { ...it, returnedQty: rq };
      });

      if (totalRet === 0) return prev;
      const netCash = Math.max(0, Math.round(((returnOrder.collectedCash || returnOrder.total) - retVal) * 100) / 100);
      const nextStatus = totalRet >= totalOrd ? 'returned' : 'partial_return';

      return {
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === returnOrder.id
            ? {
                ...o,
                items: updatedItems,
                collectedCash: netCash,
                status: nextStatus,
                returnNote: `${labels.join(' + ')} — ${returnReason}`,
                // 0 rather than undefined: a merge write would otherwise keep an older
                // stamp and the return would never be applied again.
                stockReturnAppliedAt: 0,
                updatedAt: Date.now(),
              }
            : o
        ),
      };
    });

    void requestServerStockReturn(returnOrder.id, 'return');
    setReturnOrder(null);
    notify('تم تسجيل المرتجع على الطلب — الكمية بترجع لرصيد رف الصيدلية تلقائيًا');
  };

  return (
    <main className="wrap narrow" dir="rtl" style={{ paddingBlock: '22px', maxWidth: '860px' }}>
      {toast && (
        <div style={{ position: 'fixed', bottom: '20px', left: '20px', zIndex: 90, background: '#0D1F38', color: '#FFFFFF', borderRight: '4px solid #0097A7', padding: '12px 16px', borderRadius: '12px', fontWeight: 700, fontSize: '0.84rem' }}>
          {toast}
        </div>
      )}

      <div style={{ background: '#0D1F38', color: '#FFFFFF', borderRadius: '20px', padding: '20px', borderBottom: '4px solid #0097A7', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <UnslopIcon name="truck" size={24} color="#CFD29D" />
        <div>
          <h1 style={{ margin: 0, fontSize: '1.2rem' }}>شاشة مندوب التوصيل</h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#CBD5E1' }}>
            تظهر هنا الطلبات المعتمدة من الصيدلية مع عنوان ورقم العميل تلقائيًا لتسهيل الاستلام والتوصيل والمرتجعات.
          </p>
        </div>
      </div>

      {routePlan.orderedStops.length > 0 && (
        <section
          style={{
            background: 'linear-gradient(135deg, #0B1F2A 0%, #0F3D4C 100%)',
            color: '#FFFFFF',
            borderRadius: '16px',
            padding: '14px 16px',
            marginBottom: '14px',
            display: 'grid',
            gap: '8px',
            border: '1px solid rgba(52, 211, 153, 0.35)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#34D399' }}>
                ⚡ محرك أسرع مسار للمندوب (DAWAYA Route Solver — محلي 100%)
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
                background: useOptimalRoute ? '#10B981' : '#334155',
                color: useOptimalRoute ? '#052E16' : '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '6px 12px',
                fontSize: '0.76rem',
                fontWeight: 900,
                cursor: 'pointer',
              }}
            >
              {useOptimalRoute ? '✓ الترتيب الأمثل مفعّل' : 'تفعيل الترتيب الأمثل'}
            </button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', fontSize: '0.76rem' }}>
            {routePlan.orderedStops.map((st, idx) => (
              <React.Fragment key={st.orderId}>
                <span style={{ background: 'rgba(255,255,255,0.12)', padding: '4px 9px', borderRadius: '8px', fontWeight: 800 }}>
                  {idx + 1}. {st.orderId}
                </span>
                {idx < routePlan.orderedStops.length - 1 && <span style={{ color: '#34D399', fontWeight: 900 }}>←</span>}
              </React.Fragment>
            ))}
          </div>
        </section>
      )}

      {deliveries.length === 0 ? (
        <div className="card" style={{ padding: '32px', textAlign: 'center', color: '#64748B', fontWeight: 700, borderRadius: '18px' }}>
          لا توجد طلبات جاهزة للتوصيل حاليًا — سيظهر الطلب هنا فور موافقة الصيدلية وتجهيزه.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '14px' }}>
          {deliveries.map((o) => (
            <div key={o.id} className="card" style={{ padding: '18px', borderRadius: '18px', display: 'grid', gap: '12px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0D1F38' }}>
                    {o.id} — العميل: {o.patientName}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                    {o.items.map((it) => `${it.medName} (${it.qty} ${COMMERCE_UNIT_LABELS[it.unit]})`).join(' + ')}
                  </div>
                </div>
                <strong style={{ color: '#0097A7', fontSize: '1rem' }}>{o.collectedCash} ج.م كاش</strong>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                <span>
                  المندوب المعيّن:{' '}
                  <strong style={{ color: courierName(o) ? '#0D1F38' : '#B45309' }}>
                    {courierName(o) || 'لم تحدده الصيدلية'}
                  </strong>
                </span>
                <span>الحالة: {o.status === 'ready' ? 'جاهز للاستلام' : o.status === 'picked_up' ? 'معاك في الطريق' : o.status}</span>
              </div>

              <div style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '12px', padding: '12px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#065F46' }}>
                  العنوان: {state.orderContacts?.[o.id]?.address || o.savedAddress || 'غير متوفر'}
                </div>
                {(state.orderContacts?.[o.id]?.phone || o.savedPhone) && (
                  <a
                    href={`tel:${state.orderContacts?.[o.id]?.phone || o.savedPhone}`}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#0D1F38', color: '#FFFFFF', padding: '8px 14px', borderRadius: '10px', textDecoration: 'none', fontWeight: 800, fontSize: '0.8rem' }}
                  >
                    <UnslopIcon name="phone" size={14} />
                    <span dir="ltr">{state.orderContacts?.[o.id]?.phone || o.savedPhone}</span>
                  </a>
                )}
              </div>

              {o.returnNote && (
                <div style={{ background: '#F3E8FF', color: '#6B21A8', padding: '8px 12px', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 700 }}>
                  تفاصيل المرتجع: {o.returnNote}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {(o.status === 'ready' || o.status === 'partial_ready') && (
                  <button
                    type="button"
                    onClick={() => {
                      updateState((prev) => ({
                        ...prev,
                        orders: prev.orders.map((ord) => (ord.id === o.id ? { ...ord, status: 'picked_up' } : ord)),
                      }));
                      notify(`تم تسجيل استلام الطلب ${o.id} من الصيدلية`);
                    }}
                    style={{ flex: 1, background: '#0097A7', color: '#FFFFFF', border: 'none', borderRadius: '12px', padding: '11px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer' }}
                  >
                    تم استلام الطلب من الصيدلية
                  </button>
                )}

                {o.status === 'picked_up' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        updateState((prev) => ({
                          ...prev,
                          orders: prev.orders.map((ord) => (ord.id === o.id ? { ...ord, status: 'delivered' } : ord)),
                        }));
                        notify(`تم التوصيل والاستلام الكامل للطلب ${o.id}`);
                      }}
                      style={{ flex: 1, background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '12px', padding: '11px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer' }}
                    >
                      تم التوصيل بالكامل ({o.collectedCash} ج.م)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReturnOrder(o);
                        const init: Record<string, number> = {};
                        o.items.forEach((it, idx) => { init[String(idx)] = idx === 0 ? 1 : 0; });
                        setReturnQtys(init);
                      }}
                      style={{ flex: 1, background: '#FFF1F2', color: '#BE123C', border: '1.5px solid #FDA4AF', borderRadius: '12px', padding: '11px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer' }}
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
        <details className="card" style={{ marginTop: '14px', padding: '12px 16px', borderRadius: '16px' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: '0.86rem', color: '#334155' }}>🗄️ أرشيف التوصيلات ({archivedDeliveries.length})</summary>
          <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
            {archivedDeliveries.map((o) => (
              <div key={o.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '9px 12px', fontSize: '0.78rem', color: '#475569' }}>
                <span style={{ fontWeight: 800, color: '#0D1F38' }}>{o.patientName}</span>
                <span>({o.id})</span>
                <span>{o.collectedCash} ج.م</span>
                <span>{o.status === 'delivered' ? 'تم التوصيل' : o.status}</span>
                <span>{o.archivedAt ? new Date(o.archivedAt).toLocaleDateString('ar-EG') : o.time}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {returnOrder && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.72)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div className="card" style={{ width: '100%', maxWidth: '480px', padding: '20px', borderRadius: '20px', display: 'grid', gap: '12px', background: '#FFFFFF' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: '#BE123C' }}>تسجيل مرتجع للطلب {returnOrder.id}</strong>
              <button type="button" onClick={() => setReturnOrder(null)} style={{ border: 'none', background: 'transparent', fontWeight: 800, cursor: 'pointer' }}>✕</button>
            </div>
            {returnOrder.items.map((it, lineIdx) => {
              const key = String(lineIdx);
              const maxQty = Number(it.qty) || 0;
              return (
                <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '10px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.84rem' }}>{it.medName}</div>
                    <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                      المطلوب: {it.qty} {COMMERCE_UNIT_LABELS[it.unit]} · {Number(it.unitPrice || 0)} ج.م للوحدة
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
                    style={{ width: '64px', textAlign: 'center', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '6px', fontWeight: 800 }}
                  />
                </div>
              );
            })}
            <input
              type="text"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="سبب المرتجع..."
              style={{ border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', fontWeight: 700 }}
            />
            <div style={{ background: '#FFF1F2', border: '1px solid #FDA4AF', borderRadius: '10px', padding: '9px 12px', fontSize: '0.8rem', fontWeight: 800, color: '#9F1239', display: 'grid', gap: '3px' }}>
              <span>المرتجع: {returnPreview.qty} وحدة — {returnPreview.value} ج.م ترجع لمخزون الصيدلية</span>
              <span>
                المطلوب تحصيله بعد المرتجع:{' '}
                {Math.max(0, Math.round(((returnOrder.collectedCash || returnOrder.total) - returnPreview.value) * 100) / 100)} ج.م
              </span>
            </div>
            <button
              type="button"
              onClick={confirmReturn}
              style={{ background: '#BE123C', color: '#FFFFFF', border: 'none', borderRadius: '12px', padding: '11px', fontWeight: 800, cursor: 'pointer' }}
            >
              تأكيد المرتجع وردّ الكمية للمخزون تلقائيًا
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
