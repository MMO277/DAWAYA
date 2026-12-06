import React, { useMemo, useState } from 'react';
import { DawayaCommerceOrder, LostDemandEntry } from './dawayaCommerceStore';

/**
 * Pharmacy sales report, built only from real order data the pharmacy already has.
 *
 * Money is counted when the order was handed over (delivered / partial_return / returned),
 * because that is when the cash is collected. `collectedCash` on those orders is already
 * net of whatever the courier returned, so returns are not subtracted twice.
 */
export const HANDED_OVER_STATUSES = ['delivered', 'partial_return', 'returned'] as const;

export type ReportRange = 'today' | '7d' | '30d' | 'all';

export interface ReportLine {
  medName: string;
  qty: number;
  value: number;
}

export interface PharmacyReport {
  rangeLabel: string;
  ordersInRange: number;
  deliveredOrders: number;
  awaitingCustomer: number;
  declined: number;
  rejected: number;
  grossSales: number;
  returnsValue: number;
  netSales: number;
  shortageLines: number;
  shortageQty: number;
  topMedicines: ReportLine[];
  shortages: ReportLine[];
  /** What customers said after delivery: one tap, straight from the order. */
  ratedOrders: number;
  ratingAverage: number;
}

const DAY = 24 * 60 * 60 * 1000;

function rangeStart(range: ReportRange, now: number): number {
  if (range === 'all') return 0;
  if (range === 'today') {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  return now - (range === '7d' ? 7 : 30) * DAY;
}

export function buildPharmacyReport(params: {
  orders: DawayaCommerceOrder[];
  lostDemands: LostDemandEntry[];
  pharmacyId: string;
  range: ReportRange;
  now?: number;
}): PharmacyReport {
  const now = params.now ?? Date.now();
  const from = rangeStart(params.range, now);
  const label = params.range === 'today' ? 'النهاردة' : params.range === '7d' ? 'آخر ٧ أيام' : params.range === '30d' ? 'آخر ٣٠ يوم' : 'كل الفترة';

  const inRange = (params.orders || []).filter((o) => {
    if (!o || o.pharmacyId !== params.pharmacyId) return false;
    const at = Number(o.createdAt || o.updatedAt || 0);
    return at >= from;
  });

  let grossSales = 0;
  let returnsValue = 0;
  const byMed = new Map<string, ReportLine>();
  let deliveredOrders = 0;
  let awaitingCustomer = 0;
  let declined = 0;
  let rejected = 0;

  inRange.forEach((o) => {
    if (o.status === 'awaiting_customer') awaitingCustomer += 1;
    if (o.status === 'customer_declined') declined += 1;
    if (o.status === 'rejected') rejected += 1;
    const handed = (HANDED_OVER_STATUSES as readonly string[]).includes(o.status);
    if (!handed) return;
    deliveredOrders += 1;
    grossSales += Number(o.collectedCash || 0);
    (o.items || []).forEach((it) => {
      const returned = Math.max(0, Number(it.returnedQty || 0));
      if (returned > 0) returnsValue += returned * Number(it.unitPrice || 0);
      const soldQty = Math.max(0, Number(it.qty || 0) - returned);
      if (soldQty <= 0) return;
      const key = it.medName;
      const line = byMed.get(key) || { medName: key, qty: 0, value: 0 };
      line.qty += soldQty;
      line.value += soldQty * Number(it.unitPrice || 0);
      byMed.set(key, line);
    });
  });

  const shortagesMap = new Map<string, ReportLine>();
  let shortageLines = 0;
  let shortageQty = 0;
  (params.lostDemands || []).forEach((l) => {
    if (!l || l.pharmacyId !== params.pharmacyId) return;
    if (Number(l.timestamp || 0) < from) return;
    shortageLines += 1;
    shortageQty += Number(l.qty || 0);
    const line = shortagesMap.get(l.medName) || { medName: l.medName, qty: 0, value: 0 };
    line.qty += Number(l.qty || 0);
    shortagesMap.set(l.medName, line);
  });

  const rated = inRange.filter((o) => o.rating && Number(o.rating.stars) > 0);
  const ratingAverage =
    rated.length === 0
      ? 0
      : Math.round((rated.reduce((sum, o) => sum + Number(o.rating!.stars), 0) / rated.length) * 10) / 10;

  const topMedicines = Array.from(byMed.values()).sort((a, b) => b.value - a.value).slice(0, 10);
  const shortages = Array.from(shortagesMap.values()).sort((a, b) => b.qty - a.qty).slice(0, 10);

  return {
    rangeLabel: label,
    ordersInRange: inRange.length,
    deliveredOrders,
    awaitingCustomer,
    declined,
    rejected,
    grossSales: Math.round(grossSales * 100) / 100,
    returnsValue: Math.round(returnsValue * 100) / 100,
    netSales: Math.round((grossSales - returnsValue) * 100) / 100,
    shortageLines,
    shortageQty,
    topMedicines,
    shortages,
    ratedOrders: rated.length,
    ratingAverage,
  };
}

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One row per delivered line, plus a totals row the accountant can check. */
export function buildReportCsv(
  orders: DawayaCommerceOrder[],
  pharmacyId: string,
  range: ReportRange,
  opts: { now?: number; courierNames?: Record<string, string> } = {}
): string {
  const now = opts.now ?? Date.now();
  const courierNames = opts.courierNames || {};
  const from = rangeStart(range, now);
  const handed = (HANDED_OVER_STATUSES as readonly string[]).join(',');
  const rows: string[][] = [
    ['رقم الطلب', 'التاريخ', 'الحالة', 'الصنف', 'الكمية', 'سعر الوحدة', 'الإجمالي', 'مرتجع', 'الصافي', 'العميل', 'المندوب'],
  ];
  let net = 0;
  orders
    .filter((o) => o && o.pharmacyId === pharmacyId && Number(o.createdAt || o.updatedAt || 0) >= from)
    .filter((o) => (HANDED_OVER_STATUSES as readonly string[]).includes(o.status))
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))
    .forEach((o) => {
      const date = new Date(Number(o.createdAt || o.updatedAt || 0)).toISOString().slice(0, 10);
      (o.items || []).forEach((it) => {
        const returned = Math.max(0, Number(it.returnedQty || 0));
        const lineNet = Math.max(0, Number(it.qty || 0) - returned) * Number(it.unitPrice || 0);
        net += lineNet;
        rows.push([
          o.id,
          date,
          o.status,
          it.medName,
          String(it.qty),
          String(it.unitPrice),
          String(Math.round(Number(it.qty || 0) * Number(it.unitPrice || 0) * 100) / 100),
          String(returned),
          String(Math.round(lineNet * 100) / 100),
          o.patientName || '',
          o.courierId ? courierNames[o.courierId] || o.courierId : 'الصيدلية',
        ]);
      });
    });
  rows.push(['', '', '', '', '', '', '', '', String(Math.round(net * 100) / 100), '', '']);
  void handed;
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

export function downloadReportCsv(pharmacyName: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dawaya_report_${pharmacyName.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function PharmacyReports({
  report,
  onRange,
  range,
  onExport,
}: {
  report: PharmacyReport;
  range: ReportRange;
  onRange: (r: ReportRange) => void;
  onExport: () => void;
}) {
  const ranges: Array<{ id: ReportRange; label: string }> = useMemo(
    () => [
      { id: 'today', label: 'النهاردة' },
      { id: '7d', label: '٧ أيام' },
      { id: '30d', label: '٣٠ يوم' },
      { id: 'all', label: 'الكل' },
    ],
    []
  );
  const box = (label: string, value: string, tone: 'good' | 'warn' | 'plain' = 'plain') => (
    <div style={{ background: tone === 'good' ? '#ECFDF5' : tone === 'warn' ? '#FFFBEB' : '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '12px', display: 'grid', gap: '4px' }}>
      <span style={{ fontSize: '0.74rem', color: '#475569', fontWeight: 800 }}>{label}</span>
      <strong style={{ fontSize: '1.05rem', color: tone === 'good' ? '#065F46' : tone === 'warn' ? '#92400E' : '#0D1F38' }}>{value}</strong>
    </div>
  );

  return (
    <div style={{ display: 'grid', gap: '12px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div>
          <strong style={{ fontSize: '0.92rem', color: '#0D1F38' }}>تقرير البيع والمرتجعات والنواقص</strong>
          <div style={{ fontSize: '0.76rem', color: '#64748B', fontWeight: 700 }}>
            من طلبات الصيدلية الحقيقية — الفلوس بتتحسب وقت التسليم، والمرتجع متخصوم منه.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {ranges.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onRange(r.id)}
              style={{ border: 'none', borderRadius: '9px', padding: '7px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', background: range === r.id ? '#138866' : '#F1F5F9', color: range === r.id ? '#FFFFFF' : '#334155' }}
            >
              {r.label}
            </button>
          ))}
          <button
            type="button"
            onClick={onExport}
            style={{ border: '1px solid #138866', borderRadius: '9px', padding: '7px 12px', fontSize: '0.76rem', fontWeight: 900, cursor: 'pointer', background: '#FFFFFF', color: '#0F6E52' }}
          >
            تصدير CSV
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
        {box('صافي البيع', `${report.netSales} ج.م`, 'good')}
        {box('إجمالي المحصّل', `${report.grossSales} ج.م`)}
        {box('مرتجعات', `${report.returnsValue} ج.م`, report.returnsValue > 0 ? 'warn' : 'plain')}
        {box('طلبات اتسلمت', String(report.deliveredOrders))}
        {box('بانتظار موافقة العميل', String(report.awaitingCustomer), report.awaitingCustomer > 0 ? 'warn' : 'plain')}
        {box('رفض العميل', String(report.declined))}
        {box('اعتذار الصيدلية', String(report.rejected))}
        {box('نواقص مسجّلة', `${report.shortageLines} سطر / ${report.shortageQty} علبة`, report.shortageLines > 0 ? 'warn' : 'plain')}
        {box(
          'تقييم العملاء',
          report.ratedOrders > 0 ? `${report.ratingAverage} / ٥ (${report.ratedOrders} طلب)` : 'لسه محدش قيّم',
          report.ratedOrders > 0 && report.ratingAverage >= 4 ? 'good' : report.ratedOrders > 0 ? 'warn' : 'plain'
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px' }}>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '12px' }}>
          <strong style={{ fontSize: '0.84rem', color: '#0D1F38' }}>الأكثر بيعًا ({report.rangeLabel})</strong>
          {report.topMedicines.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 700, marginTop: '6px' }}>مفيش مبيعات في الفترة دي.</div>
          ) : (
            <div style={{ display: 'grid', gap: '5px', marginTop: '8px' }}>
              {report.topMedicines.map((m) => (
                <div key={m.medName} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.78rem', background: '#F8FAFC', borderRadius: '8px', padding: '6px 9px' }}>
                  <span style={{ fontWeight: 800, color: '#0D1F38' }}>{m.medName}</span>
                  <span style={{ color: '#475569', fontWeight: 700 }}>{m.qty} × = {Math.round(m.value * 100) / 100} ج.م</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '12px' }}>
          <strong style={{ fontSize: '0.84rem', color: '#0D1F38' }}>أكتر حاجة ناقصة (طلبات اتخصم منها)</strong>
          {report.shortages.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: '#64748B', fontWeight: 700, marginTop: '6px' }}>مفيش نواقص مسجّلة في الفترة دي.</div>
          ) : (
            <div style={{ display: 'grid', gap: '5px', marginTop: '8px' }}>
              {report.shortages.map((s) => (
                <div key={s.medName} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.78rem', background: '#FFFBEB', borderRadius: '8px', padding: '6px 9px' }}>
                  <span style={{ fontWeight: 800, color: '#92400E' }}>{s.medName}</span>
                  <span style={{ color: '#92400E', fontWeight: 700 }}>{s.qty} علبة</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div style={{ fontSize: '0.74rem', color: '#64748B', fontWeight: 700 }}>
        بيحتسب: الطلبات اللي اتسلمت (تم التوصيل / مرتجع جزئي / مرتجع) والمرتجعات متخصومة. مش بيحتسب: طلبات لسه بانتظار موافقة العميل أو مرفوضة، ولا مصاريف التوصيل منفصلة.
      </div>
    </div>
  );
}
