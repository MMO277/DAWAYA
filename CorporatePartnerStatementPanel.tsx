import React, { useMemo, useState } from 'react';
import SmartChoiceSelect from './SmartChoiceSelect';
import {
  useDawayaCommerce,
  DawayaCommerceOrder,
  CommercePharmacy,
  CustomerInboxMessage,
  PromoCodeRule,
} from './dawayaCommerceStore';

export type StatementCadence = 'monthly'| 'quarterly'| 'semi_annual'| 'annual';

interface CorporatePartnerStatementPanelProps {
  /** Current user's role — ONLY pharmacy_owner, chain_owner, owner, super_admin, admin may view statements */
  userRole: string | null | undefined;
  /** Default pharmacyId owned by the current user */
  pharmacyId: string;
  /** Display name of the current pharmacy */
  pharmacyName: string;
  /** Optional chainId if user is a chain_owner (or admin viewing a chain) */
  chainId?: string;
  /** Optional chain display name */
  chainName?: string;
  /** Optional list of accessible pharmacies (for chain_owner or super_admin) */
  accessiblePharmacies?: CommercePharmacy[];
  /** Optional city/governorate display */
  cityLabel?: string;
}

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function computeOrderFinancials(order: DawayaCommerceOrder): {
  gross: number;
  returnedAmount: number;
  net: number;
  isFullyReturned: boolean;
  hasReturn: boolean;
} {
  const gross = Number(order.total || 0);
  if (order.status === 'returned') {
    return {
      gross,
      returnedAmount: gross,
      net: 0,
      isFullyReturned: true,
      hasReturn: true,
    };
  }
  const itemReturns = (order.items || []).reduce((sum, item) => {
    const rQty = Math.max(0, Number(item.returnedQty || 0));
    return sum + rQty * Number(item.unitPrice || 0);
  }, 0);
  const returnedAmount = Math.min(gross, itemReturns);
  return {
    gross,
    returnedAmount,
    net: Math.max(0, gross - returnedAmount),
    isFullyReturned: returnedAmount >= gross && gross > 0,
    hasReturn: returnedAmount > 0 || order.status === 'partial_return',
  };
}

function getOrderTimestamp(order: DawayaCommerceOrder): number {
  if (typeof order.createdAt === 'number'&& Number.isFinite(order.createdAt)) return order.createdAt;
  if (typeof order.updatedAt === 'number'&& Number.isFinite(order.updatedAt)) return order.updatedAt;
  return Date.now();
}

export default function CorporatePartnerStatementPanel({
  userRole,
  pharmacyId,
  pharmacyName,
  chainId,
  chainName,
  accessiblePharmacies,
  cityLabel = '',
}: CorporatePartnerStatementPanelProps) {
  const { state, updateState } = useDawayaCommerce({ syncCloud: true });

  const isAdminUser = userRole === 'owner'|| userRole === 'super_admin'|| userRole === 'admin';
  const isChainOwner = userRole === 'chain_owner';
  const isPharmacyOwner = userRole === 'pharmacy_owner';
  const canViewFinancialStatement = isAdminUser || isChainOwner || isPharmacyOwner;

  const now = new Date();
  const [cadence, setCadence] = useState<StatementCadence>('monthly');
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth()); // 0..11
  const [selectedQuarter, setSelectedQuarter] = useState<number>(Math.floor(now.getMonth() / 3) + 1); // 1..4
  const [selectedHalf, setSelectedHalf] = useState<number>(now.getMonth() < 6 ? 1 : 2); // 1..2

  // Scope selector for chain_owner / admin: 'ALL_CHAIN'or specific pharmacyId
  const scopedBranchList = useMemo<CommercePharmacy[]>(() => {
    if (accessiblePharmacies && accessiblePharmacies.length > 0) return accessiblePharmacies;
    if (isAdminUser) return state.pharmacies;
    if (isChainOwner && chainId) {
      return state.pharmacies.filter((p) => p.chainId === chainId);
    }
    return state.pharmacies.filter((p) => p.id === pharmacyId);
  }, [accessiblePharmacies, isAdminUser, isChainOwner, chainId, state.pharmacies, pharmacyId]);

  const [selectedScopeId, setSelectedScopeId] = useState<string>(
    isChainOwner && scopedBranchList.length > 1 ? 'ALL_CHAIN': pharmacyId
  );

  // Promo code quick-dispatch modal/drawer state
  const [promoTarget, setPromoTarget] = useState<{
    mode: 'single'| 'all_top10';
    patientName: string;
    patientUid?: string;
    phone?: string;
  } | null>(null);
  const [promoDiscountPct, setPromoDiscountPct] = useState<number>(10);
  const [promoCodeInput, setPromoCodeInput] = useState<string>('');
  const [promoNote, setPromoNote] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<string>('');

  // Strict Tenant-Isolated Orders
  const scopedOrders = useMemo(() => {
    const allowedIds = new Set(scopedBranchList.map((b) => b.id));
    if (allowedIds.size === 0 && pharmacyId) allowedIds.add(pharmacyId);

    return state.orders.filter((ord) => {
      // 1. Strict tenant isolation: never allow orders outside authorized pharmacyId / chainId
      if (!isAdminUser) {
        if (isChainOwner) {
          const inChain = (chainId && ord.chainId === chainId) || allowedIds.has(ord.pharmacyId);
          if (!inChain) return false;
        } else if (ord.pharmacyId !== pharmacyId) {
          return false;
        }
      }
      // 2. Branch filter when chain_owner or admin selects a specific branch
      if (selectedScopeId !== 'ALL_CHAIN'&& selectedScopeId !== 'ALL_PLATFORM') {
        if (ord.pharmacyId !== selectedScopeId) return false;
      }

      // 3. Date window filter (monthly / quarterly / semi_annual / annual)
      const ts = getOrderTimestamp(ord);
      const d = new Date(ts);
      if (d.getFullYear() !== selectedYear) return false;
      const m = d.getMonth();
      if (cadence === 'monthly') return m === selectedMonth;
      if (cadence === 'quarterly') {
        const startM = (selectedQuarter - 1) * 3;
        return m >= startM && m <= startM + 2;
      }
      if (cadence === 'semi_annual') {
        return selectedHalf === 1 ? m <= 5 : m >= 6;
      }
      return true; // annual
    });
  }, [
    state.orders,
    scopedBranchList,
    pharmacyId,
    isAdminUser,
    isChainOwner,
    chainId,
    selectedScopeId,
    selectedYear,
    cadence,
    selectedMonth,
    selectedQuarter,
    selectedHalf,
  ]);

  // Accounting Reconciliation (Gross -> Returns -> Net)
  const summary = useMemo(() => {
    let grossTotal = 0;
    let returnedTotal = 0;
    let netTotal = 0;
    let totalOrderCount = 0;
    let returnCount = 0;
    let netOrderCount = 0;
    const customerSet = new Set<string>();

    const itemMap = new Map<
      string,
      { medName: string; soldQty: number; returnedQty: number; netQty: number; netValue: number }
    >();

    const customerMap = new Map<
      string,
      {
        key: string;
        patientName: string;
        patientUid?: string;
        phone?: string;
        netOrders: number;
        returnCount: number;
        netSpend: number;
        lastOrderTs: number;
      }
    >();

    scopedOrders.forEach((ord) => {
      const fin = computeOrderFinancials(ord);
      grossTotal += fin.gross;
      returnedTotal += fin.returnedAmount;
      netTotal += fin.net;
      totalOrderCount += 1;
      if (fin.hasReturn) returnCount += 1;
      if (!fin.isFullyReturned) netOrderCount += 1;

      const custKey = ord.patientUid || ord.savedPhone || ord.patientName || ord.id;
      customerSet.add(custKey);

      const prevCust = customerMap.get(custKey) || {
        key: custKey,
        patientName: ord.patientName || 'عميل دوايا',
        patientUid: ord.patientUid,
        phone: ord.savedPhone,
        netOrders: 0,
        returnCount: 0,
        netSpend: 0,
        lastOrderTs: 0,
      };
      if (!fin.isFullyReturned) prevCust.netOrders += 1;
      if (fin.hasReturn) prevCust.returnCount += 1;
      prevCust.netSpend += fin.net;
      prevCust.lastOrderTs = Math.max(prevCust.lastOrderTs, getOrderTimestamp(ord));
      customerMap.set(custKey, prevCust);

      (ord.items || []).forEach((it) => {
        const sold = Number(it.qty || 0);
        const ret = ord.status === 'returned'? sold : Math.min(sold, Number(it.returnedQty || 0));
        const netQ = Math.max(0, sold - ret);
        const netV = netQ * Number(it.unitPrice || 0);
        const prevItem = itemMap.get(it.medId || it.medName) || {
          medName: it.medName,
          soldQty: 0,
          returnedQty: 0,
          netQty: 0,
          netValue: 0,
        };
        prevItem.soldQty += sold;
        prevItem.returnedQty += ret;
        prevItem.netQty += netQ;
        prevItem.netValue += netV;
        itemMap.set(it.medId || it.medName, prevItem);
      });
    });

    const topItems = Array.from(itemMap.values())
      .sort((a, b) => b.netValue - a.netValue)
      .slice(0, 7);

    const topCustomers = Array.from(customerMap.values())
      .filter((c) => c.netSpend > 0)
      .sort((a, b) => b.netSpend - a.netSpend)
      .slice(0, 10);

    const avgOrder = netOrderCount > 0 ? netTotal / netOrderCount : 0;
    const returnRatePct = grossTotal > 0 ? (returnedTotal / grossTotal) * 100 : 0;

    return {
      grossTotal,
      returnedTotal,
      netTotal,
      totalOrderCount,
      returnCount,
      netOrderCount,
      uniqueCustomers: customerSet.size,
      avgOrder,
      returnRatePct,
      topItems,
      topCustomers,
    };
  }, [scopedOrders]);

  const activeScopeTitle = useMemo(() => {
    if (selectedScopeId === 'ALL_CHAIN') {
      return chainName ? `${chainName} — كشف مجمّع لجميع الفروع`: 'كشف مجمّع لجميع فروع السلسلة';
    }
    if (selectedScopeId === 'ALL_PLATFORM') {
      return 'جميع الصيدليات الشريكة — كشف إداري مجمّع';
    }
    const found = scopedBranchList.find((p) => p.id === selectedScopeId);
    return found ? found.name : pharmacyName;
  }, [selectedScopeId, chainName, scopedBranchList, pharmacyName]);

  const periodLabel = useMemo(() => {
    if (cadence === 'monthly') return `${ARABIC_MONTHS[selectedMonth]} ${selectedYear}`;
    if (cadence === 'quarterly') return `الربع ${selectedQuarter} — ${selectedYear}`;
    if (cadence === 'semi_annual') {
      return selectedHalf === 1 ? `النصف الأول (يناير – يونيو) ${selectedYear}`: `النصف الثاني (يوليو – ديسمبر) ${selectedYear}`;
    }
    return `الحصر السنوي الختامي — عام ${selectedYear}`;
  }, [cadence, selectedMonth, selectedQuarter, selectedHalf, selectedYear]);

  const statementCode = useMemo(() => {
    const pCode = cadence === 'monthly'? `M${selectedMonth + 1}`: cadence === 'quarterly'? `Q${selectedQuarter}`: cadence === 'semi_annual'? `H${selectedHalf}`: 'YR';
    const shortId = (selectedScopeId || pharmacyId).slice(-4).toUpperCase();
    return `STMT-${selectedYear}-${pCode}-${shortId}`;
  }, [cadence, selectedMonth, selectedQuarter, selectedHalf, selectedYear, selectedScopeId, pharmacyId]);

  const openPromoModal = (target: {
    mode: 'single'| 'all_top10';
    patientName: string;
    patientUid?: string;
    phone?: string;
  }) => {
    const prefix = (activeScopeTitle || 'DAWAYA').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'VIP';
    const rand = Math.floor(10 + Math.random() * 89);
    setPromoTarget(target);
    setPromoDiscountPct(10);
    setPromoCodeInput(`${prefix}${rand}-10`);
    setPromoNote(`شكراً لثقتك الدائمة في ${escapeHtml(activeScopeTitle)}. استمتع بخصم خاص على طلبك القادم عبر منصة دوايا.`);
  };

  const handleDispatchPromoCode = () => {
    if (!promoTarget) return;
    const cleanCode = promoCodeInput.trim().toUpperCase();
    if (!cleanCode) return;

    const targetPharmacyScope =
      selectedScopeId === 'ALL_CHAIN'|| selectedScopeId === 'ALL_PLATFORM'? pharmacyId : selectedScopeId;

    const newRule: PromoCodeRule = {
      code: cleanCode,
      scope: targetPharmacyScope,
      ownerLabel: activeScopeTitle,
      discountPct: Math.max(1, Math.min(50, Number(promoDiscountPct) || 10)),
      maxUsesPerUser: 1,
      usedCount: 0,
      active: true,
    };

    const recipients =
      promoTarget.mode === 'all_top10'
        ? summary.topCustomers
        : [
            {
              key: promoTarget.patientUid || promoTarget.patientName,
              patientName: promoTarget.patientName,
              patientUid: promoTarget.patientUid,
              phone: promoTarget.phone,
            },
          ];

    const nowTs = Date.now();
    const newMessages: CustomerInboxMessage[] = recipients.map((rec, idx) => ({
      id: `VIP-${nowTs}-${idx}`,
      from: activeScopeTitle,
      pharmacyId: targetPharmacyScope,
      chainId: chainId || undefined,
      targetPatientUid: rec.patientUid,
      targetPatientName: rec.patientName,
      title: `كود خصم ${newRule.discountPct}% من ${escapeHtml(activeScopeTitle)}`,
      body: promoNote.trim() || `استخدم الكود ${cleanCode} في طلبك القادم للحصول على خصم ${newRule.discountPct}%.`,
      code: cleanCode,
      time: 'الآن',
      read: false,
      createdAt: nowTs,
    }));

    updateState((prev) => ({
      ...prev,
      promoCodes: [newRule, ...prev.promoCodes.filter((p) => p.code !== cleanCode)],
      customerInbox: [...newMessages, ...prev.customerInbox],
    }));

    setStatusBanner(
      promoTarget.mode === 'all_top10'
        ? `تم إرسال كود الخصم (${cleanCode}) إلى ${recipients.length} عملاء في صندوق رسائلهم داخل دوايا.`
        : `تم إرسال كود الخصم (${cleanCode}) إلى ${promoTarget.patientName} في صندوق رسائله داخل دوايا.`
    );
    setPromoTarget(null);
  };

  const escapeHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));

  const handlePrintCorporatePdf = () => {
    const win = window.open('', '_blank', 'width=900,height=1050');
    if (!win) {
      setStatusBanner('يرجى السماح بفتح النوافذ المنبثقة لطباعة وحفظ كشف الحساب بصيغة PDF.');
      return;
    }

    const itemsRowsHtml =
      summary.topItems.length > 0
        ? summary.topItems
            .map(
              (it, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${escapeHtml(it.medName)}</strong></td>
            <td>${it.soldQty}</td>
            <td style="color:#B91C1C;font-weight:700;">${it.returnedQty > 0 ? `(${it.returnedQty})`: '0'}</td>
            <td><strong>${it.netQty}</strong></td>
            <td style="text-align:left;font-weight:700;">${it.netValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          </tr>`
            )
            .join('')
        : '<tr><td colspan="6"style="text-align:center;color:#64748B;">لا توجد حركة مبيعات مسجلة خلال هذه الفترة</td></tr>';

    const topCustRowsHtml =
      summary.topCustomers.length > 0
        ? summary.topCustomers
            .map(
              (c, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${escapeHtml(c.patientName)}</strong></td>
            <td>${c.netOrders} فاتورة</td>
            <td style="color:#B91C1C;">${c.returnCount > 0 ? `(${c.returnCount})`: '0'}</td>
            <td>${new Date(c.lastOrderTs).toLocaleDateString('ar-EG')}</td>
            <td style="text-align:left;font-weight:700;">${c.netSpend.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م</td>
          </tr>`
            )
            .join('')
        : '<tr><td colspan="6"style="text-align:center;color:#64748B;">لا توجد فواتير عملاء مسجلة خلال هذه الفترة</td></tr>';

    const printHtml = `<!DOCTYPE html>
<html lang="ar"dir="rtl">
<head>
  <meta charset="utf-8"/>
  <title>كشف حساب ومبيعات شريك — ${escapeHtml(activeScopeTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm; }
    body { font-family: 'Cairo', 'Tajawal', 'Noto Sans Arabic', Arial, sans-serif; color: #111827; font-size: 10pt; line-height: 1.5; margin: 0; }
    .top-bar { height: 5px; background: #0B2535; border-bottom: 2px solid #0F7659; margin-bottom: 12px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1.5px solid #0B2535; padding-bottom: 10px; margin-bottom: 12px; }
    .meta { border: 1px solid #CBD5E1; background: #F8FAFC; padding: 7px 12px; font-size: 9pt; min-width: 220px; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0 14px 0; font-size: 9.2pt; }
    th { background: #0B2535; color: #FFF; padding: 6px 9px; text-align: right; border: 1px solid #0B2535; }
    td { padding: 6px 9px; border: 1px solid #CBD5E1; }
    .net-row td { background: #ECFDF5; font-weight: 800; border-top: 2px solid #0B2535; border-bottom: 3px double #0B2535; }
    .sec { font-size: 11pt; font-weight: 800; color: #0B2535; border-bottom: 1.5px solid #0B2535; padding-bottom: 4px; margin-top: 14px; }
    .stamp { margin-top: 14px; border: 1px solid #CBD5E1; background: #F8FAFC; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center; font-size: 8.8pt; }
    .stamp-box { border: 1.5px solid #0F7659; background: #FFF; padding: 6px 14px; text-align: center; font-weight: 800; color: #0B2535; }
    .page-break { page-break-before: always; }
  </style>
</head>
<body>
  <div class="top-bar"></div>
  <div class="head">
    <div>
      <div style="font-size:15pt;font-weight:800;color:#0B2535;">منصة دوايا للرعاية الصحية | DAWAYA</div>
      <div style="font-size:9.2pt;color:#475569;">إدارة حسابات الشركاء والتسويات المالية</div>
      <div style="font-size:12pt;font-weight:800;margin-top:6px;">كشف حساب ومبيعات شريك — ${escapeHtml(activeScopeTitle)}</div>
    </div>
    <div class="meta">
      <div><strong>رقم الكشف:</strong> ${escapeHtml(statementCode)}</div>
      <div><strong>الفترة:</strong> ${escapeHtml(periodLabel)}</div>
      <div><strong>تاريخ الإصدار:</strong> ${new Date().toLocaleDateString('ar-EG')}</div>
    </div>
  </div>

  <div class="sec">أولاً: ملخص التسوية المالية وصافي المبيعات (بعد استبعاد المرتجعات)</div>
  <table>
    <thead>
      <tr><th>البيان</th><th>العدد</th><th style="text-align:left;">القيمة (ج.م)</th></tr>
    </thead>
    <tbody>
      <tr><td>إجمالي قيمة الطلبات المسلمة خلال الفترة</td><td>${summary.totalOrderCount} طلب</td><td style="text-align:left;">${summary.grossTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
      <tr><td>يُخصم: قيمة المرتجعات والاستردادات المعتمدة</td><td style="color:#B91C1C;font-weight:700;">(${summary.returnCount} مرتجع)</td><td style="text-align:left;color:#B91C1C;font-weight:700;">(${summary.returnedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })})</td></tr>
      <tr class="net-row"><td>صافي المبيعات الفعلية المحققة عبر منصة دوايا</td><td>${summary.netOrderCount} طلب صافي</td><td style="text-align:left;color:#0F7659;">${summary.netTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} ج.م</td></tr>
    </tbody>
  </table>

  <div class="sec">ثانياً: بيان حركة الأصناف الأعلى مبيعاً (صافي بعد المرتجع)</div>
  <table>
    <thead>
      <tr><th>م</th><th>اسم الصنف</th><th>المباع</th><th>المرتجع</th><th>الصافي</th><th style="text-align:left;">صافي القيمة (ج.م)</th></tr>
    </thead>
    <tbody>${itemsRowsHtml}</tbody>
  </table>

  <div class="page-break"></div>
  <div class="top-bar"></div>
  <div class="sec">ثالثاً: كشف أكثر 10 عملاء شراءً خلال الفترة (${escapeHtml(periodLabel)})</div>
  <table>
    <thead>
      <tr><th>م</th><th>اسم العميل</th><th>الفواتير الصافية</th><th>المرتجع</th><th>آخر طلب</th><th style="text-align:left;">صافي المشتريات</th></tr>
    </thead>
    <tbody>${topCustRowsHtml}</tbody>
  </table>

  <div class="stamp">
    <div><strong>ملاحظة محاسبية:</strong> يصدر هذا الكشف آلياً عن النظام المحاسبي لمنصة دوايا، وتُستبعد منه جميع الطلبات والأصناف المرتجعة تلقائياً.</div>
    <div class="stamp-box">كشف إلكتروني معتمد<br/><span style="color:#0F7659;font-size:8.5pt;">منصة دوايا | DAWAYA</span></div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(printHtml);
    win.document.close();
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {}
    }, 350);
  };

  if (!canViewFinancialStatement) {
    return (
      <section className="card"style={{ padding: '24px', borderRadius: '14px', border: '1px solid #CBD5E1', background: '#F8FAFC'}}>
        <h3 style={{ margin: '0 0 8px 0', color: '#0B2535'}}>كشف الحساب المالي مخصص لصاحب الصيدلية فقط</h3>
        <p style={{ margin: 0, color: '#475569', fontSize: '0.92rem'}}>
          حفاظاً على سرية البيانات المالية، يقتصر الاطلاع على كشوفات الحساب والمبيعات على صاحب الصيدلية أو المدير العام للسلسلة فقط.
        </p>
      </section>
    );
  }

  return (
    <section
      className="card"
      style={{
        padding: '20px',
        borderRadius: '12px',
        border: '1px solid #CBD5E1',
        borderTop: '5px solid #0B2535',
        background: '#FFFFFF',
        display: 'grid',
        gap: '16px',
      }}
    >
      {/* Top Corporate Header & Print Action */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', borderBottom: '1.5px solid #0B2535', paddingBottom: '12px'}}>
        <div>
          <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0F7659'}}>
            منصة دوايا للرعاية الصحية • إدارة حسابات الشركاء والتسويات المالية
          </div>
          <h2 style={{ margin: '2px 0 4px 0', fontSize: '1.3rem', fontWeight: 800, color: '#0B2535'}}>
            كشف حساب ومبيعات شريك
          </h2>
          <div style={{ fontSize: '0.9rem', color: '#475569'}}>
            {activeScopeTitle} • {cityLabel} • رقم الكشف: <strong dir="ltr">{statementCode}</strong>
          </div>
        </div>

        <button
          type="button"
          onClick={handlePrintCorporatePdf}
          style={{
            background: '#0B2535',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '8px',
            padding: '10px 16px',
            fontWeight: 800,
            fontSize: '0.88rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <svg viewBox="0 0 24 24"width="16"height="16"fill="none"stroke="currentColor"strokeWidth="2.2"strokeLinecap="round"strokeLinejoin="round">
            <polyline points="6 9 6 2 18 2 18 9"/>
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>
            <rect x="6"y="14"width="12"height="8"/>
          </svg>
          تحميل / طباعة الكشف (PDF)
        </button>
      </div>

      {/* Period Cadence Selector + Multi-Branch Chain Filter */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end', background: '#F8FAFC', padding: '12px', borderRadius: '8px', border: '1px solid #E2E8F0'}}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
          {(
            [
              { id: 'monthly', label: 'كشف شهري'},
              { id: 'quarterly', label: 'ربع سنوي (3 شهور)'},
              { id: 'semi_annual', label: 'نصف سنوي (6 شهور)'},
              { id: 'annual', label: 'سنوي ختامي'},
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCadence(c.id)}
              style={{
                padding: '7px 12px',
                borderRadius: '6px',
                fontSize: '0.84rem',
                fontWeight: 700,
                cursor: 'pointer',
                border: cadence === c.id ? '1.5px solid #0B2535': '1px solid #CBD5E1',
                background: cadence === c.id ? '#0B2535': '#FFFFFF',
                color: cadence === c.id ? '#FFFFFF': '#334155',
              }}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end'}}>
          {cadence === 'monthly'&& (
            <div style={{ minWidth: '130px'}}>
              <SmartChoiceSelect
                value={String(selectedMonth)}
                onChange={(val) => setSelectedMonth(Number(val))}
                options={ARABIC_MONTHS.map((m, idx) => ({ value: String(idx), label: m }))}
              />
            </div>
          )}
          {cadence === 'quarterly'&& (
            <div style={{ minWidth: '150px'}}>
              <SmartChoiceSelect
                value={String(selectedQuarter)}
                onChange={(val) => setSelectedQuarter(Number(val))}
                options={[
                  { value: '1', label: 'الربع الأول (Q1)'},
                  { value: '2', label: 'الربع الثاني (Q2)'},
                  { value: '3', label: 'الربع الثالث (Q3)'},
                  { value: '4', label: 'الربع الرابع (Q4)'},
                ]}
              />
            </div>
          )}
          {cadence === 'semi_annual'&& (
            <div style={{ minWidth: '170px'}}>
              <SmartChoiceSelect
                value={String(selectedHalf)}
                onChange={(val) => setSelectedHalf(Number(val))}
                options={[
                  { value: '1', label: 'النصف الأول (يناير – يونيو)'},
                  { value: '2', label: 'النصف الثاني (يوليو – ديسمبر)'},
                ]}
              />
            </div>
          )}
          <div style={{ minWidth: '100px'}}>
            <SmartChoiceSelect
              value={String(selectedYear)}
              onChange={(val) => setSelectedYear(Number(val))}
              options={[selectedYear - 1, selectedYear, selectedYear + 1].map((y) => ({
                value: String(y),
                label: String(y),
              }))}
            />
          </div>

          {(isChainOwner || isAdminUser) && scopedBranchList.length > 0 && (
            <div style={{ minWidth: '210px'}}>
              <SmartChoiceSelect
                value={selectedScopeId}
                onChange={(val) => setSelectedScopeId(val)}
                options={[
                  ...(isChainOwner
                    ? [{ value: 'ALL_CHAIN', label: `كل فروع السلسلة (${scopedBranchList.length})`}]
                    : []),
                  ...(isAdminUser
                    ? [{ value: 'ALL_PLATFORM', label: `كل الصيدليات الشريكة (${scopedBranchList.length})`}]
                    : []),
                  ...scopedBranchList.map((b) => ({
                    value: b.id,
                    label: b.name,
                  })),
                ]}
              />
            </div>
          )}
        </div>
      </div>

      {statusBanner && (
        <div style={{ background: '#ECFDF5', border: '1px solid #10B981', color: '#065F46', padding: '10px 14px', borderRadius: '8px', fontSize: '0.88rem', fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
          <span>{statusBanner}</span>
          <button type="button"onClick={() => setStatusBanner('')} style={{ background: 'transparent', border: 'none', color: '#065F46', fontWeight: 800, cursor: 'pointer'}}>إغلاق</button>
        </div>
      )}

      {/* 1. Financial Reconciliation Ledger (Gross - Returns = Net) */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderBottom: '1.5px solid #0B2535', paddingBottom: '4px', marginBottom: '8px'}}>
          <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#0B2535'}}>
            أولاً: ملخص التسوية المالية وصافي المبيعات ({periodLabel})
          </h3>
          <span style={{ fontSize: '0.8rem', color: '#64748B'}}>تُخصم المرتجعات تلقائياً قبل احتساب الصافي</span>
        </div>

        <div style={{ overflowX: 'auto'}}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem'}}>
            <thead>
              <tr style={{ background: '#0B2535', color: '#FFFFFF'}}>
                <th style={{ padding: '8px 10px', textAlign: 'right', border: '1px solid #0B2535'}}>البيان</th>
                <th style={{ padding: '8px 10px', textAlign: 'right', border: '1px solid #0B2535'}}>العدد</th>
                <th style={{ padding: '8px 10px', textAlign: 'left', border: '1px solid #0B2535'}}>القيمة (ج.م)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ padding: '8px 10px', border: '1px solid #CBD5E1'}}>إجمالي قيمة الطلبات المسلمة خلال الفترة</td>
                <td style={{ padding: '8px 10px', border: '1px solid #CBD5E1'}}>{summary.totalOrderCount} طلب</td>
                <td style={{ padding: '8px 10px', border: '1px solid #CBD5E1', textAlign: 'left', fontWeight: 700 }}>
                  {summary.grossTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
              </tr>
              <tr style={{ background: '#FFF5F5'}}>
                <td style={{ padding: '8px 10px', border: '1px solid #CBD5E1'}}>يُخصم: قيمة المرتجعات والاستردادات المعتمدة</td>
                <td style={{ padding: '8px 10px', border: '1px solid #CBD5E1', color: '#B91C1C', fontWeight: 700 }}>
                  ({summary.returnCount} مرتجع)
                </td>
                <td style={{ padding: '8px 10px', border: '1px solid #CBD5E1', textAlign: 'left', color: '#B91C1C', fontWeight: 700 }}>
                  ({summary.returnedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                </td>
              </tr>
              <tr style={{ background: '#ECFDF5', fontWeight: 800 }}>
                <td style={{ padding: '9px 10px', border: '1px solid #0B2535', borderTop: '2px solid #0B2535', borderBottom: '3px double #0B2535', color: '#0B2535'}}>
                  صافي المبيعات الفعلية المحققة عبر منصة دوايا
                </td>
                <td style={{ padding: '9px 10px', border: '1px solid #0B2535', borderTop: '2px solid #0B2535', borderBottom: '3px double #0B2535', color: '#0B2535'}}>
                  {summary.netOrderCount} طلب صافي
                </td>
                <td style={{ padding: '9px 10px', border: '1px solid #0B2535', borderTop: '2px solid #0B2535', borderBottom: '3px double #0B2535', textAlign: 'left', color: '#0F7659', fontSize: '1.05rem'}}>
                  {summary.netTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', border: '1px solid #CBD5E1', background: '#F8FAFC', marginTop: '10px'}}>
          <div style={{ padding: '8px 10px', textAlign: 'center', borderInlineEnd: '1px solid #CBD5E1'}}>
            <div style={{ fontSize: '0.78rem', color: '#64748B'}}>متوسط قيمة الفاتورة</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0B2535'}}>
              {summary.avgOrder.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م
            </div>
          </div>
          <div style={{ padding: '8px 10px', textAlign: 'center', borderInlineEnd: '1px solid #CBD5E1'}}>
            <div style={{ fontSize: '0.78rem', color: '#64748B'}}>إجمالي العملاء</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0B2535'}}>{summary.uniqueCustomers} عميل</div>
          </div>
          <div style={{ padding: '8px 10px', textAlign: 'center'}}>
            <div style={{ fontSize: '0.78rem', color: '#64748B'}}>نسبة المرتجعات</div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, color: summary.returnRatePct > 10 ? '#B91C1C': '#0B2535'}}>
              {summary.returnRatePct.toFixed(1)}%
            </div>
          </div>
        </div>
      </div>

      {/* 2. Top Moving Items */}
      <div>
        <div style={{ borderBottom: '1.5px solid #0B2535', paddingBottom: '4px', marginBottom: '8px'}}>
          <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#0B2535'}}>
            ثانياً: بيان حركة الأصناف الأعلى مبيعاً (صافي بعد المرتجع)
          </h3>
        </div>
        <div style={{ overflowX: 'auto'}}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem'}}>
            <thead>
              <tr style={{ background: '#0B2535', color: '#FFFFFF'}}>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>م</th>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>اسم الصنف</th>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>المباع</th>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>المرتجع</th>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>الصافي</th>
                <th style={{ padding: '7px 8px', textAlign: 'left', border: '1px solid #0B2535'}}>صافي القيمة (ج.م)</th>
              </tr>
            </thead>
            <tbody>
              {summary.topItems.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '14px', textAlign: 'center', color: '#64748B', border: '1px solid #CBD5E1'}}>
                    لا توجد مبيعات مسجلة خلال ({periodLabel}) حتى الآن.
                  </td>
                </tr>
              ) : (
                summary.topItems.map((it, idx) => (
                  <tr key={`${escapeHtml(it.medName)}-${idx}`} style={{ background: idx % 2 === 1 ? '#F8FAFC': '#FFFFFF'}}>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1'}}>{idx + 1}</td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', fontWeight: 700 }}>{it.medName}</td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1'}}>{it.soldQty}</td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', color: it.returnedQty > 0 ? '#B91C1C': '#64748B', fontWeight: 700 }}>
                      {it.returnedQty > 0 ? `(${it.returnedQty})`: '0'}
                    </td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', fontWeight: 800 }}>{it.netQty}</td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', textAlign: 'left', fontWeight: 700 }}>
                      {it.netValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Top 10 Customers Statement + 1-Click Promo Code Dispatch */}
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px', borderBottom: '1.5px solid #0B2535', paddingBottom: '6px', marginBottom: '8px'}}>
          <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#0B2535'}}>
            ثالثاً: كشف أكثر 10 عملاء شراءً (وإرسال أكواد الخصم)
          </h3>
          {summary.topCustomers.length > 0 && (
            <button
              type="button"
              onClick={() => openPromoModal({ mode: 'all_top10', patientName: `أعلى ${summary.topCustomers.length} عملاء`})}
              style={{
                background: '#0F7659',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '6px 12px',
                fontSize: '0.82rem',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              إرسال كود خصم لأعلى {summary.topCustomers.length} عملاء معاً
            </button>
          )}
        </div>

        <div style={{ overflowX: 'auto'}}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem'}}>
            <thead>
              <tr style={{ background: '#0B2535', color: '#FFFFFF'}}>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>م</th>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>اسم العميل</th>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>الفواتير الصافية</th>
                <th style={{ padding: '7px 8px', textAlign: 'right', border: '1px solid #0B2535'}}>المرتجع</th>
                <th style={{ padding: '7px 8px', textAlign: 'left', border: '1px solid #0B2535'}}>صافي المشتريات</th>
                <th style={{ padding: '7px 8px', textAlign: 'center', border: '1px solid #0B2535'}}>كود خصم</th>
              </tr>
            </thead>
            <tbody>
              {summary.topCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '14px', textAlign: 'center', color: '#64748B', border: '1px solid #CBD5E1'}}>
                    ستظهر قائمة أكثر 10 عملاء شراءً تلقائياً بمجرد إتمام فواتير خلال هذه الفترة.
                  </td>
                </tr>
              ) : (
                summary.topCustomers.map((c, idx) => (
                  <tr key={c.key} style={{ background: idx % 2 === 1 ? '#F8FAFC': '#FFFFFF'}}>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1'}}>{idx + 1}</td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', fontWeight: 700 }}>{c.patientName}</td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1'}}>{c.netOrders} فاتورة</td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', color: c.returnCount > 0 ? '#B91C1C': '#64748B'}}>
                      {c.returnCount > 0 ? `(${c.returnCount})`: '0'}
                    </td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', textAlign: 'left', fontWeight: 800 }}>
                      {c.netSpend.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م
                    </td>
                    <td style={{ padding: '7px 8px', border: '1px solid #CBD5E1', textAlign: 'center'}}>
                      <button
                        type="button"
                        onClick={() =>
                          openPromoModal({
                            mode: 'single',
                            patientName: c.patientName,
                            patientUid: c.patientUid,
                            phone: c.phone,
                          })
                        }
                        style={{
                          background: '#ECFDF5',
                          color: '#065F46',
                          border: '1px solid #10B981',
                          borderRadius: '6px',
                          padding: '4px 10px',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        إرسال كود
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Inline Promo Dispatch Box */}
        {promoTarget && (
          <div style={{ marginTop: '12px', padding: '14px', borderRadius: '10px', border: '1.5px solid #0F7659', background: '#F0FDF4', display: 'grid', gap: '10px'}}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
              <strong style={{ color: '#065F46'}}>إرسال كود خصم مباشر إلى: {promoTarget.patientName}</strong>
              <button type="button"onClick={() => setPromoTarget(null)} style={{ background: 'transparent', border: 'none', color: '#475569', fontWeight: 700, cursor: 'pointer'}}>إلغاء</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px'}}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '4px'}}>كود الخصم</label>
                <input
                  type="text"
                  dir="ltr"
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value)}
                  style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontWeight: 700 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '4px'}}>نسبة الخصم (%)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={promoDiscountPct}
                  onChange={(e) => setPromoDiscountPct(Number(e.target.value))}
                  style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontWeight: 700 }}
                />
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '4px'}}>رسالة الصيدلية للعميل</label>
              <input
                type="text"
                value={promoNote}
                onChange={(e) => setPromoNote(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #CBD5E1'}}
              />
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
              <button
                type="button"
                onClick={handleDispatchPromoCode}
                style={{ background: '#0F7659', color: '#FFFFFF', border: 'none', borderRadius: '7px', padding: '8px 16px', fontWeight: 800, cursor: 'pointer'}}
              >
                تأكيد وإرسال داخل تطبيق دوايا
              </button>
              {promoTarget.mode === 'single'&& promoTarget.phone && (
                <a
                  href={`https://wa.me/${promoTarget.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                    `${promoNote}\nكود الخصم: ${promoCodeInput.toUpperCase()} (خصم ${promoDiscountPct}%)`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ background: '#FFFFFF', color: '#065F46', border: '1px solid #0F7659', borderRadius: '7px', padding: '8px 14px', fontWeight: 700, textDecoration: 'none', fontSize: '0.86rem'}}
                >
                  فتح رسالة واتساب جاهزة
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
