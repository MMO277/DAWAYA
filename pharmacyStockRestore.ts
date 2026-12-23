/*
 * Phase 3.4 — Pure stock-restoration planner (customer decline, pharmacy
 * cancel after deduction, courier return).
 *
 * One planner is the only client-side writer logic for putting deducted
 * units back: usePharmacyStockCatchUp executes it inside updateState,
 * revalidating against the *previous* state in the updater, so an order
 * already stamped by the server endpoint (or another render) is never
 * restored twice. The trusted order-flow endpoints mirror these semantics
 * server-side with updateTime preconditions; the legacy
 * /api/stock-return endpoint is retired (410).
 *
 * Semantics mirror planPharmacyOrderAcceptance, because restoration must
 * invert exactly what acceptance deducted:
 *  - main-managed entry { shelfUnits (base tablets), warehouseBoxes }:
 *    shelfUnits += tabs.
 *  - app-managed sheet entry { medName/boxPrice/barcode/rxOnly,
 *    warehouseBoxes, shelfUnits (= boxes) }: warehouseBoxes += tabs /
 *    tabsPerBox and shelfUnits stays equal to it. (The old catch-up added
 *    base tablets to shelfUnits of app entries, inventing phantom boxes
 *    while warehouseBoxes stayed deducted.)
 *  - unavailable lines were never deducted, so they are never restored.
 *  - duplicate medicine lines aggregate into one entry/ledger row.
 *  - a courier return is clamped to the ordered quantity per line, so a
 *    corrupt/legacy returnedQty can never restore more than was sold.
 *  - an order explicitly not deducted (no-inventory acceptance) restores
 *    nothing; it is stamped so it is not retried forever. Legacy orders
 *    with no `deducted` field keep the old return behaviour.
 *  - cancelled orders are restored here only when the cancel handler
 *    stamped stockRestoreFailedAt (server endpoint could not run);
 *    otherwise the server owns the restore and this planner must not race it.
 */

export interface StockRestorePlan {
  /** medId -> complete replacement entry (existing fields preserved). */
  inventoryEntries: Record<string, Record<string, unknown>>;
  /** Full replacement stockLedger, or null when nothing was restored. */
  stockLedger: Array<Record<string, unknown>> | null;
  /** orderId -> stamp field to set to `now`. */
  stamps: Record<string, 'stockRestoreAppliedAt' | 'stockReturnAppliedAt'>;
  /** Orders seen but deliberately not restored (invalid lines etc.). */
  skippedOrderIds: string[];
}

type AnyDoc = Record<string, any>;

const UNIT_LABEL: Record<string, string> = { box: 'علبة', strip: 'شريط', tablet: 'حباية' };
const round3 = (n: number) => Math.round(n * 1000) / 1000;

function tabsPerBox(unitRules: AnyDoc, medId: string): { totalTabs: number; tabsPerStrip: number } {
  const rule = (unitRules && unitRules[medId]) || {};
  const strips = Math.max(1, Number(rule.stripsPerBox) || 2);
  const tabsPerStrip = Math.max(1, Number(rule.tabsPerStrip) || 10);
  return { totalTabs: strips * tabsPerStrip, tabsPerStrip };
}

function isAppManagedEntry(entry: AnyDoc): boolean {
  return 'boxPrice' in entry || 'medName' in entry || 'barcode' in entry || 'rxOnly' in entry;
}

type RestoreKind = 'restore' | 'return';

function kindFor(order: AnyDoc): RestoreKind | null {
  if (
    (order.deducted === true || order.deducted === false) &&
    !order.stockRestoreAppliedAt &&
    (order.status === 'customer_declined' ||
      (order.status === 'cancelled' && Boolean(order.stockRestoreFailedAt)))
  ) {
    return 'restore';
  }
  if (
    !order.stockReturnAppliedAt &&
    Array.isArray(order.items) &&
    order.items.some((it: AnyDoc) => Number(it?.returnedQty) > 0)
  ) {
    return 'return';
  }
  return null;
}

export function planStockRestorations(args: {
  orders: AnyDoc[];
  pharmacyId: string;
  inventories: AnyDoc | null | undefined;
  unitRules: AnyDoc | null | undefined;
  stockLedger: Array<Record<string, unknown>> | null | undefined;
  now: number;
}): StockRestorePlan {
  const { pharmacyId, now } = args;
  const inventories: AnyDoc = args.inventories || {};
  const unitRules: AnyDoc = args.unitRules || {};
  const inventoryEntries: Record<string, Record<string, unknown>> = {};
  const stamps: StockRestorePlan['stamps'] = {};
  const skippedOrderIds: string[] = [];
  const ledgerEntries: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  let seq = 0;

  for (const order of args.orders || []) {
    if (!order || String(order.pharmacyId || '') !== pharmacyId) continue;
    const orderId = String(order.id || '');
    if (!orderId || seen.has(orderId)) continue;
    const kind = kindFor(order);
    if (!kind) continue;
    seen.add(orderId);
    const stampField = kind === 'return' ? 'stockReturnAppliedAt' : 'stockRestoreAppliedAt';

    // Explicitly never deducted (e.g. accepted with no inventory uploaded):
    // nothing to put back. Stamp so the order is not reconsidered forever.
    if (order.deducted === false) {
      stamps[orderId] = stampField;
      continue;
    }

    const items: AnyDoc[] = Array.isArray(order.items) ? order.items : [];
    const byMed = new Map<string, { medName: string; tabs: number; parts: string[] }>();
    let invalid = false;
    for (const it of items) {
      if (String(it?.availability || '') === 'unavailable') continue;
      const medId = String(it?.medId || '').trim();
      const unit = String(it?.unit || 'box');
      const orderedQty = Number(it?.qty);
      const qty =
        kind === 'return'
          ? Math.min(Number(it?.returnedQty) || 0, Number.isFinite(orderedQty) ? orderedQty : 0)
          : orderedQty;
      if (kind === 'return' && !(Number(it?.returnedQty) > 0)) continue;
      if (!medId || !['box', 'strip', 'tablet'].includes(unit) || !Number.isFinite(qty) || qty <= 0) {
        invalid = true;
        continue;
      }
      const { totalTabs, tabsPerStrip } = tabsPerBox(unitRules, medId);
      const tabs = unit === 'box' ? qty * totalTabs : unit === 'strip' ? qty * tabsPerStrip : qty;
      const found = byMed.get(medId);
      const part = `${qty} ${UNIT_LABEL[unit]}`;
      if (found) {
        found.tabs += tabs;
        found.parts.push(part);
      } else {
        byMed.set(medId, { medName: String(it.medName || medId), tabs, parts: [part] });
      }
    }

    if (!byMed.size) {
      // Nothing restorable (all unavailable / zero return): stamp a clean
      // no-op, but leave genuinely invalid orders unstamped and reported.
      if (invalid) skippedOrderIds.push(orderId);
      else stamps[orderId] = stampField;
      continue;
    }
    if (invalid) {
      // Never partially restore and leave the order unstamped: the retry
      // would add the valid lines again. Skip the whole order, visibly.
      skippedOrderIds.push(orderId);
      continue;
    }

    const label = kind === 'return' ? 'مرتجع' : order.status === 'cancelled' ? 'إلغاء' : 'رفض عميل';
    const note =
      kind === 'return'
        ? `مرتجع طلب ${orderId}: ${String(order.returnNote || 'تسليم بمرتجع')}`
        : order.status === 'cancelled'
          ? `الطلب ${orderId} اتلغى — رجع للمخزون`
          : `العميل رفض الطلب ${orderId} — رجع للمخزون`;

    for (const [medId, line] of byMed) {
      const existing: AnyDoc =
        inventoryEntries[medId] || inventories[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
      const { totalTabs } = tabsPerBox(unitRules, medId);
      if (isAppManagedEntry(existing)) {
        const boxes = Number(existing.warehouseBoxes ?? existing.qty ?? 0) || 0;
        const nextBoxes = round3(boxes + line.tabs / totalTabs);
        inventoryEntries[medId] = {
          ...existing,
          warehouseBoxes: nextBoxes,
          shelfUnits: nextBoxes,
          outOfStock: nextBoxes <= 0,
        };
      } else {
        const shelf = Number(existing.shelfUnits) || 0;
        const warehouseBoxes = Number(existing.warehouseBoxes) || 0;
        const nextShelf = shelf + line.tabs;
        inventoryEntries[medId] = {
          ...existing,
          shelfUnits: nextShelf,
          warehouseBoxes,
          outOfStock: nextShelf <= 0 && warehouseBoxes <= 0,
        };
      }
      seq += 1;
      ledgerEntries.push({
        id: `mv-auto-${now}-${seq}-${medId}`,
        type: 'return',
        medName: line.medName,
        delta: `+${line.parts.join(' + ')} (${label})`,
        note,
        time: 'الآن',
      });
    }
    stamps[orderId] = stampField;
  }

  const cloudLedger = Array.isArray(args.stockLedger) ? args.stockLedger : [];
  return {
    inventoryEntries,
    stockLedger: ledgerEntries.length ? [...ledgerEntries, ...cloudLedger].slice(0, 60) : null,
    stamps,
    skippedOrderIds,
  };
}

/** Boxes currently held, in whichever stock model the entry uses. */
export function stockEntryBoxes(entry: AnyDoc | null | undefined, tabsPerBoxCount: number): number {
  if (!entry) return 0;
  if (isAppManagedEntry(entry)) return Number(entry.warehouseBoxes ?? entry.qty ?? entry.shelfUnits ?? 0) || 0;
  return (Number(entry.shelfUnits) || 0) / Math.max(1, tabsPerBoxCount);
}

/**
 * Manual delta (barcode sell/receive, offline sale, warehouse receipt) in
 * base tablets, applied in the entry's own stock model. Returns null when
 * a sale exceeds what is actually there — callers must surface that, never
 * clamp to zero and write a ledger row claiming a full sale happened.
 */
export function applyManualStockDeltaTabs(
  entry: AnyDoc | null | undefined,
  deltaTabs: number,
  tabsPerBoxCount: number,
  now?: number
): Record<string, unknown> | null {
  const cur: AnyDoc = entry || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
  const tabsPerBoxSafe = Math.max(1, tabsPerBoxCount);
  if (!Number.isFinite(deltaTabs) || deltaTabs === 0) return null;
  if (isAppManagedEntry(cur)) {
    const boxes = Number(cur.warehouseBoxes ?? cur.qty ?? 0) || 0;
    if (deltaTabs < 0 && boxes * tabsPerBoxSafe < -deltaTabs - 0.001) return null;
    const nextBoxes = round3(boxes + deltaTabs / tabsPerBoxSafe);
    return {
      ...cur,
      warehouseBoxes: nextBoxes,
      shelfUnits: nextBoxes,
      outOfStock: nextBoxes <= 0,
      ...(deltaTabs < 0 && now ? { lastSoldAt: now } : {}),
    };
  }
  const shelf = Number(cur.shelfUnits) || 0;
  const warehouseBoxes = Number(cur.warehouseBoxes) || 0;
  if (deltaTabs < 0 && shelf < -deltaTabs - 0.001) return null;
  const nextShelf = shelf + deltaTabs;
  return {
    ...cur,
    shelfUnits: nextShelf,
    warehouseBoxes,
    outOfStock: nextShelf <= 0 && warehouseBoxes <= 0,
    ...(deltaTabs < 0 && now ? { lastSoldAt: now } : {}),
  };
}

/** Absolute shelf truth from a sheet import, in the entry's own model. */
export function setStockEntryBoxes(
  entry: AnyDoc | null | undefined,
  boxes: number,
  tabsPerBoxCount: number
): Record<string, unknown> {
  const cur: AnyDoc = entry || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
  const nextBoxes = Math.max(0, Number(boxes) || 0);
  if (isAppManagedEntry(cur)) {
    return { ...cur, warehouseBoxes: round3(nextBoxes), shelfUnits: round3(nextBoxes), outOfStock: nextBoxes <= 0 };
  }
  return {
    ...cur,
    shelfUnits: nextBoxes * Math.max(1, tabsPerBoxCount),
    outOfStock: nextBoxes <= 0 && (Number(cur.warehouseBoxes) || 0) <= 0,
  };
}
