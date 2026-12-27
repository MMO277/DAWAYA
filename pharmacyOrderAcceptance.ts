/*
 * Phase 3.3 Priority 1 — Pure transactional-acceptance planner for the main
 * Dawaya pharmacy operations screen (DawayaPharmacyOpsSuite).
 *
 * Given the authoritative cloud order document, the pharmacy private
 * document (commercePharmacyPrivate/{pharmacyId}) and the public pharmacy
 * document (commercePharmacies/{pharmacyId}, which is where the main app
 * stores unitRules), decide exactly what one acceptance (full or partial)
 * may write. No Firestore/React imports here, so every rule is unit-tested
 * in tests/pharmacyOrderAcceptance.test.ts. The runner in
 * dawayaCommerceStore.ts (acceptPharmacyOrderTransactionally) executes the
 * plan inside a single runTransaction, so the order status, the repriced
 * lines and the inventory deduction commit together or not at all.
 *
 * This replaces the old local updateState acceptance, which deducted with
 * Math.max(0, shelf - tabs) — silently clamping an oversell to zero — and
 * then fire-and-forget synced whole documents. Here insufficient stock is
 * a hard rejection naming the medicine; nothing is clamped and, because
 * the plan is computed from documents read inside the transaction (and
 * recomputed on every Firestore retry), concurrent accepts cannot oversell
 * and a duplicate accept cannot deduct twice.
 *
 * Semantics deliberately match the pharmacy app's P0-1 planner
 * (dawaya-pharmacy src/orderTransaction.ts) where the two apps share data:
 *  - Stock models: main-managed entry { shelfUnits (base tablets),
 *    warehouseBoxes, outOfStock, ... } deducts from shelfUnits;
 *    pharmacy-app sheet entry { medName/boxPrice/barcode/rxOnly,
 *    warehouseBoxes, shelfUnits (= boxes) } deducts from warehouseBoxes
 *    and keeps shelfUnits equal to it. Only touched entries are returned;
 *    every other field is preserved exactly.
 *  - A pharmacy that has not uploaded any inventory stays orderable and
 *    confirms availability itself: acceptance succeeds, nothing is
 *    deducted and `deducted` is NOT claimed (stockDeductionSkipped).
 *    Once inventory is managed, a missing/insufficient entry blocks.
 *  - Markers reuse the existing schema: order.deducted,
 *    order.stockDeductedAt, order.stockRestoreAppliedAt.
 *
 * Main-app flow: pharmacy repricing wins over the patient quote
 * (priceForLine), unavailable lines are dropped from the charge, and a
 * partial acceptance goes to awaiting_customer with customerApproval
 * 'pending' until the patient answers. Alternative lines must carry a
 * catalogue alternativeMedId + snapshot (free-text alone is rejected);
 * they are NOT deducted or charged here — totals are provisional and
 * only the customer's approval (trusted customer-decision endpoint)
 * deducts them. This mirrors the trusted accept endpoint.
 */

import { resolveUnitRules } from './unitRules.ts';

// Cost prices live in commercePharmacyCostPrivate (owner/manager
// only); a replacement inventory entry written to the shared private
// document must never carry them back in.
const stripCostKeys = (entry: AnyDoc): AnyDoc => {
  const { costPrice: _c1, cost: _c2, netUnitCostEgp: _c3, ...rest } = entry || {};
  return rest;
};

export type AcceptanceMode = 'full' | 'partial';
export type AcceptanceAvailability = 'available' | 'unavailable' | 'alternative';

export class OrderAcceptanceError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface AcceptanceLineDecision {
  medId?: string;
  availability: AcceptanceAvailability;
  alternativeMedId?: string;
  alternativeName?: string;
  /** Catalogue snapshot from the picker; server re-validates on trusted path. */
  alternative?: { medId: string; name: string; unitPrice: number; ingredient?: string; form?: string; route?: string; strength?: string };
}

/** The lines exactly as the pharmacist saw them when tapping accept. */
export interface ExpectedOrderLine {
  medId: string;
  unit: string;
  qty: number;
}

export interface OrderAcceptancePlan {
  /** True when the cloud state already reflects acceptance: write nothing. */
  noop: boolean;
  remoteStatus: string;
  /** Fields to write on commerceOrders/{id} (empty when noop). Never chat. */
  orderPatch: Record<string, unknown>;
  /**
   * Patient-facing acceptance message to append to
   * commerceOrderChats/{id} in the same transaction (null when noop).
   * Chat never rides on the courier-readable order document.
   */
  chatMessage: Record<string, unknown> | null;
  /** Retention stamp for the chat document (last message + TTL). */
  chatExpiresAt: number | null;
  /** medId -> complete replacement entry (existing fields preserved). */
  inventoryEntries: Record<string, Record<string, unknown>>;
  /** Full replacement stockLedger for the private doc, or null if untouched. */
  stockLedger: Array<Record<string, unknown>> | null;
  /** Lost-demand entries for unavailable lines (local-only report data). */
  lostDemandEntries: Array<Record<string, unknown>>;
  message: string;
}

type AnyDoc = Record<string, any>;

const UNIT_LABEL: Record<string, string> = { box: 'علبة', strip: 'شريط', tablet: 'حباية' };
const ACCEPTED_STATUSES = ['ready', 'partial_ready', 'awaiting_customer', 'picked_up', 'delivered'];

function totalTabsPerBox(unitRules: AnyDoc, medId: string): { totalTabs: number; tabsPerStrip: number } {
  const rule = (unitRules && unitRules[medId]) || {};
  // Same defaults as computeUnitPricing's fallback rule (2 strips x 10 tabs).
  const strips = Math.max(1, Number(rule.stripsPerBox) || 2);
  const tabsPerStrip = Math.max(1, Number(rule.tabsPerStrip) || 10);
  return { totalTabs: strips * tabsPerStrip, tabsPerStrip };
}

function isAppManagedEntry(entry: AnyDoc): boolean {
  return 'boxPrice' in entry || 'medName' in entry || 'barcode' in entry || 'rxOnly' in entry;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function planPharmacyOrderAcceptance(args: {
  order: AnyDoc | null;
  privateData: AnyDoc | null;
  /** Public pharmacy doc; main app stores unitRules there. */
  publicPharmacy: AnyDoc | null;
  /** Pharmacy the signed-in user is acting for; '' for platform owner. */
  expectedPharmacyId: string;
  mode: AcceptanceMode;
  /** Per-line pharmacist decisions, aligned by index with order.items. */
  decisions?: AcceptanceLineDecision[];
  /** Snapshot of the lines the pharmacist saw; acceptance validates it. */
  expectedItems?: ExpectedOrderLine[];
  /** Pharmacy repricing: (medId, unit, quotedUnitPrice) -> unit price. */
  priceForLine: (medId: string, unit: string, quotedUnitPrice: number) => number;
  /** Encodes the patient-facing chat reply (identity in tests). */
  encodeChat?: (plainText: string) => string;
  chatTtlMs: number;
  now: number;
}): OrderAcceptancePlan {
  const { order, privateData, publicPharmacy, expectedPharmacyId, mode, now } = args;
  if (!order) {
    throw new OrderAcceptanceError('order-not-found', 'الطلب ده مش موجود في السحابة، حدّث الصفحة وجرب تاني.');
  }
  const pharmacyId = String(order.pharmacyId || '');
  if (!pharmacyId) {
    throw new OrderAcceptanceError('order-no-pharmacy', 'الطلب ده مش مربوط بصيدلية، ما ينفعش يتقبل من هنا.');
  }
  if (expectedPharmacyId && expectedPharmacyId !== pharmacyId) {
    throw new OrderAcceptanceError('other-pharmacy', 'الطلب ده بتاع صيدلية تانية، ما تقدرش تقبله.');
  }

  const status = String(order.status || 'pending');
  if (ACCEPTED_STATUSES.includes(status)) {
    // Duplicate prevention: a second tap / second device / transaction
    // retry after commit must not deduct again or rewrite the order.
    return {
      noop: true,
      remoteStatus: status,
      orderPatch: {},
      chatMessage: null,
      chatExpiresAt: null,
      inventoryEntries: {},
      stockLedger: null,
      lostDemandEntries: [],
      message: 'الطلب ده اتقبل قبل كده، ومفيش خصم تاني حصل.',
    };
  }
  if (!['pending', 'seen'].includes(status)) {
    throw new OrderAcceptanceError('invalid-transition', `ما ينفعش تقبل طلب حالته «${status}».`);
  }

  const items: AnyDoc[] = Array.isArray(order.items) ? order.items : [];
  if (!items.length) {
    throw new OrderAcceptanceError('empty-order', 'الطلب ده مفيهوش أصناف، ما ينفعش يتقبل.');
  }

  // Validate the original quantities: the cloud order must still be the
  // order the pharmacist reviewed. If a line's medicine, unit or quantity
  // changed underneath them, stop instead of deducting something else.
  if (args.expectedItems) {
    const expected = args.expectedItems;
    const changed =
      expected.length !== items.length ||
      items.some((it, idx) => {
        const e = expected[idx];
        return (
          !e ||
          String(it?.medId || '') !== String(e.medId || '') ||
          String(it?.unit || 'box') !== String(e.unit || 'box') ||
          Number(it?.qty) !== Number(e.qty)
        );
      });
    if (changed) {
      throw new OrderAcceptanceError(
        'order-changed',
        'الطلب اتغير من ساعة ما فتحته (أصناف أو كميات مختلفة)، فما اتقبلش ومفيش حاجة اتخصمت. حدّث الصفحة وراجع الطلب من جديد.',
      );
    }
  }
  if (args.decisions && args.decisions.length !== items.length) {
    throw new OrderAcceptanceError('order-changed', 'قرارات الأصناف مش مطابقة لعدد بنود الطلب، حدّث الصفحة وراجع الطلب من جديد.');
  }

  // Apply the pharmacist's per-line decisions (full mode forces available,
  // exactly as before) and validate every original line.
  const decidedItems = items.map((it, idx) => {
    const medId = String(it?.medId || '').trim();
    const medName = String(it?.medName || medId || 'دواء');
    const qty = Number(it?.qty);
    const unit = String(it?.unit || 'box');
    if (!medId || !['box', 'strip', 'tablet'].includes(unit) || !Number.isFinite(qty) || qty <= 0) {
      throw new OrderAcceptanceError(
        'invalid-line',
        `بند الطلب «${medName}» بياناته مش سليمة (الكمية أو الوحدة أو كود الدواء)، راجع الطلب قبل القبول.`,
      );
    }
    const decision = args.decisions?.[idx];
    const availability: AcceptanceAvailability =
      mode === 'full'
        ? 'available'
        : decision && ['available', 'unavailable', 'alternative'].includes(decision.availability)
          ? decision.availability
          : ['available', 'unavailable', 'alternative'].includes(String(it?.availability))
            ? (String(it.availability) as AcceptanceAvailability)
            : 'available';
    if (decision?.medId && String(decision.medId) !== medId) {
      throw new OrderAcceptanceError('order-changed', 'قرارات الأصناف مش مطابقة لبنود الطلب، حدّث الصفحة وراجع الطلب من جديد.');
    }
    const next: AnyDoc = { ...it, medId, qty, unit, availability, deducted: false };
    delete next.alternative;
    if (availability === 'alternative') {
      const alternativeMedId = String(decision?.alternativeMedId || decision?.alternative?.medId || '').trim();
      const snap = decision?.alternative;
      if (!alternativeMedId || alternativeMedId === medId || !snap || String(snap.medId) !== alternativeMedId
          || !String(snap.name || '').trim() || !(Number(snap.unitPrice) >= 0)
          || !String(snap.ingredient || '').trim() || !String(snap.form || '').trim()
          || !String(snap.route || '').trim() || !String(snap.strength || '').trim()) {
        throw new OrderAcceptanceError(
          'alternative-med-id-required',
          'البديل لازم يختار من الموسوعة، الاسم الحر لوحده ما ينفعش. اختار البديل من البحث الأول.',
        );
      }
      next.alternative = {
        medId: alternativeMedId,
        name: String(snap.name).trim(),
        unitPrice: round2(Number(snap.unitPrice)),
        qty, unit, deducted: false,
        ingredient: String(snap.ingredient), form: String(snap.form),
        route: String(snap.route), strength: String(snap.strength),
      };
      next.alternativeName = next.alternative.name;
    } else {
      delete next.alternativeName;
    }
    return next;
  });

  // The pharmacy's own prices win: what the patient submitted is only a quote.
  const pricedItems: AnyDoc[] = decidedItems.map((it) => {
    const quoted = Number(it.unitPrice) || 50;
    const nextPrice = Number(args.priceForLine(it.medId, it.unit, quoted));
    return {
      ...it,
      unitPrice: Number.isFinite(nextPrice) && nextPrice > 0 ? nextPrice : Number(it.unitPrice) || 0,
    };
  });

  const unavailableItems = pricedItems.filter((it) => it.availability === 'unavailable');
  const altItems = pricedItems.filter((it) => it.availability === 'alternative');
  // Only available lines deduct now; alternatives wait for approval.
  const chargeableItems = pricedItems.filter((it) => it.availability === 'available');
  const isPartial = mode === 'partial' && (unavailableItems.length > 0 || altItems.length > 0);

  // Money: mirrors summarizeOrderLines in dawayaCommerceStore (kept local so
  // this planner stays import-free and unit-testable). Unavailable lines
  // are dropped; alternatives ride at the alternative's price in the
  // provisional total and are charged only after customer approval.
  let gross = 0;
  let availableCharge = 0;
  let alternativeCharge = 0;
  for (const it of pricedItems) {
    const lineTotal = Number(it.unitPrice || 0) * Number(it.qty || 0);
    gross += lineTotal;
    if (it.availability === 'available') availableCharge += lineTotal;
    else if (it.availability === 'alternative')
      alternativeCharge += Number(it.alternative?.unitPrice || 0) * Number(it.alternative?.qty || it.qty || 0);
  }
  const chargeable = availableCharge + alternativeCharge;
  const summary = {
    gross: round2(gross),
    chargeable: round2(chargeable),
    deduction: round2(gross - chargeable),
  };
  // Orders created before the price breakdown existed keep the old cash behaviour.
  const hasPriceShape =
    typeof order.subtotal === 'number' && typeof order.discount === 'number' && typeof order.deliveryFee === 'number';
  const pricedSubtotal = summary.chargeable;
  const pricedDiscount = hasPriceShape ? Math.min(Math.max(0, Number(order.discount) || 0), pricedSubtotal) : 0;
  const pricedDeliveryFee = hasPriceShape ? Math.max(0, Number(order.deliveryFee) || 0) : 0;
  const pricedTotal = Math.max(0, round2(pricedSubtotal - pricedDiscount + pricedDeliveryFee));
  const recalculatedCash = hasPriceShape
    ? pricedTotal
    : isPartial
      ? Math.max(0, summary.chargeable)
      : order.collectedCash;

  // Inventory: aggregate duplicate medicine lines (any mix of units) so the
  // stock check sees the full demand, not line-by-line leftovers.
  const inventories: AnyDoc = (privateData && privateData.inventories) || {};
  // Per-medicine merge (Phase 3.4): public doc is canonical, the private
  // conversion mirror fills medicines the public map does not carry. The
  // old whole-map public||private fallback dropped private-only rules.
  const unitRules: AnyDoc = resolveUnitRules(
    publicPharmacy && publicPharmacy.unitRules,
    privateData && privateData.unitRules,
  );
  const hasInventory = Object.keys(inventories).length > 0;
  const alreadyDeducted = order.deducted === true;

  const inventoryEntries: Record<string, Record<string, unknown>> = {};
  let stockLedger: Array<Record<string, unknown>> | null = null;
  let deductedNow = false;
  let deductionSkipped: string | null = null;

  if (alreadyDeducted) {
    // Stock was already taken for this order (e.g. accepted from the
    // pharmacy app): accepting here must not deduct a second time.
    deductionSkipped = 'already-deducted';
  } else if (!chargeableItems.length) {
    deductionSkipped = 'no-available-lines';
  } else if (!hasInventory) {
    deductionSkipped = 'no-inventory';
  } else {
    const byMed = new Map<string, { medName: string; neededTabs: number; parts: string[] }>();
    for (const it of chargeableItems) {
      const { totalTabs, tabsPerStrip } = totalTabsPerBox(unitRules, it.medId);
      const tabs = it.unit === 'box' ? it.qty * totalTabs : it.unit === 'strip' ? it.qty * tabsPerStrip : it.qty;
      const found = byMed.get(it.medId);
      const part = `${it.qty} ${UNIT_LABEL[it.unit]}`;
      if (found) {
        found.neededTabs += tabs;
        found.parts.push(part);
      } else {
        byMed.set(it.medId, { medName: String(it.medName || it.medId), neededTabs: tabs, parts: [part] });
      }
    }

    const ledgerEntries: Array<Record<string, unknown>> = [];
    for (const [medId, line] of byMed) {
      const requestedLabel = line.parts.join(' + ');
      const existing: AnyDoc | undefined = inventories[medId];
      const { totalTabs } = totalTabsPerBox(unitRules, medId);
      if (!existing) {
        throw new OrderAcceptanceError(
          'insufficient-stock',
          `المخزون مش كافي: «${line.medName}» مش موجود في جرد صيدليتك أصلًا، والمطلوب ${requestedLabel}. ما اتقبلش الطلب ومفيش حاجة اتخصمت. علّم الصنف غير متوفر أو حدّث الجرد.`,
        );
      }
      if (isAppManagedEntry(existing)) {
        const boxes = Number(existing.warehouseBoxes ?? existing.qty ?? 0);
        if (!Number.isFinite(boxes) || boxes * totalTabs < line.neededTabs) {
          throw new OrderAcceptanceError(
            'insufficient-stock',
            `المخزون مش كافي: «${line.medName}» المتاح ${round3(Math.max(0, boxes || 0))} علبة والمطلوب ${requestedLabel}. ما اتقبلش الطلب ومفيش حاجة اتخصمت.`,
          );
        }
        const nextBoxes = round3(boxes - line.neededTabs / totalTabs);
        inventoryEntries[medId] = {
          ...stripCostKeys(existing),
          warehouseBoxes: nextBoxes,
          shelfUnits: nextBoxes,
          outOfStock: nextBoxes <= 0,
          lastSoldAt: now,
        };
      } else {
        const shelfUnits = Number(existing.shelfUnits || 0);
        const warehouseBoxes = Number(existing.warehouseBoxes || 0);
        if (!Number.isFinite(shelfUnits) || shelfUnits < line.neededTabs) {
          throw new OrderAcceptanceError(
            'insufficient-stock',
            `المخزون مش كافي: «${line.medName}» المتاح على الرف ${round3(Math.max(0, shelfUnits || 0) / totalTabs)} علبة والمطلوب ${requestedLabel}. ما اتقبلش الطلب ومفيش حاجة اتخصمت. علّم الصنف غير متوفر أو حدّث الجرد.`,
          );
        }
        const nextShelf = shelfUnits - line.neededTabs;
        inventoryEntries[medId] = {
          ...stripCostKeys(existing),
          shelfUnits: nextShelf,
          outOfStock: nextShelf <= 0 && warehouseBoxes <= 0,
          lastSoldAt: now,
        };
      }
      ledgerEntries.push({
        id: `mv-on-${now}-${String(order.id || '')}-${medId}`,
        type: 'online',
        medName: line.medName,
        delta: `-${requestedLabel}`,
        note: `خصم تلقائي — تجهيز طلب ${String(order.id || '')}`,
        time: 'الآن',
      });
    }
    deductedNow = true;
    const cloudLedger = Array.isArray(privateData?.stockLedger) ? privateData.stockLedger : [];
    stockLedger = [...ledgerEntries, ...cloudLedger].slice(0, 60);
  }

  const parts: string[] = [];
  if (isPartial) {
    parts.push('تم تجهيز الأصناف المتوفرة من طلبك.');
    if (unavailableItems.length > 0) {
      parts.push(`غير متوفر حالياً: ${unavailableItems.map((i) => i.medName).join('، ')}.`);
      parts.push(`تم خصم ${summary.deduction} ج.م من الإجمالي، والمطلوب من المندوب ${recalculatedCash} ج.م.`);
    }
    parts.push('الطلب محتاج موافقتك من شاشة طلباتك: وافق عليه أو ارفضه ونرجّع المخزون.');
    if (altItems.length > 0) {
      parts.push(
        `بدائل مقترحة: ${altItems
          .map((i) => (i.alternativeName ? `${i.medName} ← ${i.alternativeName}` : i.medName))
          .join('، ')}.`,
      );
    }
  } else {
    parts.push('تم تأكيد وتجهيز الطلب بالكامل وإظهار العنوان للمندوب.');
  }
  const plainReply = parts.join(' ');
  const encodedReply = args.encodeChat ? args.encodeChat(plainReply) : plainReply;

  for (const it of pricedItems)
    it.deducted = it.availability === 'available' && (alreadyDeducted || deductedNow);
  const remoteStatus = isPartial ? 'awaiting_customer' : 'ready';
  const orderPatch: Record<string, unknown> = {
    items: pricedItems,
    totalsProvisional: isPartial,
    provisionalTotal: isPartial ? pricedTotal : null,
    availableSubtotal: round2(availableCharge),
    alternativeSubtotal: round2(alternativeCharge),
    ...(hasPriceShape
      ? { subtotal: pricedSubtotal, discount: pricedDiscount, deliveryFee: pricedDeliveryFee, total: pricedTotal }
      : {}),
    collectedCash: recalculatedCash,
    status: remoteStatus,
    // null (not undefined) so a Firestore transaction update can write it;
    // readers only ever compare against 'pending'/'approved'/'declined'.
    customerApproval: isPartial ? 'pending' : null,
    customerDecidedAt: null,
    deducted: alreadyDeducted || deductedNow,
    ...(deductedNow ? { stockDeductedAt: now, stockRestoreAppliedAt: null } : {}),
    ...(deductionSkipped && deductionSkipped !== 'already-deducted'
      ? { stockDeductionSkipped: deductionSkipped }
      : {}),
    locationRevealed: true,
    updatedAt: now,
  };
  // The acceptance message appends to commerceOrderChats/{id}, never to
  // the order document the assigned courier reads whole.
  const chatMessage = {
    id: `m-${now}`,
    sender: 'pharmacist',
    text: encodedReply,
    encrypted: true,
    sentAt: now,
    time: 'الآن',
  };

  const lostDemandEntries = unavailableItems.map((u, idx) => ({
    id: `ld-${now}-${idx}-${u.medId}`,
    pharmacyId,
    medId: u.medId,
    medName: u.medName,
    qty: u.qty || 1,
    timestamp: now,
  }));

  const message =
    deductionSkipped === 'no-inventory'
      ? 'اتقبل الطلب. لسه ما رفعتش جرد، فمفيش خصم مخزون حصل — أكّد التوفر بنفسك.'
      : deductionSkipped === 'already-deducted'
        ? 'اتقبل الطلب، والمخزون كان مخصوم قبل كده فمفيش خصم تاني.'
        : isPartial
          ? 'تم تجهيز الأصناف المتوفرة وخصمها من المخزون، والطلب مستني موافقة العميل.'
          : 'تمت الموافقة على الطلب وخصم المخزون وإظهار العنوان والرقم تلقائيًا.';

  return {
    noop: false,
    remoteStatus,
    orderPatch,
    chatMessage,
    chatExpiresAt: now + args.chatTtlMs,
    inventoryEntries,
    stockLedger,
    lostDemandEntries,
    message,
  };
}
