// Dawaya accounting/inventory core (staging feature, pure logic).
// No I/O: endpoints supply Firestore reads/writes; this module only
// validates and plans, so every rule is unit-testable and identical
// in the main app and the pharmacy app.
//
// Data model (all per-pharmacy, server-written only):
//   commercePharmacyPrivate/{pharmacyId}            (existing doc)
//     inventories[medId]: { warehouseBoxes, shelfUnits, boxPrice,
//       costPrice, batchNo, expiryDate, reorderPoint, reorderQty,
//       supplier, batches: [{batchNo, expiryDate, qtyBoxes,
//       costPrice, receivedAt}] , ... }
//   commerceStockMovements/{pharmacyId}/entries/{movementId}
//     permanent append-only ledger, one doc per movement, never
//     capped, never client-writable. Deterministic id = idempotency.
//   commerceStockCounts/{pharmacyId}/sessions/{sessionId}
//     stock-count session with counted lines, variance and the
//     approved adjustment (server applies it exactly once).
//   commerceSalesDaily/{pharmacyId}/days/{yyyy-mm-dd}
//     server-aggregated daily sales/returns/profit buckets so
//     reports never scan years of orders client-side.

export const MOVEMENT_TYPES = new Set([
  'sale', 'return', 'cancel_restore', 'supply', 'stock_count_adjust',
  'damage', 'expiry_writeoff', 'manual_adjust', 'transfer_in', 'transfer_out',
]);

const round3 = (n) => Math.round(Number(n) * 1000) / 1000;
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const cleanStr = (v, max) => String(v ?? '').trim().slice(0, max);

export class AccountingError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}
const err = (code, status, message) => new AccountingError(code, status, message);

/** Deterministic movement id: retrying the same operation is a no-op. */
export function movementId({ pharmacyId, source, sourceId, medId }) {
  const part = (v) => cleanStr(v, 80).replace(/[^A-Za-z0-9_-]/g, '_');
  return [part(pharmacyId), part(source), part(sourceId), part(medId)].join('__');
}

/**
 * Build one permanent ledger entry. before/after are in boxes
 * (the app-managed unit); deltaBoxes is signed. Actor + reason are
 * mandatory for human-initiated movements.
 */
export function buildMovement({
  pharmacyId, medId, medName, type, deltaBoxes, beforeBoxes,
  actorUid, actorRole, reason, source, sourceId, batchNo, expiryDate,
  costPrice, unitPrice, at,
}) {
  if (!MOVEMENT_TYPES.has(type)) throw err('BAD_MOVEMENT_TYPE', 400, 'نوع حركة مخزون غير معروف.');
  const delta = round3(deltaBoxes);
  const before = round3(beforeBoxes);
  if (!Number.isFinite(delta) || delta === 0) throw err('BAD_DELTA', 400, 'كمية الحركة لازم تكون غير صفر.');
  if (!Number.isFinite(before) || before < 0) throw err('BAD_BEFORE', 400, 'رصيد قبل الحركة غير صالح.');
  const after = round3(before + delta);
  if (after < 0) throw err('NEGATIVE_STOCK', 409, 'الحركة دي هتخلي المخزون بالسالب، فاترفضت.');
  const human = !['sale', 'return', 'cancel_restore'].includes(type);
  if (human && cleanStr(reason, 300).length < 3)
    throw err('REASON_REQUIRED', 400, 'اكتب سبب الحركة الأول.');
  if (!cleanStr(actorUid, 128)) throw err('ACTOR_REQUIRED', 400, 'الحركة لازم تكون منسوبة لشخص.');
  return {
    id: movementId({ pharmacyId, source: source || type, sourceId, medId }),
    pharmacyId: cleanStr(pharmacyId, 128),
    medId: cleanStr(medId, 128),
    medName: cleanStr(medName || medId, 200),
    type,
    deltaBoxes: delta,
    beforeBoxes: before,
    afterBoxes: after,
    actorUid: cleanStr(actorUid, 128),
    actorRole: cleanStr(actorRole || '', 40),
    reason: cleanStr(reason || '', 300),
    source: cleanStr(source || type, 40),
    sourceId: cleanStr(sourceId || '', 128),
    batchNo: cleanStr(batchNo || '', 60) || null,
    expiryDate: validDateOrNull(expiryDate),
    costPrice: finiteOrNull(costPrice),
    unitPrice: finiteOrNull(unitPrice),
    createdAt: Number.isFinite(Number(at)) ? Number(at) : Date.now(),
  };
}

const finiteOrNull = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? round2(v) : null);
export function validDateOrNull(v) {
  const s = cleanStr(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}

/** Validate/normalize the accounting fields of one inventory entry. */
export function normalizeAccountingFields(entry = {}) {
  const e = isMap(entry) ? entry : {};
  const batches = (Array.isArray(e.batches) ? e.batches : [])
    .filter(isMap)
    .slice(0, 50)
    .map((b) => ({
      batchNo: cleanStr(b.batchNo || '', 60),
      expiryDate: validDateOrNull(b.expiryDate),
      qtyBoxes: Math.max(0, round3(b.qtyBoxes) || 0),
      costPrice: finiteOrNull(b.costPrice),
      receivedAt: Number.isFinite(Number(b.receivedAt)) ? Number(b.receivedAt) : null,
    }))
    .filter((b) => b.qtyBoxes > 0 || b.batchNo);
  return {
    costPrice: finiteOrNull(e.costPrice),
    batchNo: cleanStr(e.batchNo || '', 60) || null,
    expiryDate: validDateOrNull(e.expiryDate),
    reorderPoint: Math.max(0, round3(e.reorderPoint) || 0),
    reorderQty: Math.max(0, round3(e.reorderQty) || 0),
    supplier: cleanStr(e.supplier || '', 120) || null,
    batches,
  };
}

/** FEFO: consume earliest-expiry batches first; expired never sold. */
export function allocateBatches(batches, needBoxes, todayIso) {
  const today = validDateOrNull(todayIso) || new Date().toISOString().slice(0, 10);
  const sorted = [...(Array.isArray(batches) ? batches : [])]
    .filter(isMap)
    .sort((a, b) => String(a.expiryDate || '9999').localeCompare(String(b.expiryDate || '9999')));
  let remaining = round3(needBoxes);
  const allocations = [], expired = [], next = [];
  for (const b of sorted) {
    const qty = Math.max(0, round3(b.qtyBoxes) || 0);
    if (b.expiryDate && b.expiryDate < today) { expired.push({ ...b, qtyBoxes: qty }); next.push({ ...b, qtyBoxes: qty }); continue; }
    const take = Math.min(qty, Math.max(0, remaining));
    if (take > 0) { allocations.push({ batchNo: b.batchNo || null, expiryDate: b.expiryDate || null, qtyBoxes: take, costPrice: finiteOrNull(b.costPrice) }); remaining = round3(remaining - take); }
    next.push({ ...b, qtyBoxes: round3(qty - take) });
  }
  return { allocations, expired, batches: next.filter((b) => b.qtyBoxes > 0), shortfall: Math.max(0, remaining) };
}

/** Expiry alerts + reorder suggestions from inventory entries. */
export function inventoryAlerts(inventories, { todayIso, expiryWindowDays = 90 } = {}) {
  const today = validDateOrNull(todayIso) || new Date().toISOString().slice(0, 10);
  const horizon = new Date(`${today}T00:00:00Z`); horizon.setUTCDate(horizon.getUTCDate() + expiryWindowDays);
  const horizonIso = horizon.toISOString().slice(0, 10);
  const expiring = [], expired = [], reorder = [];
  for (const [medId, raw] of Object.entries(isMap(inventories) ? inventories : {})) {
    if (!isMap(raw)) continue;
    const f = normalizeAccountingFields(raw);
    const boxes = Math.max(0, round3(raw.warehouseBoxes ?? raw.qty ?? 0) || 0);
    const lots = f.batches.length ? f.batches : (f.expiryDate ? [{ batchNo: f.batchNo, expiryDate: f.expiryDate, qtyBoxes: boxes }] : []);
    for (const lot of lots) {
      if (!lot.expiryDate || lot.qtyBoxes <= 0) continue;
      const row = { medId, medName: cleanStr(raw.medName || medId, 200), batchNo: lot.batchNo || null, expiryDate: lot.expiryDate, qtyBoxes: lot.qtyBoxes };
      if (lot.expiryDate < today) expired.push(row);
      else if (lot.expiryDate <= horizonIso) expiring.push(row);
    }
    if (f.reorderPoint > 0 && boxes <= f.reorderPoint)
      reorder.push({ medId, medName: cleanStr(raw.medName || medId, 200), boxes, reorderPoint: f.reorderPoint, suggestedQty: f.reorderQty || Math.max(1, round3(f.reorderPoint * 2 - boxes)), supplier: f.supplier });
  }
  const byExpiry = (a, b) => a.expiryDate.localeCompare(b.expiryDate);
  return { expired: expired.sort(byExpiry), expiring: expiring.sort(byExpiry), reorder };
}

/**
 * Stock-count session: counted lines vs system quantities.
 * Returns variance lines; approval is a separate step so the
 * counter never adjusts stock by merely counting.
 */
export function planStockCount({ inventories, counted }) {
  const inv = isMap(inventories) ? inventories : {};
  const lines = [], seen = new Set();
  for (const row of Array.isArray(counted) ? counted : []) {
    if (!isMap(row) || !cleanStr(row.medId, 128)) continue;
    const medId = cleanStr(row.medId, 128);
    if (seen.has(medId)) throw err('DUPLICATE_COUNT_LINE', 400, 'صنف مكرر في الجرد.');
    seen.add(medId);
    const actual = round3(row.actualBoxes);
    if (!Number.isFinite(actual) || actual < 0) throw err('BAD_COUNT', 400, 'كمية جرد غير صالحة.');
    const system = Math.max(0, round3(inv[medId]?.warehouseBoxes ?? inv[medId]?.qty ?? 0) || 0);
    lines.push({
      medId, medName: cleanStr(row.medName || inv[medId]?.medName || medId, 200),
      systemBoxes: system, actualBoxes: actual,
      varianceBoxes: round3(actual - system),
      costPrice: finiteOrNull(inv[medId]?.costPrice),
      varianceValueEgp: finiteOrNull(inv[medId]?.costPrice) === null ? null
        : round2((actual - system) * Number(inv[medId].costPrice)),
    });
  }
  if (!lines.length) throw err('EMPTY_COUNT', 400, 'الجرد فاضي.');
  return {
    lines,
    summary: {
      counted: lines.length,
      matched: lines.filter((l) => l.varianceBoxes === 0).length,
      shortage: lines.filter((l) => l.varianceBoxes < 0).length,
      surplus: lines.filter((l) => l.varianceBoxes > 0).length,
      varianceValueEgp: round2(lines.reduce((s, l) => s + (l.varianceValueEgp || 0), 0)),
    },
  };
}

/**
 * Approved adjustment: only owner/manager may approve, never the
 * same session twice (status gate), each variance becomes one
 * permanent movement. Zero-variance lines produce no movement.
 */
export function planCountApproval({ session, actorUid, actorRole, at }) {
  if (!isMap(session)) throw err('NO_SESSION', 404, 'جلسة الجرد مش موجودة.');
  if (session.status !== 'pending_approval')
    throw err('ALREADY_DECIDED', 409, 'جلسة الجرد دي اتحسمت قبل كده، ومفيش تعديل تاني هيحصل.');
  if (!['pharmacy_owner', 'pharmacy_manager'].includes(actorRole))
    throw err('FORBIDDEN', 403, 'اعتماد فروق الجرد للمالك أو المدير بس.');
  const movements = [], inventoryPatches = {};
  for (const line of session.lines || []) {
    if (!line.varianceBoxes) continue;
    movements.push(buildMovement({
      pharmacyId: session.pharmacyId, medId: line.medId, medName: line.medName,
      type: 'stock_count_adjust', deltaBoxes: line.varianceBoxes,
      beforeBoxes: line.systemBoxes, actorUid, actorRole,
      reason: `اعتماد فروق جرد ${session.id}`,
      source: 'stock_count', sourceId: session.id,
      costPrice: line.costPrice, at,
    }));
    inventoryPatches[line.medId] = { warehouseBoxes: line.actualBoxes, shelfUnits: line.actualBoxes, outOfStock: line.actualBoxes <= 0 };
  }
  return { movements, inventoryPatches, nextStatus: 'approved' };
}

/**
 * Accept gate (staging flag): a pharmacy with no uploaded inventory
 * cannot accept catalogue lines. Returns null when acceptance may
 * proceed, or the blocking error payload. Custom (non-catalogue)
 * lines alone never need inventory.
 */
export function inventoryGate({ inventories, chargeableLines, requireInventory }) {
  if (!requireInventory) return null;
  if (!Array.isArray(chargeableLines) || !chargeableLines.length) return null;
  const has = isMap(inventories) && Object.keys(inventories).length > 0;
  if (has) return null;
  return {
    code: 'NO_INVENTORY_UPLOADED', status: 409,
    message: 'لسه ما رفعتش جرد مخزون، فمش هينفع تقبل طلب من الكتالوج. ارفع الجرد الأول عشان الخصم والتقارير يبقوا صح.',
  };
}

/**
 * Server sales aggregation for one order transition. Counts only
 * delivered/partial money actually kept; returns subtract once via
 * the order's cumulative returnedQty, profit uses the cost snapshot
 * taken at deduction time (never today's cost).
 */
export function salesBucketForOrder(order, { dayIso } = {}) {
  const o = isMap(order) ? order : {};
  const day = validDateOrNull(dayIso) || validDateOrNull(String(o.deliveredAtIso || '').slice(0, 10));
  const kept = ['delivered', 'partial_return', 'partially_returned'].includes(o.status);
  let gross = 0, returns = 0, cost = 0, units = 0;
  for (const it of Array.isArray(o.items) ? o.items : []) {
    if (!isMap(it) || it.availability === 'unavailable') continue;
    const line = it.availability === 'alternative' && isMap(it.alternative) ? it.alternative : it;
    const qty = Math.max(0, Number(line.qty ?? it.qty) || 0);
    const price = Math.max(0, Number(line.unitPrice ?? it.unitPrice) || 0);
    const returned = Math.min(qty, Math.max(0, Number(it.returnedQty) || 0));
    if (kept) { gross += qty * price; returns += returned * price; units += qty - returned; }
    const costSnap = finiteOrNull(line.costPriceSnapshot ?? it.costPriceSnapshot);
    if (kept && costSnap !== null) cost += (qty - returned) * costSnap;
  }
  for (const it of Array.isArray(o.customItems) ? o.customItems : []) {
    if (!isMap(it) || it.availability !== 'available') continue;
    const qty = Math.max(0, Number(it.qty) || 0);
    const price = Math.max(0, Number(it.unitPrice) || 0);
    if (kept) { gross += qty * price; units += qty; }
  }
  const deliveryFee = kept ? Math.max(0, Number(o.deliveryFee) || 0) : 0;
  const discount = kept ? Math.min(gross, Math.max(0, Number(o.discount) || 0)) : 0;
  const net = round2(gross - returns - discount + deliveryFee);
  return {
    day, orders: kept ? 1 : 0, units: round3(units),
    grossEgp: round2(gross), returnsEgp: round2(returns),
    discountEgp: round2(discount), deliveryFeeEgp: round2(deliveryFee),
    netEgp: net, costEgp: round2(cost),
    profitEgp: round2(net - deliveryFee - cost),
    costKnown: cost > 0,
  };
}

export function mergeSalesBuckets(buckets) {
  const out = { orders: 0, units: 0, grossEgp: 0, returnsEgp: 0, discountEgp: 0, deliveryFeeEgp: 0, netEgp: 0, costEgp: 0, profitEgp: 0, days: 0 };
  for (const b of Array.isArray(buckets) ? buckets : []) {
    if (!isMap(b)) continue;
    out.days += 1;
    for (const k of Object.keys(out)) if (k !== 'days') out[k] = round2(out[k] + (Number(b[k]) || 0));
  }
  out.units = round3(out.units);
  out.costKnown = (Array.isArray(buckets) ? buckets : []).some((b) => isMap(b) && b.costKnown === true);
  return out;
}

/** CSV export (Excel-safe UTF-8 BOM added by caller). */
export function movementsToCsv(movements) {
  const head = ['date', 'medId', 'medName', 'type', 'deltaBoxes', 'beforeBoxes', 'afterBoxes', 'actorRole', 'reason', 'source', 'sourceId', 'batchNo', 'expiryDate', 'costPrice', 'unitPrice'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = (Array.isArray(movements) ? movements : []).map((m) => [
    new Date(Number(m.createdAt) || 0).toISOString(), m.medId, m.medName, m.type,
    m.deltaBoxes, m.beforeBoxes, m.afterBoxes, m.actorRole, m.reason,
    m.source, m.sourceId, m.batchNo, m.expiryDate, m.costPrice, m.unitPrice,
  ].map(esc).join(','));
  return [head.join(','), ...rows].join('\n');
}

const SALES_KEYS = ['orders', 'units', 'grossEgp', 'returnsEgp', 'discountEgp',
  'deliveryFeeEgp', 'netEgp', 'costEgp', 'profitEgp'];
/**
 * Delta between the bucket contribution previously applied for one
 * order and its current contribution. Applying deltas (never the
 * whole bucket twice) is what makes delivered -> partial return ->
 * full return adjust the daily bucket exactly once per transition.
 */
export function salesBucketDelta(next, previous) {
  const out = {};
  for (const k of SALES_KEYS)
    out[k] = round2((Number(next?.[k]) || 0) - (Number(previous?.[k]) || 0));
  out.units = round3((Number(next?.units) || 0) - (Number(previous?.units) || 0));
  return out;
}
export function applySalesDelta(dayDoc, delta, { pharmacyId, day, at } = {}) {
  const base = isMap(dayDoc) ? dayDoc : {};
  const out = { pharmacyId: cleanStr(pharmacyId || base.pharmacyId || '', 128),
    day: validDateOrNull(day) || base.day || null, updatedAt: Number(at) || Date.now() };
  for (const k of SALES_KEYS) out[k] = round2((Number(base[k]) || 0) + (Number(delta?.[k]) || 0));
  out.units = round3((Number(base.units) || 0) + (Number(delta?.units) || 0));
  out.costKnown = base.costKnown === true || (Number(out.costEgp) || 0) > 0;
  return out;
}
export const salesDeltaIsZero = (delta) =>
  SALES_KEYS.every((k) => Math.abs(Number(delta?.[k]) || 0) < 0.0005);

/** Africa/Cairo calendar day (yyyy-mm-dd) for sales buckets. */
export function cairoDayIso(atMs) {
  const ms = Number(atMs) || Date.now();
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(ms));
  } catch { return new Date(ms).toISOString().slice(0, 10); }
}

/**
 * Cost snapshots live ONLY in the server-only commerceOrderAccounting
 * doc (never on the order, which the patient reads). Lines are keyed
 * by order item index; re-applying the same index is a no-op merge.
 */
export function mergeAccountingLines(existing, fresh) {
  const byIndex = new Map();
  for (const l of Array.isArray(existing) ? existing : [])
    if (isMap(l) && Number.isInteger(l.index)) byIndex.set(l.index, l);
  for (const l of Array.isArray(fresh) ? fresh : [])
    if (isMap(l) && Number.isInteger(l.index) && !byIndex.has(l.index)) byIndex.set(l.index, l);
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

/**
 * Sales-bucket update for one order transition. `accounting` is the
 * server-only doc ({lines, salesApplied:{day,bucket}}); returns null
 * when nothing was ever applied and nothing applies now, else the
 * day, the delta to add to commerceSalesDaily, and the new
 * salesApplied stamp to persist in the same atomic commit.
 */
export function planSalesBucketUpdate({ order, accounting, now }) {
  const lines = Array.isArray(accounting?.lines) ? accounting.lines : [];
  const costByIndex = new Map(lines.map((l) => [l.index, l.costPriceSnapshot]));
  const synthetic = {
    ...order,
    items: (Array.isArray(order?.items) ? order.items : []).map((it, index) => {
      const snap = costByIndex.get(index);
      if (snap === undefined || snap === null) return it;
      const alt = isMap(it?.alternative) ? it.alternative : null;
      return alt && it.availability === 'alternative'
        ? { ...it, alternative: { ...alt, costPriceSnapshot: snap } }
        : { ...it, costPriceSnapshot: snap };
    }),
  };
  const previous = isMap(accounting?.salesApplied) ? accounting.salesApplied : null;
  const day = previous?.day || cairoDayIso(now);
  const bucket = salesBucketForOrder(synthetic, { dayIso: day });
  const delta = salesBucketDelta(bucket, previous?.bucket || null);
  if (!previous && salesDeltaIsZero(delta)) return null;
  return { day, bucket, delta, salesApplied: { day, bucket, updatedAt: Number(now) || Date.now() } };
}

/** Firestore REST write for one permanent movement (create-only). */
export function movementWrite(movement, projectId, encodeFields) {
  return {
    update: {
      name: `projects/${projectId}/databases/(default)/documents/commerceStockMovements/${encodeURIComponent(movement.pharmacyId)}/entries/${encodeURIComponent(movement.id)}`,
      fields: encodeFields(movement),
    },
    currentDocument: { exists: false },
  };
}
