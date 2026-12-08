import React, { useEffect, useMemo, useRef, useState } from 'react';
import SmartChoiceSelect from './SmartChoiceSelect';
import { Link } from 'react-router-dom';
import { UnslopIcon } from './UnslopIcons';
import { PharmacyDecisionCard, solvePharmacyOperationalDecisions } from './dawayaDecisionEngine';
import { downloadPharmacyStockTemplateCsv, exportCoreDecisionPlanCsv, exportPharmacyStockCsv, parseSpreadsheetFileDetailed } from './pharmacySheetImporter';
import PharmacySheetImportReview from './PharmacySheetImportReview';
import PharmacyReports, { ReportRange, buildPharmacyReport, buildReportCsv, downloadReportCsv } from './PharmacyReports';
import { SheetMedRef, SheetRowPlan, planSheetImport, sheetRowKey } from './pharmacySheetImportPlan';
import {
  getDawayaSearchSuggestions,
  useDawayaDrugDatabase,
} from './dawayaDrugDatabaseService';
import { usePartnerEcosystem } from './partnerService';
import {
  COMMERCE_UNIT_LABELS,
  ORDER_CHAT_TTL_MS,
  OrderItemAvailability,
  computeUnitPricing,
  encodePrivateOrderMsg,
  ensureOrderContacts,
  formatShelfBreakdown,
  getRemainingChatHours,
  getVisibleOrderChat,
  requestServerStockReturnDetailed,
  unitsToBaseTablets,
  useDawayaCommerce,
  splitOrdersByArchive,
  summarizeOrderLines,
  subscribePharmacyPrivate,
} from './dawayaCommerceStore';
import { usePharmacyStockCatchUp } from './usePharmacyStockCatchUp';

export interface DawayaPharmacyOpsSuiteProps {
  /** Strictly isolated pharmacy ID for this tenant (owners see only their bound pharmacy). */
  pharmacyId?: string;
}

export default function DawayaPharmacyOpsSuite({ pharmacyId }: DawayaPharmacyOpsSuiteProps) {
  const { state, updateState } = useDawayaCommerce({ syncCloud: true });
  const { partners: partnerPharmacies } = usePartnerEcosystem();
  const { indexItems: allDbMeds } = useDawayaDrugDatabase();
  const activePhId = pharmacyId || state.pharmacies[0]?.id || '';
  // Applies courier returns and cancellations to the shelf as soon as this pharmacy has
  // the app open anywhere, so a courier's return never waits for the operations tab.
  usePharmacyStockCatchUp(activePhId);
  // Cost prices, courier phones and the ledger live in the pharmacy's private document.
  useEffect(() => subscribePharmacyPrivate(activePhId), [activePhId]);
  const ph = useMemo(() => {
    const direct = state.pharmacies.find((p) => p.id === activePhId);
    if (direct) return direct;
    const partnerMatch = partnerPharmacies.find((p) => p.id === activePhId);
    if (partnerMatch) {
      return {
        id: partnerMatch.id,
        name: partnerMatch.nameAr || partnerMatch.name,
        ownerName: '',
        city: partnerMatch.supportedCities?.[0] || '',
        deliveryFee: 0,
        allowLooseMarkup: true,
      };
    }
    return null;
  }, [state.pharmacies, partnerPharmacies, activePhId]);

  const unifiedPrices = Boolean(state.featureFlags.unifiedPharmacyPrices);
  const [tab, setTab] = useState<'orders' | 'core' | 'rx_chat' | 'couriers' | 'stock' | 'formula' | 'coupons' | 'reports' | 'settings'>('orders');
  const [coreBudgetDraft, setCoreBudgetDraft] = useState('25000');
  const [reportRange, setReportRange] = useState<ReportRange>('7d');
  const [receiveExpiry, setReceiveExpiry] = useState('');
  const [receiveMinShelf, setReceiveMinShelf] = useState('5');
  const [receiveVelocity, setReceiveVelocity] = useState('1.5');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeMode, setBarcodeMode] = useState<'receive' | 'sell'>('sell');
  const [cameraScanActive, setCameraScanActive] = useState(false);
  const cameraScannerRef = useRef<any>(null);
  const [rxReplyDrafts, setRxReplyDrafts] = useState<Record<string, string>>({});
  const [rxQuoteDrafts, setRxQuoteDrafts] = useState<Record<string, string>>({});
  const [itemAvailDrafts, setItemAvailDrafts] = useState<Record<string, Record<string, OrderItemAvailability>>>({});
  const [itemAltDrafts, setItemAltDrafts] = useState<Record<string, Record<string, string>>>({});
  const [openChatOrderId, setOpenChatOrderId] = useState<string | null>(null);
  const [orderChatInputs, setOrderChatInputs] = useState<Record<string, string>>({});
  const [rejectingOrderId, setRejectingOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [courierPick, setCourierPick] = useState<Record<string, string>>({});
  const [courierEditingId, setCourierEditingId] = useState<string | null>(null);
  const [rejectReasonDraft, setRejectReasonDraft] = useState('الدواء غير متوفر حالياً بالصيدلية');
  const [medSearch, setMedSearch] = useState('');
  const [selectedMedId, setSelectedMedId] = useState('');
  const [selectedMedName, setSelectedMedName] = useState('');
  const [selectedMedPrice, setSelectedMedPrice] = useState<number>(50);
  const [receiveQty, setReceiveQty] = useState('10');
  const [receiveDest, setReceiveDest] = useState<'shelf' | 'warehouse'>('shelf');
  const [offlineQty, setOfflineQty] = useState('1');
  const [newCurName, setNewCurName] = useState('');
  const [newCurPhone, setNewCurPhone] = useState('');
  const [newCurArea, setNewCurArea] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoPct, setPromoPct] = useState('10');
  const [promoMax, setPromoMax] = useState('1');
  const [deliveryDraft, setDeliveryDraft] = useState(String(ph?.deliveryFee ?? 0));
  const [toast, setToast] = useState('');
  const [sheetImport, setSheetImport] = useState<{ fileName: string; plan: SheetRowPlan[]; hasDiscountColumn: boolean } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dawaya_pharmacy_alert_sound_v1') !== '0';
    } catch {
      return true;
    }
  });
  const seenOrderIdsRef = useRef<Set<string> | null>(null);
  const seenRxIdsRef = useRef<Set<string> | null>(null);

  const playNewOrderChime = () => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const playTone = (freq: number, start: number, dur: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur);
      };
      playTone(880, now, 0.16);
      playTone(1174.66, now + 0.17, 0.24);
      window.setTimeout(() => {
        try { void ctx.close(); } catch {}
      }, 600);
    } catch {
      /* audio blocked until user interaction */
    }
  };

  const toggleAlertSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try { localStorage.setItem('dawaya_pharmacy_alert_sound_v1', next ? '1' : '0'); } catch {}
      return next;
    });
  };

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3400);
  };

  const searchMatches = useMemo(() => {
    const q = medSearch.trim();
    if (q.length < 2 || !Array.isArray(allDbMeds)) return [];
    const res = getDawayaSearchSuggestions(allDbMeds, q, 6);
    return Array.isArray(res) ? res : (res?.items || []);
  }, [allDbMeds, medSearch]);

  const phIdSafe = ph?.id || '';
  const myOrders = phIdSafe ? (state.orders || []).filter((o) => o && o.pharmacyId === phIdSafe) : [];
  // Working list vs archive: finished orders never sit in the live queue.
  const { active: activeOrders, archived: archivedOrders } = splitOrdersByArchive(myOrders);
  const myRxThreads = phIdSafe ? (state.rxThreads || []).filter((r) => r && r.pharmacyId === phIdSafe) : [];
  const pendingOrdersCount = myOrders.filter((o) => o.status === 'pending').length;
  const pendingRxCount = myRxThreads.filter((r) => r.status === 'waiting_pharmacist').length;

  useEffect(() => {
    if (!phIdSafe) return;
    const curOrderIds = new Set(myOrders.map((o) => o.id));
    const curRxIds = new Set(myRxThreads.map((r) => r.id));

    if (seenOrderIdsRef.current === null) {
      seenOrderIdsRef.current = curOrderIds;
      seenRxIdsRef.current = curRxIds;
      return;
    }

    let hasNewOrder = false;
    for (const o of myOrders) {
      if (o.status === 'pending' && !seenOrderIdsRef.current.has(o.id)) {
        hasNewOrder = true;
        break;
      }
    }
    let hasNewRx = false;
    for (const r of myRxThreads) {
      if (r.status === 'waiting_pharmacist' && !seenRxIdsRef.current?.has(r.id)) {
        hasNewRx = true;
        break;
      }
    }

    seenOrderIdsRef.current = curOrderIds;
    seenRxIdsRef.current = curRxIds;

    if (hasNewOrder || hasNewRx) {
      playNewOrderChime();
      notify(
        hasNewOrder && hasNewRx
          ? '🔔 وصلت طلبات وروشتات جديدة لصيدليتك الآن!'
          : hasNewOrder
          ? '🔔 وصل طلب جديد لصيدليتك الآن — اضغط للموافقة والتجهيز!'
          : '🔔 وصلت روشتة جديدة بانتظار تسعير الصيدلي الآن!'
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myOrders.length, myRxThreads.length, phIdSafe]);

  /**
   * Stock moves that only the pharmacy is allowed to write.
   * The customer's decline and the courier's return are recorded on the order by
   * those accounts; commercePharmacies belongs to the pharmacy tenant, so the
   * pharmacy client is what writes the units back into shelf stock, once per order.
   */
  useEffect(() => {
    if (!ph) return;
    const now = Date.now();
    const needsReturnStock = (o: (typeof myOrders)[number]) =>
      !o.stockReturnAppliedAt && (o.items || []).some((it) => (it.returnedQty || 0) > 0);
    const needsDeclineStock = (o: (typeof myOrders)[number]) =>
      Boolean(o.deducted) && o.status === 'customer_declined' && !o.stockRestoreAppliedAt;

    const returns = myOrders.filter(needsReturnStock);
    const declines = myOrders.filter(needsDeclineStock);
    if (returns.length === 0 && declines.length === 0) return;

    updateState((prev) => {
      const nextInvs = { ...prev.inventories };
      const phInv = { ...(nextInvs[ph.id] || {}) };
      const nextLedger = [...(prev.stockLedger[ph.id] || [])];

      let seq = 0;
      const addUnits = (
        medId: string,
        medName: string,
        unit: 'box' | 'strip' | 'tablet',
        qty: number,
        note: string,
        label = 'مرتجع'
      ) => {
        if (qty <= 0) return;
        seq += 1;
        const existing = phInv[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
        const tabs = unitsToBaseTablets(prev, ph.id, medId, unit, qty);
        phInv[medId] = { ...existing, shelfUnits: existing.shelfUnits + tabs, outOfStock: false };
        nextLedger.unshift({
          id: `mv-auto-${now}-${seq}-${medId}`,
          type: 'return',
          medName,
          delta: `+${qty} ${COMMERCE_UNIT_LABELS[unit]} (${label})`,
          note,
          time: 'الآن',
        });
      };

      returns.forEach((o) => {
        (o.items || []).forEach((it) => {
          if ((it.returnedQty || 0) > 0) {
            addUnits(it.medId, it.medName, it.unit, Number(it.returnedQty), `مرتجع طلب ${o.id}: ${o.returnNote || 'تسليم بمرتجع'}`);
          }
        });
      });

      declines.forEach((o) => {
        (o.items || []).forEach((it) => {
          if (it.availability !== 'unavailable' && Number(it.qty) > 0) {
            addUnits(it.medId, it.medName, it.unit, Number(it.qty), `العميل رفض الطلب ${o.id} — رجع للمخزون`, 'رفض عميل');
          }
        });
      });

      nextInvs[ph.id] = phInv;
      const touchedReturns = new Set(returns.map((o) => o.id));
      const touchedDeclines = new Set(declines.map((o) => o.id));

      return {
        ...prev,
        inventories: nextInvs,
        stockLedger: { ...prev.stockLedger, [ph.id]: nextLedger },
        orders: prev.orders.map((o) => {
          if (touchedReturns.has(o.id)) return { ...o, stockReturnAppliedAt: now };
          if (touchedDeclines.has(o.id)) return { ...o, stockRestoreAppliedAt: now };
          return o;
        }),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myOrders, ph]);

  /**
   * The customer's phone and address live in their own document now, and the server only
   * hands it over once the order is accepted. Ask for it as soon as an order reaches an
   * accepted status instead of reading it off the order.
   */
  useEffect(() => {
    const ids = myOrders
      .filter((o) =>
        ['ready', 'partial_ready', 'awaiting_customer', 'picked_up', 'delivered', 'partial_return', 'returned'].includes(o.status)
      )
      .map((o) => o.id);
    void ensureOrderContacts(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myOrders.map((o) => `${o.id}:${o.status}`).join('|')]);

  if (!ph) {
    return (
      <section
        dir="rtl"
        className="card"
        style={{ padding: '20px', borderRadius: '18px', marginBottom: '16px', textAlign: 'center', color: '#64748B', fontWeight: 700 }}
      >
        لم يتم ربط صيدلية بهذا الحساب بعد — أضف الصيدلية أولاً من لوحة الأدمن.
      </section>
    );
  }
  const myCouriers = (state.couriers || []).filter((c) => c && c.pharmacyId === ph.id);
  const myLedger = (state.stockLedger && state.stockLedger[ph.id]) || [];
  const myPromos = (state.promoCodes || []).filter((p) => p && p.scope === ph.id);
  const myInventoryEntries = Object.entries((state.inventories && state.inventories[ph.id]) || {});
  const myWarehouseOrders = (state.warehouseOrders || []).filter((po) => po && po.pharmacyId === ph.id);

  const medNameById = useMemo(() => {
    const map: Record<string, { name: string; price: number }> = {};
    if (Array.isArray(allDbMeds)) {
      for (const m of allDbMeds) {
        if (m && m.i) map[m.i] = { name: m.a || m.n, price: Number(m.p) || 65 };
      }
    }
    return map;
  }, [allDbMeds]);

  const coreReport = useMemo(
    () =>
      solvePharmacyOperationalDecisions({
        state,
        pharmacyId: ph.id,
        budgetEgp: Math.max(0, Number(coreBudgetDraft) || 0),
        medNameById,
      }),
    [state, ph.id, coreBudgetDraft, medNameById]
  );

  const sendWarehousePurchaseOrder = (d: PharmacyDecisionCard) => {
    if (!d.bestWarehouse || d.recommendedOrderBoxes <= 0) {
      notify('سجّل مخزن أدوية متعاقد أولاً من بوابة مخازن الأدوية لإرسال الطلبيات مباشرة');
      return;
    }
    const now = Date.now();
    const po = {
      id: `PO-${String(now).slice(-5)}`,
      pharmacyId: ph.id,
      pharmacyName: ph.name,
      warehouseId: d.bestWarehouse.warehouseId,
      warehouseName: d.bestWarehouse.warehouseName,
      items: [
        {
          medId: d.medId,
          medName: d.medName,
          boxes: d.recommendedOrderBoxes,
          netUnitCostEgp: d.bestWarehouse.netUnitCostEgp,
          discountPct: d.bestWarehouse.discountPct,
        },
      ],
      totalNetEgp: d.bestWarehouse.totalNetCostEgp,
      status: 'sent' as const,
      note: `طلبية ذكية تلقائية من محرك دوايا كور — أولوية #${d.rank}`,
      createdAt: now,
    };
    updateState((prev) => ({
      ...prev,
      warehouseOrders: [po, ...(prev.warehouseOrders || [])],
    }));
    notify(`تم إرسال طلبية ${d.recommendedOrderBoxes} علبة من ${d.medName} إلى ${d.bestWarehouse.warehouseName} بنجاح`);
  };

  const getItemAvail = (orderId: string, itemKey: string, fallback?: OrderItemAvailability): OrderItemAvailability =>
    itemAvailDrafts[orderId]?.[itemKey] || fallback || 'available';

  const setItemAvail = (orderId: string, itemKey: string, status: OrderItemAvailability) => {
    setItemAvailDrafts((prev) => ({
      ...prev,
      [orderId]: { ...(prev[orderId] || {}), [itemKey]: status },
    }));
  };

  const setItemAlt = (orderId: string, itemKey: string, altName: string) => {
    setItemAltDrafts((prev) => ({
      ...prev,
      [orderId]: { ...(prev[orderId] || {}), [itemKey]: altName },
    }));
  };

  const approveAndRevealOrder = (orderId: string, mode: 'full' | 'partial' = 'full') => {
    const now = Date.now();
    updateState((prev) => {
      const target = prev.orders.find((o) => o.id === orderId);
      if (!target) return prev;
      const nextInvs = { ...prev.inventories };
      const phInv = { ...(nextInvs[ph.id] || {}) };
      const nextLedger = [...(prev.stockLedger[ph.id] || [])];

      const updatedItems = (target.items || []).map((it, idx) => {
        const key = `${it.medId}-${idx}`;
        const avail: OrderItemAvailability = mode === 'full' ? 'available' : getItemAvail(orderId, key, it.availability);
        const altName = (itemAltDrafts[orderId]?.[key] ?? it.alternativeName ?? '').trim();
        return {
          ...it,
          availability: avail,
          alternativeName: avail === 'alternative' && altName ? altName : undefined,
        };
      });

      const availableItems = updatedItems.filter((it) => it.availability !== 'unavailable');
      const unavailableItems = updatedItems.filter((it) => it.availability === 'unavailable');
      const altItems = updatedItems.filter((it) => it.availability === 'alternative');

      // The pharmacy's own prices win: what the patient submitted is only a quote.
      const pricedItems = updatedItems.map((it) => {
        const calc = computeUnitPricing(prev, ph.id, it.medId, Number(it.unitPrice) || 50);
        const nextPrice =
          it.unit === 'box' ? calc.boxPrice : it.unit === 'strip' ? calc.stripPrice : calc.tabletPrice;
        return {
          ...it,
          unitPrice: Number.isFinite(nextPrice) && nextPrice > 0 ? nextPrice : Number(it.unitPrice) || 0,
        };
      });
      // Orders created before the price breakdown existed keep the old cash behaviour.
      const hasPriceShape =
        typeof target.subtotal === 'number' &&
        typeof target.discount === 'number' &&
        typeof target.deliveryFee === 'number';

      if (!target.deducted) {
        availableItems.forEach((it) => {
          const cur = phInv[it.medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
          const tabs = unitsToBaseTablets(prev, ph.id, it.medId, it.unit, it.qty);
          phInv[it.medId] = { ...cur, shelfUnits: Math.max(0, cur.shelfUnits - tabs) };
          nextLedger.unshift({
            id: `mv-on-${now}-${it.medId}`,
            type: 'online',
            medName: it.medName,
            delta: `-${it.qty} ${COMMERCE_UNIT_LABELS[it.unit]}`,
            note: `خصم تلقائي — تجهيز طلب ${orderId}`,
            time: 'الآن',
          });
        });
      }
      nextInvs[ph.id] = phInv;

      const isPartial = mode === 'partial' && (unavailableItems.length > 0 || altItems.length > 0);
      // Charge every line that is still being handed over: available + substitute.
      // Only `unavailable` lines are dropped, and the dropped amount is reported.
      const partialSummary = summarizeOrderLines(pricedItems);
      const pricedSubtotal = Math.round(partialSummary.chargeable * 100) / 100;
      const pricedDiscount = hasPriceShape
        ? Math.min(Math.max(0, Number(target.discount) || 0), pricedSubtotal)
        : 0;
      const pricedDeliveryFee = hasPriceShape ? Math.max(0, Number(target.deliveryFee) || 0) : 0;
      const pricedTotal = Math.max(
        0,
        Math.round((pricedSubtotal - pricedDiscount + pricedDeliveryFee) * 100) / 100
      );
      const recalculatedCash = hasPriceShape
        ? pricedTotal
        : isPartial
        ? Math.max(0, partialSummary.chargeable)
        : target.collectedCash;

      const parts: string[] = [];
      if (isPartial) {
        parts.push('تم تجهيز الأصناف المتوفرة من طلبك.');
        if (unavailableItems.length > 0) {
          parts.push(`غير متوفر حالياً: ${unavailableItems.map((i) => i.medName).join('، ')}.`);
          parts.push(`تم خصم ${partialSummary.deduction} ج.م من الإجمالي، والمطلوب من المندوب ${recalculatedCash} ج.م.`);
        }
        parts.push('الطلب محتاج موافقتك من شاشة طلباتك: وافق عليه أو ارفضه ونرجّع المخزون.');
        if (altItems.length > 0) {
          parts.push(
            `بدائل مقترحة: ${altItems
              .map((i) => (i.alternativeName ? `${i.medName} ← ${i.alternativeName}` : i.medName))
              .join('، ')}.`
          );
        }
      } else {
        parts.push('تم تأكيد وتجهيز الطلب بالكامل وإظهار العنوان للمندوب.');
      }

      const plainReply = parts.join(' ');
      const encodedReply = encodePrivateOrderMsg(plainReply, target.id, target.pharmacyId);

      const newLostEntries = unavailableItems.map((u, idx) => ({
        id: `ld-${now}-${idx}-${u.medId}`,
        pharmacyId: ph.id,
        medId: u.medId,
        medName: u.medName,
        qty: u.qty || 1,
        timestamp: now,
      }));

      return {
        ...prev,
        inventories: nextInvs,
        stockLedger: { ...prev.stockLedger, [ph.id]: nextLedger },
        lostDemands: [...newLostEntries, ...(prev.lostDemands || [])].slice(0, 120),
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                items: pricedItems,
                ...(hasPriceShape
                  ? {
                      subtotal: pricedSubtotal,
                      discount: pricedDiscount,
                      deliveryFee: pricedDeliveryFee,
                      total: pricedTotal,
                    }
                  : {}),
                collectedCash: recalculatedCash,
                status: isPartial ? 'awaiting_customer' : 'ready',
                customerApproval: isPartial ? 'pending' : undefined,
                customerDecidedAt: undefined,
                deducted: true,
                locationRevealed: true,
                chatExpiresAt: now + ORDER_CHAT_TTL_MS,
                chat: [
                  ...(o.chat || []),
                  {
                    id: `m-${now}`,
                    sender: 'pharmacist',
                    text: encodedReply,
                    encrypted: true,
                    sentAt: now,
                    time: 'الآن',
                  },
                ],
              }
            : o
        ),
      };
    });
    notify(
      mode === 'partial'
        ? `تم تجهيز الأصناف المتوفرة وإرسال الطلب ${orderId} لموافقة العميل`
        : `تمت الموافقة على ${orderId} وخصم المخزون وإظهار العنوان والرقم تلقائيًا`
    );
  };

  /**
   * Picks the courier for one order. `courierUid` is written from the courier's
   * linked login so the courier rules can scope the order to that account.
   */
  const assignCourierToOrder = (orderId: string, courierRecordId: string) => {
    const courier = myCouriers.find((c) => c.id === courierRecordId) || null;
    if (!courier) return;
    const now = Date.now();
    updateState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              courierId: courier.id,
              courierUid: courier.uid || '',
              courierName: courier.name || '',
              courierPhone: courier.phone || '',
              courierAssignedAt: now,
              updatedAt: now,
            }
          : o
      ),
    }));
    setCourierEditingId(null);
    notify(`تم تعيين ${courier.name} لتوصيل الطلب ${orderId}`);
  };

  const rejectOrder = (orderId: string, reason: string) => {
    const cleanReason = reason.trim() || 'الدواء غير متوفر حالياً بالصيدلية';
    const now = Date.now();
    updateState((prev) => {
      const target = prev.orders.find((o) => o.id === orderId);
      if (!target) return prev;
      const updatedItems = (target.items || []).map((it, idx) => {
        const key = `${it.medId}-${idx}`;
        const avail = getItemAvail(orderId, key, it.availability);
        const altName = (itemAltDrafts[orderId]?.[key] ?? it.alternativeName ?? '').trim();
        return {
          ...it,
          availability: avail,
          alternativeName: avail === 'alternative' && altName ? altName : undefined,
        };
      });
      const plainMsg = `نعتذر عن عدم إمكانية تنفيذ الطلب حالياً — السبب: ${cleanReason}`;
      const rejLostEntries = (target.items || []).map((u, idx) => ({
        id: `ld-rej-${now}-${idx}-${u.medId}`,
        pharmacyId: ph.id,
        medId: u.medId,
        medName: u.medName,
        qty: u.qty || 1,
        timestamp: now,
      }));

      return {
        ...prev,
        lostDemands: [...rejLostEntries, ...(prev.lostDemands || [])].slice(0, 120),
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                items: updatedItems,
                status: 'rejected',
                rejectionReason: cleanReason,
                chatExpiresAt: now + ORDER_CHAT_TTL_MS,
                chat: [
                  ...(o.chat || []),
                  {
                    id: `m-${now}`,
                    sender: 'pharmacist',
                    text: encodePrivateOrderMsg(plainMsg, o.id, o.pharmacyId),
                    encrypted: true,
                    sentAt: now,
                    time: 'الآن',
                  },
                ],
              }
            : o
        ),
      };
    });
    setRejectingOrderId(null);
    notify(`تم الاعتذار عن الطلب ${orderId} وإبلاغ المريض بالسبب`);
  };

  /**
   * Cancels an offer the patient has not answered yet. The rules allow exactly one pharmacy
   * transition out of awaiting_customer that closes the order: to cancelled. The units the
   * approval deducted go back on the shelf through the server endpoint, so they land even if
   * no pharmacy device opens the app afterwards. The on-open catch-up hook stays as it is and
   * covers the case where the endpoint is unreachable.
   */
  const cancelAwaitingCustomerOrder = async (orderId: string) => {
    const now = Date.now();
    updateState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId && o.status === 'awaiting_customer'
          ? { ...o, status: 'cancelled', cancelledAt: now, cancelledBy: 'pharmacy', updatedAt: now }
          : o
      ),
    }));
    setCancellingOrderId(null);
    // The endpoint reads the order from Firestore, so the status write has to land before it
    // looks. Retry while it still answers NOT_CANCELLED, and stop at any other answer.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const result = await requestServerStockReturnDetailed(orderId, 'cancel');
      if (result.applied) {
        notify(`تم إلغاء الطلب ${orderId} ورجع المخزون للرف على السيرفر`);
        return;
      }
      if (result.already) {
        notify(`تم إلغاء الطلب ${orderId} — المخزون كان رجع للرف بالفعل`);
        return;
      }
      if (result.reason && result.reason !== 'NOT_CANCELLED') {
        notify(`تم إلغاء الطلب ${orderId} — مفيش مخزون اتخصم محتاج يرجع`);
        return;
      }
      if (!result.ok) break;
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
    // The endpoint could not run, so this order is now the on-open hook's job. The marker
    // is what lets the hook touch a cancelled order at all; without it the hook would race
    // the server call and could add the units twice.
    updateState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId && !o.stockRestoreAppliedAt ? { ...o, stockRestoreFailedAt: Date.now() } : o
      ),
    }));
    notify(`تم إلغاء الطلب ${orderId} — رجوع المخزون هيتطبق أول ما تفتح شاشة الصيدلية`);
  };

  const sendPrivateOrderMessage = (orderId: string) => {
    const draft = (orderChatInputs[orderId] || '').trim();
    if (!draft) return;
    const now = Date.now();
    updateState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              chatExpiresAt: now + ORDER_CHAT_TTL_MS,
              chat: [
                ...(o.chat || []),
                {
                  id: `m-${now}`,
                  sender: 'pharmacist',
                  text: encodePrivateOrderMsg(draft, o.id, o.pharmacyId),
                  encrypted: true,
                  sentAt: now,
                  time: 'الآن',
                },
              ],
            }
          : o
      ),
    }));
    setOrderChatInputs((prev) => ({ ...prev, [orderId]: '' }));
  };

  const clearPrivateOrderChat = (orderId: string) => {
    const now = Date.now();
    updateState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              chat: [],
              chatClearedAt: now,
            }
          : o
      ),
    }));
    notify('تم مسح المحادثة الخاصة بنجاح');
  };

  const applyBarcodeAction = (rawCode: string) => {
    const code = String(rawCode || '').trim();
    if (!code) return;
    const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
    const hit = dbList.find((m) => String(m.b || '').trim() === code);
    if (!hit) {
      notify(`لم يتم العثور على باركود "${code}" في الموسوعة — جرب البحث بالاسم.`);
      return;
    }
    const medId = hit.i;
    const medName = hit.a || hit.n;
    const now = Date.now();
    updateState((prev) => {
      const nextInvs = { ...prev.inventories };
      const phInv = { ...(nextInvs[ph.id] || {}) };
      const nextLedger = [...(prev.stockLedger[ph.id] || [])];
      const cur = phInv[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
      const boxTabs = unitsToBaseTablets(prev, ph.id, medId, 'box', 1);

      if (barcodeMode === 'receive') {
        phInv[medId] = { ...cur, shelfUnits: (cur.shelfUnits || 0) + boxTabs, outOfStock: false };
        nextLedger.unshift({
          id: `mv-bc-in-${now}`,
          type: 'receive',
          medName,
          delta: '+1 علبة (باركود)',
          note: `استلام سريع بالباركود ${code}`,
          time: 'الآن',
        });
      } else {
        const nextShelf = Math.max(0, (cur.shelfUnits || 0) - boxTabs);
        phInv[medId] = { ...cur, shelfUnits: nextShelf, outOfStock: nextShelf <= 0, lastSoldAt: now };
        nextLedger.unshift({
          id: `mv-bc-out-${now}`,
          type: 'offline',
          medName,
          delta: '-1 علبة (كاشير باركود)',
          note: `بيع نقدي سريع بالباركود ${code}`,
          time: 'الآن',
        });
      }
      nextInvs[ph.id] = phInv;
      return { ...prev, inventories: nextInvs, stockLedger: { ...prev.stockLedger, [ph.id]: nextLedger.slice(0, 120) } };
    });
    notify(barcodeMode === 'receive' ? `✓ تمت إضافة 1 علبة من ${medName} بالباركود` : `✓ تم خصم 1 علبة (بيع كاشير) من ${medName}`);
    setBarcodeInput('');
  };

  const toggleCameraBarcodeScanner = async () => {
    if (cameraScanActive) {
      try {
        await cameraScannerRef.current?.stop();
        cameraScannerRef.current?.clear();
      } catch {
        /* ignore */
      }
      cameraScannerRef.current = null;
      setCameraScanActive(false);
      return;
    }
    setCameraScanActive(true);
    window.setTimeout(async () => {
      try {
        const mod = await import('html5-qrcode');
        const scanner = new mod.Html5Qrcode('dawaya-stock-barcode-reader');
        cameraScannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 120 } },
          (decodedText: string) => {
            applyBarcodeAction(decodedText);
            void scanner.stop().catch(() => {});
            setCameraScanActive(false);
          },
          () => {}
        );
      } catch {
        notify('تعذر فتح الكاميرا — يمكنك استخدام قارئ الباركود USB مباشرة في الخانة.');
        setCameraScanActive(false);
      }
    }, 120);
  };

  const salesReport = useMemo(
    () =>
      buildPharmacyReport({
        orders: myOrders,
        lostDemands: state.lostDemands || [],
        pharmacyId: ph.id,
        range: reportRange,
      }),
    [myOrders, state.lostDemands, ph.id, reportRange]
  );

  const sheetImportSuggest = (query: string, limit: number): SheetMedRef[] => {
    const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
    if (!dbList.length) return [];
    return getDawayaSearchSuggestions(dbList, query, limit).items as unknown as SheetMedRef[];
  };

  /**
   * Reads the sheet and builds a review plan. Nothing is written here: the pharmacist
   * confirms the bindings first, so a wrong match can never silently change stock.
   */
  const handleBulkStockSheetImport = async (file: File) => {
    try {
      const parsed = await parseSpreadsheetFileDetailed(file);
      if (parsed.rows.length === 0) {
        notify('الملف فاضي أو الأعمدة مش مفهومة — نزّل النموذج الجاهز من نفس الشاشة وجرّب تاني.');
        return;
      }
      const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
      const inv = state.inventories[ph.id] || {};
      const rules = state.unitRules[ph.id] || {};
      const existingBoxes: Record<string, number> = {};
      const existingPrices: Record<string, number> = {};
      Object.keys(inv).forEach((medId) => {
        const st = inv[medId];
        const rule = rules[medId];
        const tabsPerBox = Math.max(1, (rule?.stripsPerBox || 2) * (rule?.tabsPerStrip || 10));
        existingBoxes[medId] = Math.round(((st?.shelfUnits || 0) / tabsPerBox) * 10) / 10;
        existingPrices[medId] = Number(rule?.boxPrice || 0);
      });
      const plan = planSheetImport({
        rows: parsed.rows,
        meds: dbList as unknown as SheetMedRef[],
        savedMappings: (state.sheetMappings || {})[ph.id] || {},
        existingBoxes,
        existingPrices,
        suggest: sheetImportSuggest,
      });
      setSheetImport({ fileName: file.name, plan, hasDiscountColumn: parsed.hasDiscountColumn });
    } catch (err) {
      console.error('[DAWAYA] sheet read failed:', err);
      notify('تعذر قراءة الملف — تأكد أنه بصيغة .xlsx أو .csv');
    }
  };

  /** Binds one sheet line to a catalogue item the pharmacist picked (or accepted). */
  const resolveSheetRow = (line: number, med: SheetMedRef) => {
    const rule = state.unitRules[ph.id]?.[med.i];
    const st = state.inventories[ph.id]?.[med.i];
    const tabsPerBox = Math.max(1, (rule?.stripsPerBox || 2) * (rule?.tabsPerStrip || 10));
    const oldBoxes = Math.round(((st?.shelfUnits || 0) / tabsPerBox) * 10) / 10;
    const oldPrice = Number(rule?.boxPrice || 0);
    setSheetImport((prev) =>
      prev
        ? {
            ...prev,
            plan: prev.plan.map((p) =>
              p.line === line
                ? {
                    ...p,
                    kind: 'mapped' as const,
                    medId: med.i,
                    medName: med.a || med.n || med.i,
                    score: 1,
                    suggestionId: undefined,
                    suggestionName: undefined,
                    note: 'اختيار يدوي من موسوعة دوايا',
                    oldBoxes,
                    oldPrice,
                  }
                : p
            ),
          }
        : prev
    );
  };

  /** Leaves a sheet line out of the import entirely. */
  const skipSheetRow = (line: number) => {
    setSheetImport((prev) =>
      prev
        ? {
            ...prev,
            plan: prev.plan.map((p) =>
              p.line === line
                ? { ...p, kind: 'ignored' as const, medId: undefined, medName: undefined, note: 'تجاهلته بنفسك' }
                : p
            ),
          }
        : prev
    );
  };

  /**
   * Writes only the confirmed rows, in one state update, so the new prices and shelf
   * quantities are live for customers straight away (the same path as a manual stock edit).
   * The sheet quantity is the shelf truth, so re-importing the same sheet writes the same
   * numbers and produces no new ledger rows.
   */
  const confirmSheetImport = () => {
    if (!sheetImport) return;
    const fileName = sheetImport.fileName;
    const ready = sheetImport.plan.filter(
      (p) => p.medId && p.kind !== 'ignored' && p.kind !== 'unmatched' && p.kind !== 'review'
    );
    if (ready.length === 0) return;
    const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
    const metaById = new Map<string, { name: string; price: number }>();
    dbList.forEach((m) => metaById.set(m.i, { name: m.a || m.n || m.i, price: Number(m.p) || 0 }));
    const now = Date.now();
    let wrote = 0;
    let changedRows = 0;

    updateState((prev) => {
      const nextInvs = { ...prev.inventories };
      const phInv = { ...(nextInvs[ph.id] || {}) };
      const nextRules = { ...prev.unitRules };
      const phRules = { ...(nextRules[ph.id] || {}) };
      const nextLedger = [...(prev.stockLedger[ph.id] || [])];
      const nextMappings = { ...(prev.sheetMappings || {}) };
      const phMappings = { ...(nextMappings[ph.id] || {}) };
      const seenMedIds = new Set<string>();

      ready.forEach((p, idx) => {
        const medId = p.medId as string;
        // Two sheet lines bound to the same item: the first line wins, like the duplicate rule.
        if (seenMedIds.has(medId)) return;
        seenMedIds.add(medId);
        const meta = metaById.get(medId);
        const medName = p.medName || meta?.name || medId;
        const cur = phInv[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
        const existingRule = phRules[medId];
        const tabsPerBox = Math.max(1, (existingRule?.stripsPerBox || 2) * (existingRule?.tabsPerStrip || 10));
        const oldBoxes = Math.round(((cur.shelfUnits || 0) / tabsPerBox) * 10) / 10;
        const oldPrice = Number(existingRule?.boxPrice || 0);
        const newBoxes = Math.max(0, p.newBoxes);

        if (!existingRule && !prev.featureFlags.unifiedPharmacyPrices) {
          const basePrice = p.newPrice > 0 ? p.newPrice : meta?.price || 50;
          phRules[medId] = {
            boxPrice: basePrice,
            looseBoxBase: basePrice,
            stripsPerBox: 2,
            tabsPerStrip: 10,
            allowStrip: true,
            allowTablet: false,
          };
        } else if (!prev.featureFlags.unifiedPharmacyPrices && p.newPrice > 0) {
          phRules[medId] = { ...existingRule, boxPrice: p.newPrice };
        }

        phInv[medId] = {
          ...cur,
          shelfUnits: newBoxes * tabsPerBox,
          outOfStock: newBoxes <= 0,
          expiryDate: p.row.expiryDate || cur.expiryDate,
          costPrice: p.row.costPrice > 0 ? p.row.costPrice : cur.costPrice,
          minShelfBoxes: p.row.minShelfBoxes || cur.minShelfBoxes || 5,
          dailyVelocity: p.row.dailyVelocity || cur.dailyVelocity || 1,
        };
        phMappings[sheetRowKey(p.row)] = medId;
        wrote += 1;

        const delta = Math.round((newBoxes - oldBoxes) * 10) / 10;
        const priceNote =
          prev.featureFlags.unifiedPharmacyPrices || p.newPrice <= 0 || p.newPrice === oldPrice
            ? ''
            : oldPrice > 0
              ? ` — السعر من ${oldPrice} لـ ${p.newPrice} ج.م`
              : ` — السعر ${p.newPrice} ج.م`;
        if (delta !== 0 || priceNote) {
          changedRows += 1;
          nextLedger.unshift({
            id: `mv-imp-${now}-${idx}`,
            type: 'receive',
            medName,
            delta:
              delta === 0
                ? 'بدون تغيير في الرصيد'
                : delta > 0
                  ? `+${delta} علبة (استيراد شيت)`
                  : `ناقص ${Math.abs(delta)} علبة (استيراد شيت)`,
            note: `الشيت قال ${newBoxes} علبة، كان في الرف ${oldBoxes} — استبدال من ${fileName}${priceNote}`,
            time: 'الآن',
          });
        }
      });

      nextInvs[ph.id] = phInv;
      nextRules[ph.id] = phRules;
      nextMappings[ph.id] = phMappings;
      return {
        ...prev,
        inventories: nextInvs,
        unitRules: nextRules,
        sheetMappings: nextMappings,
        stockLedger: { ...prev.stockLedger, [ph.id]: nextLedger.slice(0, 200) },
      };
    });

    setSheetImport(null);
    notify(
      `تم حفظ ${wrote} صنف من الشيت — ${changedRows} صنف اتغير رصيده أو سعره، والباقي كان مطابق. الأسعار والأرصدة ظاهرة للعملاء دلوقتي.`
    );
  };

  const calc = selectedMedId ? computeUnitPricing(state, ph.id, selectedMedId, selectedMedPrice) : null;

  const renderRealMedPicker = () => (
    <div style={{ display: 'grid', gap: '6px' }}>
      <input
        type="text"
        value={medSearch}
        onChange={(e) => setMedSearch(e.target.value)}
        placeholder="ابحث في موسوعة دوايا (26,597 دواء) لاختيار الصنف..."
        style={{ width: '100%', border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 12px', fontSize: '0.8rem', fontWeight: 700 }}
      />
      {searchMatches.length > 0 && (
        <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '4px', display: 'grid', gap: '4px' }}>
          {searchMatches.map((m) => (
            <button
              key={m.i}
              type="button"
              onClick={() => {
                setSelectedMedId(m.i);
                setSelectedMedName(m.a || m.n);
                setSelectedMedPrice(m.p && m.p > 0 ? m.p : 50);
                setMedSearch('');
              }}
              style={{
                textAlign: 'right',
                border: 'none',
                background: '#F8FAFC',
                borderRadius: '8px',
                padding: '7px 10px',
                fontSize: '0.78rem',
                fontWeight: 800,
                color: '#0D1F38',
                cursor: 'pointer',
                display: 'flex',
                justifyContent: 'space-between',
              }}
            >
              <span>{m.a || m.n}</span>
              <span style={{ color: '#0097A7' }}>{m.p ? `${m.p} ج.م` : ''}</span>
            </button>
          ))}
        </div>
      )}
      {selectedMedId && (
        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#065F46', background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '10px', padding: '7px 10px' }}>
          الصنف المختار: {selectedMedName}
        </div>
      )}
    </div>
  );

  return (
    <section
      dir="rtl"
      className="card"
      style={{
        padding: '20px',
        borderRadius: '20px',
        border: '1.5px solid #0D1F38',
        background: '#F8FAFC',
        display: 'grid',
        gap: '16px',
        marginBottom: '20px',
      }}
    >
      {(pendingOrdersCount > 0 || pendingRxCount > 0) && (
        <div
          style={{
            background: 'linear-gradient(135deg, #FEF3C7 0%, #FFEDD5 100%)',
            border: '1.5px solid #F59E0B',
            borderRadius: '14px',
            padding: '10px 14px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <strong style={{ color: '#92400E', fontSize: '0.86rem' }}>
            🔔 لديك{' '}
            {pendingOrdersCount > 0 ? `${pendingOrdersCount} طلب جديد بانتظار الموافقة` : ''}
            {pendingOrdersCount > 0 && pendingRxCount > 0 ? ' و ' : ''}
            {pendingRxCount > 0 ? `${pendingRxCount} روشتة بانتظار التسعير` : ''}
          </strong>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {pendingOrdersCount > 0 && (
              <button
                type="button"
                onClick={() => setTab('orders')}
                style={{ background: '#D97706', color: '#FFFFFF', border: 'none', borderRadius: '999px', padding: '5px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
              >
                فتح الطلبات الجديدة ({pendingOrdersCount})
              </button>
            )}
            {pendingRxCount > 0 && (
              <button
                type="button"
                onClick={() => setTab('rx_chat')}
                style={{ background: '#0F7659', color: '#FFFFFF', border: 'none', borderRadius: '999px', padding: '5px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
              >
                فتح الروشتات ({pendingRxCount})
              </button>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div style={{ background: '#0D1F38', color: '#FFFFFF', borderRight: '4px solid #138866', padding: '10px 14px', borderRadius: '12px', fontSize: '0.82rem', fontWeight: 700 }}>
          {toast}
        </div>
      )}

      {sheetImport && (
        <PharmacySheetImportReview
          fileName={sheetImport.fileName}
          plan={sheetImport.plan.map((p) => {
            if (!unifiedPrices || !p.medId) return p;
            const price = computeUnitPricing(state, ph.id, p.medId).boxPrice;
            return { ...p, oldPrice: price, newPrice: price, note: `${p.note || ''} • سعر الشيت متجاهَل` };
          })}
          suggest={sheetImportSuggest}
          onResolve={resolveSheetRow}
          onSkip={skipSheetRow}
          onConfirm={confirmSheetImport}
          onCancel={() => setSheetImport(null)}
          notice={
            unifiedPrices
              ? 'السعر الموحّد شغال: سعر البيع في الشيت متجاهَل. سعر الموسوعة هو اللي العميل بيشوفه، وأسعار الصيدلية المحفوظة مش هتتغير.'
              : sheetImport.hasDiscountColumn
              ? 'الشيت فيه عمود خصم — الاستيراد مش بيطبّق الخصم، سعر البيع اللي في الشيت هو اللي هيتسجل زي ما هو.'
              : undefined
          }
        />
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', borderBottom: '1px solid #E2E8F0', paddingBottom: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '1.08rem', color: '#0D1F38' }}>
            <UnslopIcon name="building" size={18} color="#138866" />
            <span>جناح تشغيل الصيدلية الموحد — {ph.name}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
            <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
              معزول بالكامل على صيدليتك وإشعاراتها فقط.
            </span>
            <button
              type="button"
              onClick={toggleAlertSound}
              style={{
                border: soundEnabled ? '1px solid #138866' : '1px solid #CBD5E1',
                background: soundEnabled ? '#ECFDF5' : '#F1F5F9',
                color: soundEnabled ? '#065F46' : '#475569',
                borderRadius: '999px',
                padding: '3px 10px',
                fontSize: '0.74rem',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {soundEnabled ? '🔔 التنبيه الصوتي: مفعّل' : '🔕 التنبيه الصوتي: صامت'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {(
            [
              { id: 'orders', label: `الطلبات (${activeOrders.length})`, icon: 'filetext' },
              { id: 'core', label: `مركز القرارات الذكي (${coreReport.decisions.length})`, icon: 'sparkles' },
              { id: 'rx_chat', label: `الروشتات والرسائل (${myRxThreads.length})`, icon: 'chat' },
              { id: 'couriers', label: `المناديب (${myCouriers.length})`, icon: 'truck' },
              { id: 'reports', label: 'التقارير', icon: 'filetext' },
              { id: 'stock', label: 'الجرد والنواقص', icon: 'barcode' },
              { id: 'formula', label: 'معادلة التجزئة والفرط', icon: 'calc' },
              { id: 'coupons', label: 'الأكواد و VIP', icon: 'tag' },
              { id: 'settings', label: 'التوصيل', icon: 'settings' },
            ] as Array<{ id: typeof tab; label: string; icon: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                borderRadius: '10px',
                border: tab === t.id ? '1.5px solid #138866' : '1px solid #CBD5E1',
                background: tab === t.id ? '#138866' : '#FFFFFF',
                color: tab === t.id ? '#FFFFFF' : '#0D1F38',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              <UnslopIcon name={t.icon} size={14} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

            {tab === 'core' && (
        <div style={{ display: 'grid', gap: '14px' }}>
          {/* DAWAYA Core Header & Budget Constraint */}
          <div
            style={{
              background: 'linear-gradient(135deg, #071E2E 0%, #0E3746 60%, #0F5E56 100%)',
              color: '#FFFFFF',
              borderRadius: '16px',
              padding: '16px',
              display: 'grid',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#6EE7B7' }}>
                  ⚡ DAWAYA CORE — محرك القرارات التشغيلية الحتمي (محسوب في {coreReport.computedInMs}ms • 0 قراءات Firebase)
                </div>
                <strong style={{ fontSize: '1.05rem' }}>
                  خطة الأولويات اليومية: العجز، الشراء الأمثل، الراكد، وإنقاذ الصلاحية
                </strong>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                onClick={() =>
                  exportCoreDecisionPlanCsv(
                    ph.name,
                    coreReport.decisions.map((d) => ({
                      rank: d.rank,
                      medName: d.medName,
                      severity: d.severity,
                      currentBoxes: d.currentBoxes,
                      recommendedOrderBoxes: d.recommendedOrderBoxes,
                      estimatedNetCostEgp: d.estimatedNetCostEgp,
                      freedCashEgp: d.freedCashEgp,
                      bestWarehouseName: d.bestWarehouse?.warehouseName,
                      discountPct: d.bestWarehouse?.discountPct,
                      primaryActionAr: d.primaryActionAr,
                    }))
                  )
                }
                style={{
                  background: '#10B981',
                  color: '#052E16',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '6px 12px',
                  fontSize: '0.76rem',
                  fontWeight: 900,
                  cursor: 'pointer',
                }}
              >
                ⬇ تصدير خطة الشراء (Excel/CSV)
              </button>
              <Link
                to="/warehouse-portal"
                style={{
                  background: 'rgba(255,255,255,0.14)',
                  color: '#CCFBF1',
                  border: '1px solid rgba(94,234,212,0.45)',
                  borderRadius: '10px',
                  padding: '6px 12px',
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  textDecoration: 'none',
                }}
              >
                🏢 إدارة مخازن الأدوية المتعاقدة ({(state.warehouses || []).length})
              </Link>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px' }}>
              <div style={{ background: 'rgba(16,185,129,0.16)', border: '1px solid rgba(52,211,153,0.4)', borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.72rem', color: '#A7F3D0' }}>سيولة تم إنقاذها</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#34D399' }}>{coreReport.totalFreedCashEgp} ج.م</div>
              </div>
              <div style={{ background: 'rgba(245,158,11,0.16)', border: '1px solid rgba(251,191,36,0.4)', borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.72rem', color: '#FDE68A' }}>نواقص وأولويات حرجة</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FCD34D' }}>{coreReport.criticalDeficitsCount} أصناف</div>
              </div>
              <div style={{ background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(248,113,113,0.4)', borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.72rem', color: '#FECACA' }}>رادار إنقاذ الصلاحية</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FCA5A5' }}>{coreReport.expiryRiskCount} أصناف</div>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.72rem', color: '#CBD5E1' }}>المخصص من الميزانية</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 900, color: '#FFFFFF' }}>{coreReport.allocatedBudgetEgp} ج.م</div>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#E2E8F0' }}>
                سقف ميزانية الشراء اليوم (ج.م):
              </label>
              <input
                type="number"
                min={0}
                step={500}
                value={coreBudgetDraft}
                onChange={(e) => setCoreBudgetDraft(e.target.value)}
                style={{ width: '130px', borderRadius: '9px', border: '1px solid #34D399', background: '#0F172A', color: '#FFFFFF', padding: '6px 10px', fontWeight: 800, fontSize: '0.84rem' }}
              />
              <span style={{ fontSize: '0.74rem', color: '#94A3B8' }}>
                المتبقي: {coreReport.remainingBudgetEgp} ج.م
              </span>
            </div>
          </div>

          {/* Ranked Priority Decisions */}
          {coreReport.decisions.length === 0 ? (
            <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '22px', textAlign: 'center', color: '#475569', fontWeight: 700, fontSize: '0.84rem' }}>
              لا توجد عجز أو مخاطر مسجلة حالياً — أضف أصنافك (مع تاريخ الصلاحية والحد الأدنى) من تبويب «المخزون» أو عند تسجيل أي نقص في طلبات المرضى ليبدأ المحرك فوراً في ترتيب الأولويات.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '10px' }}>
              {coreReport.decisions.map((d) => {
                const sevStyle =
                  d.severity === 'critical'
                    ? { bg: '#FEF2F2', border: '#FECACA', badgeBg: '#DC2626', label: `#${d.rank} أولوية قصوى` }
                    : d.severity === 'high'
                    ? { bg: '#FFFBEB', border: '#FDE68A', badgeBg: '#D97706', label: `#${d.rank} أولوية عالية` }
                    : d.severity === 'expiry_risk'
                    ? { bg: '#FFF1F2', border: '#FECDD3', badgeBg: '#E11D48', label: `#${d.rank} إنقاذ صلاحية FEFO` }
                    : d.severity === 'dead_stock'
                    ? { bg: '#F8FAFC', border: '#CBD5E1', badgeBg: '#475569', label: `#${d.rank} إيقاف راكد` }
                    : { bg: '#F0FDF4', border: '#BBF7D0', badgeBg: '#138866', label: `#${d.rank} إعادة تعبئة` };

                return (
                  <div
                    key={d.medId}
                    style={{
                      background: sevStyle.bg,
                      border: `1.5px solid ${sevStyle.border}`,
                      borderRadius: '14px',
                      padding: '14px',
                      display: 'grid',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <strong style={{ color: '#0D1F38', fontSize: '0.92rem' }}>{d.headlineAr}</strong>
                      <span style={{ background: sevStyle.badgeBg, color: '#FFFFFF', borderRadius: '999px', padding: '3px 10px', fontSize: '0.72rem', fontWeight: 900 }}>
                        {sevStyle.label}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#475569', fontWeight: 700 }}>{d.reasonBreakdownAr}</div>
                    <div style={{ background: '#FFFFFF', borderRadius: '10px', padding: '9px 12px', border: '1px solid #E2E8F0', fontSize: '0.8rem', color: '#0D1F38', display: 'grid', gap: '4px' }}>
                      <div>
                        <strong style={{ color: '#065F46' }}>✓ التصرف الأفضل رياضياً:</strong> {d.primaryActionAr}
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                        <strong>⇄ خيار بديل فوري:</strong> {d.secondaryActionAr}
                      </div>
                    </div>
                    {d.recommendedOrderBoxes > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={() => sendWarehousePurchaseOrder(d)}
                          style={{
                            background: '#0D1F38',
                            color: '#FFFFFF',
                            border: 'none',
                            borderRadius: '10px',
                            padding: '8px 14px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          {d.bestWarehouse
                            ? `🚚 إرسال طلبية (${d.recommendedOrderBoxes} علبة) إلى ${d.bestWarehouse.warehouseName}`
                            : `🏢 اربط مخزن أدوية لإرسال طلبية (${d.recommendedOrderBoxes} علبة)`}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Sent Purchase Orders Tracker */}
          {myWarehouseOrders.length > 0 && (
            <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '14px', display: 'grid', gap: '8px' }}>
              <strong style={{ fontSize: '0.88rem', color: '#0D1F38' }}>📦 طلبياتك المرسلة لمخازن الأدوية ({myWarehouseOrders.length})</strong>
              {myWarehouseOrders.map((po) => (
                <div key={po.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '10px', background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: '0.78rem' }}>
                  <div>
                    <strong>{po.warehouseName}</strong> ({po.id}) —{' '}
                    {(po.items || []).map((i) => `${i.medName} (${i.boxes} علبة)`).join('، ')} —{' '}
                    <strong style={{ color: '#0097A7' }}>{po.totalNetEgp} ج.م</strong>
                  </div>
                  <span style={{ fontWeight: 800, color: po.status === 'received' ? '#065F46' : '#075985' }}>
                    {po.status === 'sent' ? 'تم الإرسال للمخزن' : po.status === 'confirmed' ? 'تم التأكيد' : po.status === 'dispatched' ? 'في الطريق' : po.status === 'received' ? 'تم الاستلام ✓' : 'مرفوضة'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'orders' && (
        <div style={{ display: 'grid', gap: '12px' }}>
          {activeOrders.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#64748B', fontWeight: 700, background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
              لا توجد طلبات أونلاين واردة لصيدليتك حاليًا.{archivedOrders.length > 0 ? ' الطلبات المنتهية محفوظة في الأرشيف بالأسفل.' : ''}
            </div>
          ) : (
            activeOrders.map((o) => {
              const visibleChat = getVisibleOrderChat(o);
              const patientMsgCount = visibleChat.filter((m) => m.sender === 'patient').length;
              const isChatOpen = openChatOrderId === o.id;
              const hoursLeft = getRemainingChatHours(o);
              const hasUnavailableOrAlt = (o.items || []).some((it, idx) => {
                const st = getItemAvail(o.id, `${it.medId}-${idx}`, it.availability);
                return st === 'unavailable' || st === 'alternative';
              });
              const liveSummary = summarizeOrderLines(
                (o.items || []).map((it, idx) => ({
                  ...it,
                  availability: getItemAvail(o.id, `${it.medId}-${idx}`, it.availability),
                }))
              );
              const confirmedSummary = summarizeOrderLines(o.items || []);
              const assignedCourier = myCouriers.find((c) => c.id === o.courierId) || null;
              const courierStateLabel = !assignedCourier
                ? 'غير معيّن'
                : o.status === 'picked_up'
                ? 'مع المندوب في الطريق'
                : o.status === 'delivered'
                ? 'تم التسليم'
                : o.status === 'partial_return' || o.status === 'returned'
                ? 'تسليم بمرتجع'
                : o.status === 'ready' || o.status === 'partial_ready'
                ? 'جاهز للاستلام من الصيدلية'
                : o.status === 'awaiting_customer'
                ? 'بانتظار موافقة العميل'
                : 'بانتظار تأكيد الصيدلية';
              const statusLabelMap: Record<string, { label: string; bg: string; color: string }> = {
                pending: { label: 'طلب جديد', bg: '#FEF3C7', color: '#92400E' },
                awaiting_customer: { label: 'بانتظار موافقة العميل', bg: '#FEF3C7', color: '#92400E' },
                cancelled: { label: 'ملغي — رجع للمخزون', bg: '#E2E8F0', color: '#334155' },
                customer_declined: { label: 'العميل رفض — رجع للمخزون', bg: '#FEE2E2', color: '#991B1B' },
                ready: { label: 'تم التأكيد والتجهيز', bg: '#D1FAE5', color: '#065F46' },
                partial_ready: { label: 'تجهيز المتوفر (نواقص)', bg: '#FEF3C7', color: '#92400E' },
                rejected: { label: 'تم الاعتذار / مرفوض', bg: '#FEE2E2', color: '#991B1B' },
                picked_up: { label: 'مع المندوب', bg: '#E0F2FE', color: '#075985' },
                delivered: { label: 'تم التوصيل', bg: '#D1FAE5', color: '#065F46' },
                partial_return: { label: 'مرتجع جزئي', bg: '#F3E8FF', color: '#6B21A8' },
                returned: { label: 'مرتجع', bg: '#FFE4E6', color: '#9F1239' },
              };
              const stBadge = statusLabelMap[o.status] || { label: o.status, bg: '#F1F5F9', color: '#0D1F38' };

              return (
                <div key={o.id} style={{ background: '#FFFFFF', borderRadius: '14px', border: '1.5px solid #E2E8F0', padding: '14px', display: 'grid', gap: '10px' }}>
                  {/* Order Header + Private Chat Button next to Patient Name */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                      <div>
                        <strong style={{ color: '#0D1F38', fontSize: '0.92rem' }}>{o.patientName}</strong>
                        <span style={{ fontSize: '0.74rem', color: '#64748B', marginInlineStart: '6px' }}>({o.id})</span>
                        <div style={{ fontSize: '0.78rem', color: '#0097A7', fontWeight: 800 }}>
                          {o.status === 'pending'
                            ? `الإجمالي المتوقع بعد التأكيد: ${liveSummary.chargeable} ج.م`
                            : `الإجمالي: ${o.collectedCash} ج.م`}
                        </div>
                        {o.status === 'pending' && liveSummary.deduction > 0 && (
                          <div style={{ fontSize: '0.74rem', color: '#B91C1C', fontWeight: 800 }}>
                            يتخصم {liveSummary.deduction} ج.م ({liveSummary.unavailableCount} صنف غير متوفر) — الأصلي {liveSummary.gross} ج.م
                          </div>
                        )}
                        {o.status !== 'pending' && confirmedSummary.deduction > 0 && (
                          <div style={{ fontSize: '0.74rem', color: '#B91C1C', fontWeight: 800 }}>
                            اتخصم {confirmedSummary.deduction} ج.م (صنف غير متوفر) — الأصلي {confirmedSummary.gross} ج.م
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenChatOrderId(isChatOpen ? null : o.id)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          background: isChatOpen ? '#0D1F38' : '#ECFDF5',
                          color: isChatOpen ? '#FFFFFF' : '#065F46',
                          border: '1.5px solid #10B981',
                          borderRadius: '999px',
                          padding: '5px 12px',
                          fontSize: '0.76rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        <span>🔒 محادثة خاصة</span>
                        {visibleChat.length > 0 && (
                          <span style={{ background: patientMsgCount > 0 ? '#EF4444' : '#10B981', color: '#FFFFFF', borderRadius: '999px', padding: '1px 6px', fontSize: '0.7rem', fontWeight: 900 }}>
                            {visibleChat.length}
                          </span>
                        )}
                      </button>
                    </div>
                    <span style={{ fontSize: '0.74rem', fontWeight: 800, padding: '4px 10px', borderRadius: '8px', background: stBadge.bg, color: stBadge.color }}>
                      {stBadge.label}
                    </span>
                  </div>

                  {/* Itemized Medicine Rows (One row per medicine) */}
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {(o.items || []).map((it, idx) => {
                      const itemKey = `${it.medId}-${idx}`;
                      const curAvail = getItemAvail(o.id, itemKey, it.availability);
                      const curAlt = itemAltDrafts[o.id]?.[itemKey] ?? it.alternativeName ?? '';
                      return (
                        <div
                          key={itemKey}
                          style={{
                            display: 'grid',
                            gap: '6px',
                            padding: '8px 10px',
                            borderRadius: '10px',
                            background: curAvail === 'unavailable' ? '#FEF2F2' : curAvail === 'alternative' ? '#FFFBEB' : '#F8FAFC',
                            border: `1px solid ${curAvail === 'unavailable' ? '#FECACA' : curAvail === 'alternative' ? '#FDE68A' : '#E2E8F0'}`,
                          }}
                        >
                          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0D1F38' }}>
                              {it.medName}{' '}
                              <span style={{ color: '#475569', fontWeight: 700 }}>
                                ({it.qty} {COMMERCE_UNIT_LABELS[it.unit]}) — {Math.round(Number(it.unitPrice || 0) * Number(it.qty || 1))} ج.م
                              </span>
                            </div>
                            {o.status === 'pending' ? (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {(
                                  [
                                    { id: 'available', label: '✓ متوفر', activeBg: '#138866', activeColor: '#FFFFFF' },
                                    { id: 'unavailable', label: '✕ غير متوفر', activeBg: '#DC2626', activeColor: '#FFFFFF' },
                                    { id: 'alternative', label: '⇄ بديل', activeBg: '#D97706', activeColor: '#FFFFFF' },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setItemAvail(o.id, itemKey, opt.id)}
                                    style={{
                                      padding: '4px 8px',
                                      borderRadius: '8px',
                                      border: curAvail === opt.id ? 'none' : '1px solid #CBD5E1',
                                      background: curAvail === opt.id ? opt.activeBg : '#FFFFFF',
                                      color: curAvail === opt.id ? opt.activeColor : '#475569',
                                      fontSize: '0.72rem',
                                      fontWeight: 800,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  padding: '3px 8px',
                                  borderRadius: '7px',
                                  background: curAvail === 'unavailable' ? '#FEE2E2' : curAvail === 'alternative' ? '#FEF3C7' : '#D1FAE5',
                                  color: curAvail === 'unavailable' ? '#991B1B' : curAvail === 'alternative' ? '#92400E' : '#065F46',
                                }}
                              >
                                {curAvail === 'unavailable'
                                  ? '✕ غير متوفر'
                                  : curAvail === 'alternative'
                                  ? `⇄ بديل${it.alternativeName ? `: ${it.alternativeName}` : ''}`
                                  : '✓ متوفر'}
                              </span>
                            )}
                          </div>
                          {o.status === 'pending' && curAvail === 'alternative' && (
                            <input
                              type="text"
                              value={curAlt}
                              onChange={(e) => setItemAlt(o.id, itemKey, e.target.value)}
                              placeholder="اكتب اسم البديل المقترح للمريض..."
                              style={{ border: '1px solid #F59E0B', borderRadius: '8px', padding: '6px 10px', fontSize: '0.78rem', background: '#FFFFFF' }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Contact & Privacy Box */}
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, padding: '8px 12px', borderRadius: '10px', background: o.locationRevealed ? '#ECFDF5' : '#F8FAFC', color: o.locationRevealed ? '#065F46' : '#475569', border: '1px solid #E2E8F0' }}>
                    {(() => {
                      const oc = state.orderContacts?.[o.id];
                      const phone = oc?.phone || o.savedPhone || '';
                      const address = oc?.address || o.savedAddress || '';
                      if (!o.locationRevealed) {
                        return 'بيانات العميل (الموبايل والعنوان) بتظهر هنا أوتوماتيك أول ما تأكد الطلب — لحد ساعتها مخفية على السيرفر نفسه، مش على الشاشة بس.';
                      }
                      if (!phone && !address) {
                        return 'الطلب قديم وبيانات العميل متسجلة على مستند الطلب القديم — لو مش ظاهرة، اطلبها من العميل في المحادثة.';
                      }
                      return `العنوان والرقم: ${address} — موبايل: ${phone}`;
                    })()}
                  </div>

                  {(() => {
                    const c = (state.couriers || []).find((x) => x.id === o.courierId);
                    const cName = o.courierName || c?.name || '';
                    const cPhone = o.courierPhone || c?.phone || '';
                    if (!cName && o.status !== 'picked_up' && o.status !== 'delivered' && o.status !== 'partial_return') return null;
                    return (
                      <div style={{ fontSize: '0.78rem', fontWeight: 700, padding: '8px 12px', borderRadius: '10px', background: '#ECFEFF', color: '#155E75', border: '1px solid #CFFAFE' }}>
                        {cName
                          ? `المندوب: ${cName}${cPhone ? ` — ${cPhone}` : ''}`
                          : o.deliveredBy === 'pharmacy'
                          ? 'التسليم: الصيدلية — من غير مندوب.'
                          : 'التوصيل: الصيدلية — من غير مندوب.'}
                      </div>
                    );
                  })()}

                  {o.status === 'awaiting_customer' && (
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A' }}>
                      الطلب اتبعت للعميل عشان يوافق على المتوفر — لو رفض، الطلب بيتقفل والمخزون بيرجع تلقائيًا للرف.
                    </div>
                  )}

                  {/* The one pharmacy cancel the rules allow: an offer the patient has not answered yet. */}
                  {o.status === 'awaiting_customer' && (
                    <div style={{ border: '1px solid #FCA5A5', background: '#FFF7F7', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px' }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#991B1B' }}>
                        إلغاء الطلب قبل ما العميل يرد
                      </div>
                      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#7F1D1D' }}>
                        المخزون اللي اتخصم وقت التجهيز بيرجع للرف على السيرفر، حتى لو محدش فاتح التطبيق بعد كده.
                      </div>
                      {cancellingOrderId === o.id ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                          <button
                            type="button"
                            onClick={() => void cancelAwaitingCustomerOrder(o.id)}
                            style={{ background: '#DC2626', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer' }}
                          >
                            تأكيد إلغاء الطلب
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancellingOrderId(null)}
                            style={{ background: '#FFFFFF', color: '#334155', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                          >
                            رجوع
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCancellingOrderId(o.id)}
                          style={{ justifySelf: 'start', background: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '9px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer' }}
                        >
                          إلغاء الطلب
                        </button>
                      )}
                    </div>
                  )}

                  {o.customerApproval === 'approved' && o.status !== 'awaiting_customer' && (
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#ECFDF5', color: '#065F46', border: '1px solid #A7F3D0' }}>
                      العميل وافق على المتوفر — جاهز للتسليم للمندوب.
                    </div>
                  )}

                  {/* Delivery without a courier: any pharmacy member can hand the order over. */}
                  {(o.status === 'ready' || o.status === 'partial_ready' || o.status === 'picked_up') && (
                    <div style={{ border: '1px solid #A7F3D0', background: '#F0FDF9', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px' }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 900, color: '#065F46' }}>
                        تسليم من الصيدلية نفسها — مش لازم مندوب
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {o.status !== 'picked_up' && (
                          <button
                            type="button"
                            onClick={() => {
                              const now = Date.now();
                              updateState((prev) => ({
                                ...prev,
                                orders: prev.orders.map((x) =>
                                  x.id === o.id ? { ...x, status: 'picked_up', pickedUpAt: now, updatedAt: now } : x
                                ),
                              }));
                              notify('الطلب اتسجل «مع موظف الصيدلية» — في الطريق للعميل');
                            }}
                            style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                          >
                            استلمه موظف الصيدلية
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const now = Date.now();
                            updateState((prev) => ({
                              ...prev,
                              orders: prev.orders.map((x) =>
                                x.id === o.id
                                  ? { ...x, status: 'delivered', deliveredAt: now, deliveredBy: 'pharmacy', updatedAt: now }
                                  : x
                              ),
                            }));
                            notify('تم تسجيل التسليم للعميل — الطلب راح للأرشيف');
                          }}
                          style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                        >
                          تم التسليم للعميل
                        </button>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#475569', fontWeight: 700 }}>
                        التسليم بيتسجل باسم الصيدلية، ومش بيحتاج حساب مندوب ولا ربط uid.
                      </div>
                    </div>
                  )}

                  {/* Courier assignment + live delivery state */}
                  <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px', background: '#F8FAFC' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: 900, color: '#0D1F38' }}>المندوب المسؤول عن التوصيل</span>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          padding: '3px 8px',
                          borderRadius: '7px',
                          background: !assignedCourier
                            ? '#FEF3C7'
                            : o.status === 'picked_up'
                            ? '#E0F2FE'
                            : o.status === 'delivered' || o.status === 'partial_return' || o.status === 'returned'
                            ? '#D1FAE5'
                            : '#E6F4EF',
                          color: !assignedCourier
                            ? '#92400E'
                            : o.status === 'picked_up'
                            ? '#075985'
                            : o.status === 'delivered' || o.status === 'partial_return' || o.status === 'returned'
                            ? '#065F46'
                            : '#0F6E52',
                        }}
                      >
                        {courierStateLabel}
                      </span>
                    </div>

                    {assignedCourier ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.84rem', color: '#0D1F38' }}>{assignedCourier.name}</div>
                          <div style={{ fontSize: '0.76rem', color: '#0097A7', fontWeight: 700 }} dir="ltr">
                            {assignedCourier.phone}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: '#64748B' }}>{assignedCourier.area}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCourierEditingId(courierEditingId === o.id ? null : o.id)}
                          style={{ background: '#FFFFFF', color: '#0D1F38', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '6px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                        >
                          {courierEditingId === o.id ? 'إلغاء' : 'تغيير المندوب'}
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#B45309' }}>
                        المندوب اختياري: لو التوصيل بمناديب عيّن واحد، أو سلّم الطلب من الصيدلية نفسها.
                      </div>
                    )}

                    {(!assignedCourier || courierEditingId === o.id) &&
                      (myCouriers.length === 0 ? (
                        <span style={{ fontSize: '0.76rem', color: '#64748B' }}>أضف مندوب من تاب «المناديب» الأول.</span>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                          <select
                            value={courierPick[o.id] || assignedCourier?.id || myCouriers[0].id}
                            onChange={(e) => setCourierPick((prev) => ({ ...prev, [o.id]: e.target.value }))}
                            style={{ flex: '0 1 240px', maxWidth: '240px', border: '1.5px solid #CBD5E1', borderRadius: '9px', padding: '7px 10px', fontSize: '0.78rem', fontWeight: 700, background: '#FFFFFF' }}
                          >
                            {myCouriers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} — {c.area}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => assignCourierToOrder(o.id, courierPick[o.id] || assignedCourier?.id || myCouriers[0].id)}
                            style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '7px 16px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                          >
                            تعيين
                          </button>
                        </div>
                      ))}
                  </div>

                  {o.returnNote && (
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#F3E8FF', color: '#6B21A8', border: '1px solid #E9D5FF' }}>
                      مرتجع ورجع للمخزون: {o.returnNote}
                    </div>
                  )}

                  {o.status === 'rejected' && o.rejectionReason && (
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, padding: '8px 12px', borderRadius: '10px', background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA' }}>
                      سبب الاعتذار: {o.rejectionReason}
                    </div>
                  )}

                  {/* Multi-Response Action Buttons */}
                  {o.status === 'pending' && (
                    <div style={{ display: 'grid', gap: '8px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => approveAndRevealOrder(o.id, 'full')}
                          style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
                        >
                          ✓ تأكيد وتجهيز الطلب بالكامل
                        </button>
                        <button
                          type="button"
                          onClick={() => approveAndRevealOrder(o.id, 'partial')}
                          style={{
                            background: hasUnavailableOrAlt ? '#D97706' : '#FFFBEB',
                            color: hasUnavailableOrAlt ? '#FFFFFF' : '#92400E',
                            border: '1.5px solid #F59E0B',
                            borderRadius: '10px',
                            padding: '9px 14px',
                            fontWeight: 800,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          تجهيز المتوفر فقط (إبلاغ بالنواقص)
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingOrderId(rejectingOrderId === o.id ? null : o.id)}
                          style={{ background: '#FEF2F2', color: '#B91C1C', border: '1.5px solid #FCA5A5', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
                        >
                          ✕ رفض / اعتذار عن الطلب
                        </button>
                      </div>

                      {rejectingOrderId === o.id && (
                        <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '10px', padding: '10px', display: 'grid', gap: '8px' }}>
                          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#991B1B' }}>اختر أو اكتب سبب الاعتذار للمريض:</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {[
                              'الدواء غير متوفر حالياً بالصيدلية',
                              'العنوان خارج نطاق التوصيل حالياً',
                              'الصيدلية مغلقة حالياً',
                            ].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setRejectReasonDraft(preset)}
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '999px',
                                  border: rejectReasonDraft === preset ? '1.5px solid #DC2626' : '1px solid #FECACA',
                                  background: rejectReasonDraft === preset ? '#DC2626' : '#FFFFFF',
                                  color: rejectReasonDraft === preset ? '#FFFFFF' : '#991B1B',
                                  fontSize: '0.72rem',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <input
                              type="text"
                              value={rejectReasonDraft}
                              onChange={(e) => setRejectReasonDraft(e.target.value)}
                              placeholder="سبب مخصص..."
                              style={{ flex: 1, minWidth: '180px', border: '1px solid #FCA5A5', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem' }}
                            />
                            <button
                              type="button"
                              onClick={() => rejectOrder(o.id, rejectReasonDraft)}
                              style={{ background: '#DC2626', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
                            >
                              تأكيد الرفض
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Private Encrypted 24h Auto-Expiring Chat Drawer */}
                  {isChatOpen && (
                    <div style={{ background: '#0F172A', color: '#F8FAFC', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px', border: '1px solid #1E293B' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px', borderBottom: '1px solid #1E293B', paddingBottom: '8px' }}>
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#34D399' }}>
                            🔒 محادثة خاصة ومشفّرة مع {o.patientName}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: '#94A3B8' }}>
                            تُحذف تلقائياً بعد 24 ساعة (متبقي ~{hoursLeft} ساعة)
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => clearPrivateOrderChat(o.id)}
                          style={{ background: 'rgba(239,68,68,0.15)', color: '#FCA5A5', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                        >
                          مسح المحادثة 🗑
                        </button>
                      </div>

                      <div style={{ display: 'grid', gap: '6px', maxHeight: '220px', overflowY: 'auto', padding: '2px' }}>
                        {visibleChat.length === 0 ? (
                          <div style={{ fontSize: '0.76rem', color: '#94A3B8', textAlign: 'center', padding: '10px' }}>
                            لا توجد رسائل نشطة حالياً — ابدأ محادثة خاصة مع المريض هنا.
                          </div>
                        ) : (
                          visibleChat.map((m, idx) => (
                            <div
                              key={m.id || idx}
                              style={{
                                justifySelf: m.sender === 'pharmacist' ? 'start' : 'end',
                                maxWidth: '88%',
                                padding: '7px 10px',
                                borderRadius: '10px',
                                fontSize: '0.78rem',
                                background: m.sender === 'pharmacist' ? '#138866' : '#1E293B',
                                color: '#FFFFFF',
                              }}
                            >
                              <div style={{ fontSize: '0.68rem', opacity: 0.8, marginBottom: '2px', fontWeight: 700 }}>
                                {m.sender === 'pharmacist' ? 'الصيدلية' : o.patientName} • {m.time}
                              </div>
                              <div>{m.text}</div>
                            </div>
                          ))
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        <input
                          type="text"
                          value={orderChatInputs[o.id] || ''}
                          onChange={(e) => setOrderChatInputs((prev) => ({ ...prev, [o.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') sendPrivateOrderMessage(o.id);
                          }}
                          placeholder="اكتب رسالة خاصة للمريض..."
                          style={{ flex: 1, border: '1px solid #334155', background: '#1E293B', color: '#FFFFFF', borderRadius: '9px', padding: '7px 10px', fontSize: '0.78rem' }}
                        />
                        <button
                          type="button"
                          onClick={() => sendPrivateOrderMessage(o.id)}
                          style={{ background: '#10B981', color: '#052E16', border: 'none', borderRadius: '9px', padding: '7px 14px', fontSize: '0.78rem', fontWeight: 900, cursor: 'pointer' }}
                        >
                          إرسال
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {archivedOrders.length > 0 && (
            <details style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '10px 12px' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 900, fontSize: '0.86rem', color: '#334155' }}>🗄️ الأرشيف ({archivedOrders.length})</summary>
              <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
                  {archivedOrders.map((o) => {
                    const archiveLabel: Record<string, string> = {
                      delivered: 'تم التوصيل',
                      rejected: 'تم الاعتذار',
                      returned: 'مرتجع',
                      partial_return: 'مرتجع جزئي',
                      partial_ready: 'مكتمل بنواقص',
                      customer_declined: 'رفض العميل',
                      cancelled: 'ملغي — رجع للمخزون',
                    };
                    return (
                      <div key={o.id} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '8px', background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '9px 12px', fontSize: '0.78rem', color: '#475569' }}>
                        <span style={{ fontWeight: 800, color: '#0D1F38' }}>{o.patientName}</span>
                        <span>({o.id})</span>
                        <span>{o.collectedCash} ج.م</span>
                        <span>{archiveLabel[o.status] || o.status}</span>
                        <span>{o.archivedAt ? new Date(o.archivedAt).toLocaleDateString('ar-EG') : o.time}</span>
                        {o.returnNote && (
                          <span style={{ flexBasis: '100%', color: '#6B21A8', fontWeight: 700 }}>
                            مرتجع رجع للمخزون: {o.returnNote}
                          </span>
                        )}
                      </div>
                    );
                  })}
              </div>
            </details>
          )}
        </div>
      )}

      {tab === 'couriers' && (
        <div style={{ display: 'grid', gap: '14px' }}>
          <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #A7F3D0', display: 'grid', gap: '10px' }}>
            <strong style={{ fontSize: '0.88rem', color: '#0D1F38' }}>إضافة مندوب توصيل جديد لصيدليتك</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
              <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
                <span>اسم المندوب</span>
                <input type="text" value={newCurName} onChange={(e) => setNewCurName(e.target.value)} placeholder="اكتب اسم المندوب" style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
              </label>
              <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
                <span>رقم موبايل المندوب</span>
                <input type="tel" dir="ltr" value={newCurPhone} onChange={(e) => setNewCurPhone(e.target.value)} placeholder="أدخل رقم الموبايل" style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
              </label>
              <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
                <span>منطقة التوصيل</span>
                <input type="text" value={newCurArea} onChange={(e) => setNewCurArea(e.target.value)} placeholder="نطاق التغطية" style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!newCurName.trim() || !newCurPhone.trim()) return;
                updateState((prev) => ({
                  ...prev,
                  couriers: [
                    ...prev.couriers,
                    { id: `cur-${Date.now()}`, pharmacyId: ph.id, name: newCurName.trim(), phone: newCurPhone.trim(), area: newCurArea.trim() || ph.city, active: true },
                  ],
                }));
                setNewCurName('');
                setNewCurPhone('');
                setNewCurArea('');
                notify('تمت إضافة المندوب لقائمة الصيدلية بنجاح');
              }}
              style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 16px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer', width: 'fit-content' }}
            >
              إضافة المندوب
            </button>
          </div>
          {myCouriers.length === 0 ? (
            <div style={{ padding: '18px', textAlign: 'center', color: '#64748B', fontWeight: 700, background: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
              لا يوجد مناديب مضافون بعد.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
              {myCouriers.map((c) => (
                <div key={c.id} style={{ background: '#FFFFFF', padding: '12px', borderRadius: '12px', border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.88rem' }}>{c.name}</div>
                    <div style={{ fontSize: '0.8rem', color: '#0097A7', fontWeight: 700 }} dir="ltr">{c.phone}</div>
                    <div style={{ fontSize: '0.76rem', color: '#64748B' }}>{c.area}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      updateState((prev) => ({
                        ...prev,
                        couriers: (prev.couriers || []).filter((x) => x.id !== c.id),
                      }));
                      notify(`تم حذف المندوب ${c.name}`);
                    }}
                    style={{ background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA', borderRadius: '8px', padding: '5px 10px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    حذف 🗑
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'reports' && (
        <PharmacyReports
          report={salesReport}
          range={reportRange}
          onRange={setReportRange}
          onExport={() => {
            downloadReportCsv(
              ph.name,
              buildReportCsv(myOrders, ph.id, reportRange, {
                courierNames: Object.fromEntries((myCouriers || []).map((c) => [c.id, c.name])),
              })
            );
            notify(`تم تصدير تقرير ${salesReport.rangeLabel} — ${salesReport.deliveredOrders} طلب اتسلم`);
          }}
        />
      )}

      {tab === 'stock' && (
        <div style={{ display: 'grid', gap: '14px' }}>
          <div style={{ background: 'linear-gradient(135deg, #071E2E 0%, #0F5E56 100%)', color: '#FFFFFF', padding: '14px', borderRadius: '14px', display: 'grid', gap: '8px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <strong style={{ fontSize: '0.9rem', color: '#6EE7B7' }}>📥 استيراد مخزون الصيدلية بالكامل من شيت Excel أو CSV</strong>
                <div style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
                  السيستم بيفك ملف الـ .xlsx أو .csv تلقائياً على جهازك ويطابق الباركود والأسماء مع موسوعة دوايا ويغذّي «مركز القرارات الذكي» فوراً.
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              <button
                type="button"
                onClick={() => downloadPharmacyStockTemplateCsv('pharmacy')}
                style={{ background: 'rgba(255,255,255,0.14)', color: '#FFFFFF', border: '1px solid rgba(255,255,255,0.35)', borderRadius: '9px', padding: '6px 12px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
              >
                ⬇ نموذج شيت
              </button>
              <button
                type="button"
                onClick={() => {
                  const exportRows = myInventoryEntries.map(([medId, st]) => {
                    const meta = medNameById[medId];
                    const rule = (state.unitRules && state.unitRules[ph.id]?.[medId]) || undefined;
                    const tabsPerBox = Math.max(1, (rule?.stripsPerBox || 2) * (rule?.tabsPerStrip || 10));
                    const boxes = Math.round((((st.shelfUnits || 0) / tabsPerBox) + (st.warehouseBoxes || 0)) * 10) / 10;
                    return {
                      medName: meta?.name || medId,
                      boxes,
                      expiryDate: st.expiryDate,
                      costPrice: st.costPrice,
                      publicPrice: rule?.boxPrice || meta?.price,
                      minShelfBoxes: st.minShelfBoxes,
                      dailyVelocity: st.dailyVelocity,
                    };
                  });
                  exportPharmacyStockCsv(ph.name, exportRows);
                  notify(`تم تصدير ${exportRows.length} صنف إلى ملف Excel/CSV بنجاح`);
                }}
                style={{ background: 'rgba(52,211,153,0.2)', color: '#A7F3D0', border: '1px solid rgba(52,211,153,0.45)', borderRadius: '9px', padding: '6px 12px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
              >
                ⬇ تصدير المخزون الحالي
              </button>
              </div>
            </div>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                background: '#10B981',
                color: '#052E16',
                padding: '8px 14px',
                borderRadius: '10px',
                fontWeight: 900,
                fontSize: '0.8rem',
                cursor: 'pointer',
                width: 'fit-content',
              }}
            >
              <span>📂 اختر ملف Excel (.xlsx) أو CSV للاستيراد التلقائي</span>
              <input
                type="file"
                accept=".xlsx,.csv,.tsv,.txt"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleBulkStockSheetImport(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {/* Quick Barcode Stock & POS Scanner (USB Scanner + Camera) */}
          <div style={{ background: '#FFFFFF', border: '1.5px solid #CBD5E1', borderRadius: '14px', padding: '12px', display: 'grid', gap: '8px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <strong style={{ fontSize: '0.86rem', color: '#0D1F38' }}>⚡ مسح الباركود السريع (سكانر USB أو كاميرا الموبايل)</strong>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setBarcodeMode('sell')}
                  style={{ padding: '4px 10px', borderRadius: '8px', border: 'none', background: barcodeMode === 'sell' ? '#DC2626' : '#F1F5F9', color: barcodeMode === 'sell' ? '#FFFFFF' : '#475569', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                >
                  − بيع سريع (كاشير)
                </button>
                <button
                  type="button"
                  onClick={() => setBarcodeMode('receive')}
                  style={{ padding: '4px 10px', borderRadius: '8px', border: 'none', background: barcodeMode === 'receive' ? '#138866' : '#F1F5F9', color: barcodeMode === 'receive' ? '#FFFFFF' : '#475569', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                >
                  + إضافة للمخزون
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <input
                type="text"
                dir="ltr"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyBarcodeAction(barcodeInput);
                }}
                placeholder="امسح الباركود بسكانر الكمبيوتر أو اكتبه واضغط Enter..."
                style={{ flex: 1, minWidth: '180px', border: '1.5px solid #CBD5E1', borderRadius: '9px', padding: '8px 10px', fontSize: '0.82rem', fontWeight: 700 }}
              />
              <button
                type="button"
                onClick={() => applyBarcodeAction(barcodeInput)}
                style={{ background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '9px', padding: '8px 14px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
              >
                تنفيذ
              </button>
              <button
                type="button"
                onClick={() => void toggleCameraBarcodeScanner()}
                style={{ background: cameraScanActive ? '#DC2626' : '#ECFDF5', color: cameraScanActive ? '#FFFFFF' : '#065F46', border: '1px solid #10B981', borderRadius: '9px', padding: '8px 12px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}
              >
                {cameraScanActive ? 'إغلاق الكاميرا ✕' : '📷 فتح الكاميرا'}
              </button>
            </div>
            {cameraScanActive && (
              <div id="dawaya-stock-barcode-reader" style={{ width: '100%', maxWidth: '340px', marginInline: 'auto', borderRadius: '10px', overflow: 'hidden' }} />
            )}
          </div>
          <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #A7F3D0', display: 'grid', gap: '10px' }}>
            <strong style={{ fontSize: '0.86rem' }}>اختيار الدواء للتوريد أو الخصم الأوفلاين</strong>
            {renderRealMedPicker()}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input type="number" min={1} value={receiveQty} onChange={(e) => setReceiveQty(e.target.value)} style={{ width: '76px', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px', fontWeight: 800 }} />
                <SmartChoiceSelect value={receiveDest} onChange={(v) => setReceiveDest(v as 'shelf' | 'warehouse')} options={[{ value: 'shelf', label: 'للرف' }, { value: 'warehouse', label: 'للمخزن' }]} />
                <button
                  type="button"
                  disabled={!selectedMedId}
                  onClick={() => {
                    if (!selectedMedId) return;
                    const qty = Math.max(1, Number(receiveQty) || 1);
                    updateState((prev) => {
                      const c = computeUnitPricing(prev, ph.id, selectedMedId, selectedMedPrice);
                      const cur = prev.inventories[ph.id]?.[selectedMedId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
                      const updated = receiveDest === 'shelf' ? { ...cur, shelfUnits: cur.shelfUnits + qty * c.totalTabs, outOfStock: false } : { ...cur, warehouseBoxes: cur.warehouseBoxes + qty, outOfStock: false };
                      return {
                        ...prev,
                        inventories: { ...prev.inventories, [ph.id]: { ...(prev.inventories[ph.id] || {}), [selectedMedId]: updated } },
                        stockLedger: {
                          ...prev.stockLedger,
                          [ph.id]: [{ id: `mv-in-${Date.now()}`, type: 'receive', medName: selectedMedName, delta: `+${qty} علبة`, note: 'توريد جديد', time: 'الآن' }, ...(prev.stockLedger[ph.id] || [])],
                        },
                      };
                    });
                    notify(`تم تسجيل توريد +${qty} علبة`);
                  }}
                  style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 14px', fontWeight: 800, fontSize: '0.78rem', cursor: selectedMedId ? 'pointer' : 'not-allowed', opacity: selectedMedId ? 1 : 0.5 }}
                >
                  توريد
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input type="number" min={1} value={offlineQty} onChange={(e) => setOfflineQty(e.target.value)} style={{ width: '76px', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px', fontWeight: 800 }} />
                <button
                  type="button"
                  disabled={!selectedMedId}
                  onClick={() => {
                    if (!selectedMedId) return;
                    const qty = Math.max(1, Number(offlineQty) || 1);
                    updateState((prev) => {
                      const tabs = unitsToBaseTablets(prev, ph.id, selectedMedId, 'strip', qty);
                      const cur = prev.inventories[ph.id]?.[selectedMedId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
                      return {
                        ...prev,
                        inventories: { ...prev.inventories, [ph.id]: { ...(prev.inventories[ph.id] || {}), [selectedMedId]: { ...cur, shelfUnits: Math.max(0, cur.shelfUnits - tabs) } } },
                        stockLedger: {
                          ...prev.stockLedger,
                          [ph.id]: [{ id: `mv-off-${Date.now()}`, type: 'offline', medName: selectedMedName, delta: `-${qty} شريط`, note: 'بيع أوفلاين (كاشير)', time: 'الآن' }, ...(prev.stockLedger[ph.id] || [])],
                        },
                      };
                    });
                    notify(`تم خصم ${qty} شريط (بيع أوفلاين)`);
                  }}
                  style={{ flex: 1, background: '#0D1F38', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px', fontWeight: 800, fontSize: '0.78rem', cursor: selectedMedId ? 'pointer' : 'not-allowed', opacity: selectedMedId ? 1 : 0.5 }}
                >
                  خصم بيع أوفلاين (شريط)
                </button>
              </div>
            </div>
          </div>

          {myInventoryEntries.length === 0 ? (
            <div style={{ padding: '20px', textAlign: 'center', color: '#64748B', fontWeight: 700, background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
              لا توجد أصناف مسجلة في جرد صيدليتك بعد — ابحث عن أي دواء بالأعلى وسجّل كميته الواردة.
            </div>
          ) : (
            <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'right' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '10px' }}>الدواء</th>
                    <th style={{ padding: '10px' }}>رصيد الرف الدقيق</th>
                    <th style={{ padding: '10px' }}>سعر العلبة للعميل</th>
                    <th style={{ padding: '10px' }}>الحالة للعملاء</th>
                  </tr>
                </thead>
                <tbody>
                  {myInventoryEntries.map(([medId, inv]) => (
                    <tr key={medId} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '10px', fontWeight: 800 }}>{medNameById[medId]?.name || medId}</td>
                      <td style={{ padding: '10px', fontWeight: 700, color: '#138866' }}>{formatShelfBreakdown(state, ph.id, medId)}</td>
                      <td style={{ padding: '10px', fontWeight: 800 }}>{computeUnitPricing(state, ph.id, medId, medNameById[medId]?.price).boxPrice || 'غير متاح'} ج.م{unifiedPrices && <small style={{ display: 'block', color: '#047857' }}>موحّد من الموسوعة</small>}</td>
                      <td style={{ padding: '10px' }}>
                        <button
                          type="button"
                          onClick={() =>
                            updateState((prev) => ({
                              ...prev,
                              inventories: {
                                ...prev.inventories,
                                [ph.id]: { ...(prev.inventories[ph.id] || {}), [medId]: { ...inv, outOfStock: !inv.outOfStock } },
                              },
                            }))
                          }
                          style={{ border: 'none', borderRadius: '8px', padding: '5px 10px', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer', background: inv.outOfStock ? '#FFE4E6' : '#ECFDF5', color: inv.outOfStock ? '#9F1239' : '#065F46' }}
                        >
                          {inv.outOfStock ? 'غير متوفر (نقص)' : 'متوفر للطلب'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {myLedger.length > 0 && (
            <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', display: 'grid', gap: '6px' }}>
              <strong style={{ fontSize: '0.82rem' }}>آخر حركات المخزون</strong>
              {myLedger.slice(0, 8).map((mv) => (
                <div key={mv.id} style={{ fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderRadius: '8px', background: '#F8FAFC' }}>
                  <span><strong>{mv.medName}</strong> — {mv.note}</span>
                  <strong style={{ color: mv.type === 'receive' || mv.type === 'return' ? '#138866' : '#0D1F38' }}>{mv.delta}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'formula' && (
        <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #A7F3D0', padding: '16px', display: 'grid', gap: '12px' }}>
          {unifiedPrices && <div style={{ padding: '12px', background: '#ECFDF5', color: '#065F46', borderRadius: '10px', fontWeight: 800 }}>السعر الموحّد شغال: الأسعار من الموسوعة ومقفولة هنا. أسعار صيدليتك القديمة محفوظة.</div>}
          <strong style={{ fontSize: '0.9rem' }}>معادلة التجزئة وزيادة الفرط (الحد الأقصى من الأدمن +{state.maxMarkupCapPct}%)</strong>
          {renderRealMedPicker()}
          {calc && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700 }}>سعر العلبة (ج.م)</label>
                  <input
                    type="number"
                    value={calc.boxPrice}
                    disabled={unifiedPrices}
                    onChange={(e) => {
                      if (unifiedPrices) return;
                      const val = Math.max(1, Number(e.target.value) || 1);
                      updateState((prev) => ({
                        ...prev,
                        unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, boxPrice: val } } },
                      }));
                    }}
                    style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px', fontWeight: 800 }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700, color: calc.markupActive ? '#B45309' : '#94A3B8' }}>
                    أساس سعر الفرط (حد أقصى {calc.maxAllowedBase})
                  </label>
                  <input
                    type="number"
                    disabled={!calc.markupActive}
                    value={calc.looseBoxBase}
                    onChange={(e) => {
                      const val = Math.max(calc.boxPrice, Number(e.target.value) || calc.boxPrice);
                      updateState((prev) => ({
                        ...prev,
                        unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, looseBoxBase: val } } },
                      }));
                    }}
                    style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px', fontWeight: 800, background: calc.markupActive ? '#FFFBEB' : '#F1F5F9' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700 }}>عدد الشرائط</label>
                  <input
                    type="number"
                    value={calc.stripsPerBox}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value) || 1);
                      updateState((prev) => ({
                        ...prev,
                        unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, stripsPerBox: val } } },
                      }));
                    }}
                    style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px', fontWeight: 800 }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.74rem', fontWeight: 700 }}>حبوب في الشريط</label>
                  <input
                    type="number"
                    value={calc.tabsPerStrip}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value) || 1);
                      updateState((prev) => ({
                        ...prev,
                        unitRules: { ...prev.unitRules, [ph.id]: { ...(prev.unitRules[ph.id] || {}), [selectedMedId]: { ...calc, tabsPerStrip: val } } },
                      }));
                    }}
                    style={{ width: '100%', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '8px', fontWeight: 800 }}
                  />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', background: '#0D1F38', color: '#FFFFFF', padding: '14px', borderRadius: '14px', textAlign: 'center' }}>
                <div><div style={{ fontSize: '0.72rem', color: '#CBD5E1' }}>العلبة</div><strong>{calc.boxPrice} ج.م</strong></div>
                <div><div style={{ fontSize: '0.72rem', color: '#CBD5E1' }}>الشريط</div><strong style={{ color: '#6EE7B7' }}>{calc.stripPrice} ج.م</strong></div>
                <div><div style={{ fontSize: '0.72rem', color: '#CBD5E1' }}>الحباية</div><strong style={{ color: '#67E8F9' }}>{calc.tabletPrice} ج.م</strong></div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'coupons' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
          <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #E2E8F0', display: 'grid', gap: '8px' }}>
            <strong style={{ fontSize: '0.86rem' }}>إنشاء كود خصم خاص بصيدليتك</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 70px 70px', gap: '6px' }}>
              <input type="text" value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder="الكود" style={{ border: '1px solid #CBD5E1', borderRadius: '8px', padding: '7px', fontWeight: 800 }} />
              <input type="number" value={promoPct} onChange={(e) => setPromoPct(e.target.value)} placeholder="%" style={{ border: '1px solid #CBD5E1', borderRadius: '8px', padding: '7px', fontWeight: 800 }} />
              <input type="number" value={promoMax} onChange={(e) => setPromoMax(e.target.value)} placeholder="حد" style={{ border: '1px solid #CBD5E1', borderRadius: '8px', padding: '7px', fontWeight: 800 }} />
            </div>
            <button
              type="button"
              onClick={() => {
                if (!promoCode.trim()) return;
                updateState((prev) => ({
                  ...prev,
                  promoCodes: [...prev.promoCodes, { code: promoCode.trim(), scope: ph.id, ownerLabel: ph.name, discountPct: Math.max(1, Number(promoPct) || 10), maxUsesPerUser: Math.max(1, Number(promoMax) || 1), usedCount: 0, active: true }],
                }));
                setPromoCode('');
                notify('تم إنشاء كود الخصم الخاص بصيدليتك');
              }}
              style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
            >
              إنشاء الكود
            </button>
            {myPromos.map((p) => (
              <div key={p.code} style={{ fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: '#F8FAFC', borderRadius: '8px' }}>
                <strong>{p.code} ({p.discountPct}%)</strong>
                <span>حد {p.maxUsesPerUser} مرة/عميل</span>
              </div>
            ))}
          </div>

          <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '14px', border: '1px solid #E2E8F0', display: 'grid', gap: '8px', alignContent: 'start' }}>
            <strong style={{ fontSize: '0.86rem' }}>إرسال رسالة كود خصم للعملاء الدائمين (VIP)</strong>
            <button
              type="button"
              disabled={myPromos.length === 0}
              onClick={() => {
                const code = myPromos[0]?.code;
                if (!code) return;
                updateState((prev) => ({
                  ...prev,
                  customerInbox: [{ id: `msg-${Date.now()}`, from: ph.name, title: 'هدية خاصة لعميلنا الدائم', body: `استخدم الكود ${code} في طلبك القادم من ${ph.name}.`, code, time: 'الآن', read: false }, ...prev.customerInbox],
                }));
                notify(`تم إرسال رسالة الكود ${code} إلى صندوق رسائل العملاء`);
              }}
              style={{ background: myPromos.length > 0 ? '#0D1F38' : '#CBD5E1', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.8rem', cursor: myPromos.length > 0 ? 'pointer' : 'not-allowed' }}
            >
              {myPromos.length > 0 ? `إرسال الكود (${myPromos[0].code}) للعميل الدائم` : 'أنشئ كود خصم أولاً للإرسال'}
            </button>
          </div>
        </div>
      )}

            {tab === 'rx_chat' && (
        <div style={{ display: 'grid', gap: '12px' }}>
          {myRxThreads.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#64748B', fontWeight: 700, background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
              لا توجد روشتات أو رسائل واردة من العملاء لصيدليتك حالياً.
            </div>
          ) : (
            myRxThreads.map((th) => {
              const replyVal = rxReplyDrafts[th.id] || '';
              const quoteVal = rxQuoteDrafts[th.id] || (th.quotedTotalEgp ? String(th.quotedTotalEgp) : '');
              return (
                <div key={th.id} style={{ background: '#FFFFFF', padding: '16px', borderRadius: '14px', border: '1px solid #CBD5E1', display: 'grid', gap: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid #E2E8F0', paddingBottom: '8px' }}>
                    <div>
                      <strong style={{ color: '#0D1F38' }}>{th.patientName} — محادثة ({th.id})</strong>
                      {typeof th.quotedTotalEgp === 'number' && th.quotedTotalEgp > 0 && (
                        <div style={{ fontSize: '0.82rem', color: '#0F7659', fontWeight: 800 }}>التسعيرة المرسلة: {th.quotedTotalEgp.toLocaleString()} ج.م</div>
                      )}
                    </div>
                    <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800, background: th.status === 'quoted' ? '#ECFDF5' : '#FEF3C7', color: th.status === 'quoted' ? '#065F46' : '#92400E' }}>
                      {th.status === 'quoted' ? 'تم إرسال التسعيرة' : th.status === 'approved' ? 'مؤكد' : 'بانتظار رد الصيدلي'}
                    </span>
                  </div>

                  {th.prescriptionImageUrl && (
                    <div>
                      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>صورة الروشتة المرفقة:</div>
                      <a href={th.prescriptionImageUrl} target="_blank" rel="noopener noreferrer">
                        <img src={th.prescriptionImageUrl} alt="روشتة العميل" style={{ maxWidth: '280px', width: '100%', borderRadius: '10px', border: '1px solid #CBD5E1', display: 'block' }} />
                      </a>
                    </div>
                  )}

                  <div style={{ display: 'grid', gap: '6px', background: '#F8FAFC', padding: '10px', borderRadius: '10px', border: '1px solid #E2E8F0' }}>
                    {th.messages.map((m, idx) => (
                      <div key={idx} style={{ fontSize: '0.82rem', color: '#0D1F38' }}>
                        <strong>{m.sender === 'patient' ? `${th.patientName}:` : 'الصيدلية:'}</strong> {m.text}
                        {m.imageDataUrl && m.imageDataUrl !== th.prescriptionImageUrl && (
                          <img src={m.imageDataUrl} alt="مرفق" style={{ maxWidth: '200px', borderRadius: '8px', display: 'block', marginTop: '4px' }} />
                        )}
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="text"
                      value={replyVal}
                      onChange={(e) => setRxReplyDrafts((prev) => ({ ...prev, [th.id]: e.target.value }))}
                      placeholder="اكتب رد الصيدلي للعميل (التوفر / البديل / التعليمات)..."
                      style={{ flex: 2, minWidth: '200px', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '8px 10px', fontSize: '0.82rem' }}
                    />
                    <input
                      type="number"
                      min={0}
                      value={quoteVal}
                      onChange={(e) => setRxQuoteDrafts((prev) => ({ ...prev, [th.id]: e.target.value }))}
                      placeholder="التسعيرة (ج.م)"
                      style={{ width: '120px', border: '1px solid #CBD5E1', borderRadius: '8px', padding: '8px 10px', fontSize: '0.82rem', fontWeight: 700 }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const txt = replyVal.trim();
                        const qNum = Number(quoteVal) || 0;
                        if (!txt && qNum <= 0) return;
                        const finalMsg =
                          txt || `تمت مراجعة الروشتة والأصناف متوفرة بإجمالي تسعيرة ${qNum.toLocaleString()} ج.م.`;
                        updateState((prev) => ({
                          ...prev,
                          rxThreads: prev.rxThreads.map((item) =>
                            item.id === th.id
                              ? {
                                  ...item,
                                  status: qNum > 0 ? 'quoted' : item.status,
                                  quotedTotalEgp: qNum > 0 ? qNum : item.quotedTotalEgp,
                                  updatedAt: Date.now(),
                                  messages: [...item.messages, { sender: 'pharmacist', text: finalMsg, time: 'الآن' }],
                                }
                              : item
                          ),
                        }));
                        setRxReplyDrafts((prev) => ({ ...prev, [th.id]: '' }));
                        notify(`تم إرسال الرد${qNum > 0 ? ` والتسعيرة (${qNum} ج.م)` : ''} إلى ${th.patientName}`);
                      }}
                      style={{ background: '#0F7659', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '8px 14px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                    >
                      إرسال الرد / التسعيرة
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div style={{ background: '#FFFFFF', padding: '16px', borderRadius: '14px', border: '1px solid #E2E8F0', maxWidth: '420px', display: 'grid', gap: '10px' }}>
          <strong style={{ fontSize: '0.88rem' }}>سعر التوصيل الخاص بـ {ph.name}</strong>
          <input type="number" min={0} value={deliveryDraft} onChange={(e) => setDeliveryDraft(e.target.value)} style={{ border: '1px solid #CBD5E1', borderRadius: '10px', padding: '9px', fontWeight: 800 }} />
          <button
            type="button"
            onClick={() => {
              const fee = Math.max(0, Number(deliveryDraft) || 0);
              updateState((prev) => ({
                ...prev,
                pharmacies: prev.pharmacies.map((x) => (x.id === ph.id ? { ...x, deliveryFee: fee } : x)),
              }));
              notify(`تم تحديث سعر التوصيل إلى ${fee === 0 ? 'مجاني' : `${fee} ج.م`}`);
            }}
            style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '10px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
          >
            حفظ سعر التوصيل
          </button>
        </div>
      )}
    </section>
  );
}
