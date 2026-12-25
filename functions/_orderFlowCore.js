/**
 * Trusted order-flow endpoints (Cloudflare Pages Functions, shared core).
 *
 *   POST /api/orders/:orderId/customer-decision   { decision: 'approve'|'decline' }
 *   POST /api/orders/:orderId/not-received        { reason }
 *   POST /api/pharmacy/orders/:orderId/return     { reason }
 *   POST /api/pharmacy/orders/:orderId/cancel     { reason }
 *   POST /api/orders/:orderId/payment-instructions {} (patient; identifier reveal)
 *   POST /api/orders/:orderId/payment-sent         { reference? } (patient)
 *   POST /api/orders/:orderId/payment-confirm      {} (assigned pharmacy/courier)
 *
 * Same trust model as the trusted accept endpoint: fail-closed env
 * allow-list (FIREBASE_PROJECT_ID must be a known Dawaya project AND match
 * the service account), caller identity from their own Firebase ID token,
 * authorization from Firestore data read with the service account, and
 * NOTHING about money/quantities/stock is ever taken from the request
 * body — bodies carry only a decision or a reason, unknown fields are
 * rejected. Owner/admin alone can do none of these: customer actions need
 * the order's own patient, pharmacy actions need an authorized member of
 * the order's assigned pharmacy.
 *
 * Stock moves exactly once: order patch + pharmacy private doc commit in
 * one Firestore REST :commit with updateTime preconditions (bounded
 * replan on conflict), deterministic ledger ids per order+medicine+kind,
 * and stamp fields (stockRestoreAppliedAt / stockReturnAppliedAt) guard
 * every restore. Duplicate calls are already-no-ops, never double moves.
 *
 * Alternative lines (snapshot written by the accept endpoint) are NOT
 * deducted or charged at accept time; approving deducts them here,
 * declining/cancelling restores only the available lines that were.
 */
export const ALLOWED_PROJECTS = new Set(['dawaya-staging-962ea', 'dawaya-343f8']);
const ALLOWED_ORIGINS = new Set([
  'https://dawaya.online', 'https://www.dawaya.online', 'https://dawaya.pages.dev',
  'https://dawaya-pharmacy.pages.dev', 'https://localhost', 'capacitor://localhost',
]);
const LOCAL_DEV_ORIGINS = new Set(['http://localhost', 'http://localhost:5173']);
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
// Batch D permission matrix (mirror of Dawaya Pharmacies
// src/permissions.ts): decide = owner/manager/pharmacist; payment
// receipt confirmation = owner/manager; Rx verification =
// owner/pharmacist (manager has no verifyRx). Employee is
// view/progress only and reaches none of these endpoints. A
// roles/{uid} document with active === false is revocation and
// blocks every path below, ownerUid fallback included.
const DECIDE_ROLES = new Set(['pharmacy_owner', 'pharmacy_manager', 'pharmacist']);
const PAYMENT_CONFIRM_ROLES = new Set(['pharmacy_owner', 'pharmacy_manager']);
const RX_VERIFY_ROLES = new Set(['pharmacy_owner', 'pharmacist']);
const MAX_BODY = 4096, LEDGER_CAP = 60;
/* Capacity caches (isolate-local, all bounded): JWKS + imported CryptoKey
 * per kid, Google access token per service account, and the public
 * pharmacy doc (unitRules only — never authorization data: roles, owner
 * and staff bindings are always read fresh, and the private inventory
 * doc is always read fresh under its updateTime precondition). Loads
 * are single-flight: concurrent identical loads share one promise. */
let jwksCache = { at: 0, keys: null };
let jwksInFlight = null;
const cryptoKeyCache = new Map(); // kid -> { n, e, promise }
const tokenCache = new Map(); // `${project}:${email}` -> { token, expiresAt }
const tokenInFlight = new Map();
const pharmacyCache = new Map(); // `${project}:${pharmacyId}` -> { at, doc }
const pharmacyInFlight = new Map();
const PHARMACY_CACHE_TTL_MS = 30000;
const rateBuckets = new Map();
export function resetCapacityCachesForTests() {
  jwksCache = { at: 0, keys: null }; jwksInFlight = null;
  cryptoKeyCache.clear(); tokenCache.clear(); tokenInFlight.clear();
  pharmacyCache.clear(); pharmacyInFlight.clear();
}

export class OrderFlowError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}
const err = (code, status, msg) => new OrderFlowError(code, status, msg);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;
const UNIT_LABEL = { box: 'علبة', strip: 'شريط', tablet: 'حباية' };

export function isAllowedOrigin(origin, env = {}) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (LOCAL_DEV_ORIGINS.has(origin))
    return env.ACCEPT_ALLOW_LOCALHOST_ORIGINS === 'true'
      || String(env.FIREBASE_PROJECT_ID || '').trim() === 'dawaya-staging-962ea';
  return false;
}

/* ---------- ingredient comparison (shared with the accept endpoint) ---------- */
/** Normalized ingredient set: "Paracetamol + Caffeine" -> "caffeine+paracetamol". */
export function normalizeIngredient(raw) {
  const parts = String(raw || '').toLowerCase()
    .split('+').map((p) => p.replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  return [...new Set(parts)].sort().join('+');
}
/** True/false when both sides are known; null when either is unknown. */
export function ingredientsMatch(a, b) {
  const na = normalizeIngredient(a), nb = normalizeIngredient(b);
  if (!na || !nb) return null;
  return na === nb;
}

const normalizeCatalogueField = (v) => String(v || '').trim().toLowerCase().replace(/[\s_-]+/g, '_');
const MASS_TO_MG = { mcg: 0.001, ug: 0.001, mg: 1, g: 1000, gm: 1000, kg: 1000000 };
const VOLUME_TO_ML = { ml: 1, l: 1000, litre: 1000, liter: 1000 };
/**
 * Canonical strength/concentration for alternative comparison.
 * "1 g" == "1000mg", "250mg/5ml" == "50 mg/ml", Arabic units fold to
 * Latin. Anything unparseable is returned as a normalized literal, so
 * two different pack descriptions never silently compare equal, and an
 * empty strength stays empty (unknown => alternative rejected).
 */
export function normalizeStrength(raw) {
  let s = String(raw || '').trim().toLowerCase()
    .replace(/مكجم|ميكروجرام/g, 'mcg').replace(/مجم|ملليجرام|ملجم/g, 'mg')
    .replace(/جرام|جم/g, 'g').replace(/ملليلتر|مللي|مل/g, 'ml')
    .replace(/لتر/g, 'l').replace(/٪/g, '%')
    .replace(/,/g, '.').replace(/\s+/g, '');
  if (!s) return '';
  const amount = (value, unit) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    if (unit in MASS_TO_MG) return { kind: 'mass', value: n * MASS_TO_MG[unit] };
    if (unit in VOLUME_TO_ML) return { kind: 'volume', value: n * VOLUME_TO_ML[unit] };
    if (unit === '%') return { kind: 'percent', value: n };
    if (unit === 'iu' || unit === 'unit' || unit === 'units') return { kind: 'iu', value: n };
    return null;
  };
  const ratio = s.match(/^(\d+(?:\.\d+)?)(mcg|ug|mg|g|gm|kg|ml|l|%|iu)\/(\d+(?:\.\d+)?)?(mcg|ug|mg|g|gm|kg|ml|l|%)?$/);
  if (ratio) {
    const top = amount(ratio[1], ratio[2]);
    const bottom = amount(ratio[3] || '1', ratio[4] || (top?.kind === 'mass' ? 'ml' : ''));
    if (top && bottom && bottom.value > 0)
      return `${top.kind}/${bottom.kind}:${Math.round((top.value / bottom.value) * 1e6) / 1e6}`;
  }
  const parts = s.split('+').map((part) => {
    const m = part.match(/^(\d+(?:\.\d+)?)(mcg|ug|mg|g|gm|kg|ml|l|%|iu)$/);
    if (!m) return part;
    const a = amount(m[1], m[2]);
    return a ? `${a.kind}:${Math.round(a.value * 1e6) / 1e6}` : part;
  });
  return parts.sort().join('+');
}
/**
 * An alternative is interchangeable only when ingredient, dosage form,
 * route AND strength/concentration are all known and equal. Unknown
 * data on either side is a mismatch (fail closed): a pharmacist may
 * mark the line unavailable instead of guessing equivalence.
 */
export function alternativeMatch(original, alternative) {
  const checks = {
    ingredient: ingredientsMatch(original?.ingredient, alternative?.ingredient) === true,
    form: Boolean(normalizeCatalogueField(original?.form))
      && normalizeCatalogueField(original?.form) === normalizeCatalogueField(alternative?.form),
    route: Boolean(normalizeCatalogueField(original?.route))
      && normalizeCatalogueField(original?.route) === normalizeCatalogueField(alternative?.route),
    strength: Boolean(normalizeStrength(original?.strength))
      && normalizeStrength(original?.strength) === normalizeStrength(alternative?.strength),
  };
  return { ok: Object.values(checks).every(Boolean), checks };
}

/* ---------- Firestore REST value codec ---------- */
export function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue === true;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return null;
}
export function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}
export function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  const fields = {};
  for (const [k, val] of Object.entries(v)) if (val !== undefined) fields[k] = encodeValue(val);
  return { mapValue: { fields } };
}
export const encodeFields = (obj) => {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) fields[k] = encodeValue(v);
  return fields;
};

/* ---------- request validation: decision/reason only ---------- */
function strictBody(body, allowedKeys) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  for (const k of Object.keys(body))
    if (!allowedKeys.includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
  return body;
}
export function validateCustomerDecisionBody(body) {
  strictBody(body, ['decision']);
  if (!['approve', 'decline'].includes(body.decision)) throw err('INVALID_INPUT', 400, 'قرار غير صالح.');
  return { decision: body.decision };
}
export function validateEmptyBody(body) {
  strictBody(body, []);
  return {};
}
export function validatePaymentSentBody(body) {
  strictBody(body, ['reference']);
  const reference = String(body.reference ?? '').replace(/[^A-Za-z0-9]/g, '').slice(-6);
  return { reference };
}
export function validateReasonBody(body) {
  strictBody(body, ['reason']);
  const reason = String(body.reason ?? '').trim().slice(0, 300);
  if (!reason) throw err('REASON_REQUIRED', 400, 'لازم تكتب السبب الأول.');
  return { reason };
}
/** Courier return: cumulative returnedQty per line index, nothing else. */
export function validateCourierReturnBody(body) {
  strictBody(body, ['reason', 'lines']);
  const reason = String(body.reason ?? '').trim().slice(0, 300);
  if (!reason) throw err('REASON_REQUIRED', 400, 'لازم تكتب سبب المرتجع الأول.');
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 60)
    throw err('INVALID_INPUT', 400, 'بنود المرتجع مش سليمة.');
  const seen = new Set();
  const lines = body.lines.map((line) => {
    if (!isMap(line)) throw err('INVALID_INPUT', 400, 'بند مرتجع مش سليم.');
    for (const k of Object.keys(line))
      if (!['index', 'returnedQty'].includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
    const index = Number(line.index);
    const returnedQty = Number(line.returnedQty);
    if (!Number.isInteger(index) || index < 0 || index > 59 || seen.has(index)
        || !Number.isFinite(returnedQty) || returnedQty < 0 || returnedQty > 100000)
      throw err('INVALID_INPUT', 400, 'بند مرتجع مش سليم.');
    seen.add(index);
    return { index, returnedQty };
  });
  if (!lines.some((l) => l.returnedQty > 0))
    throw err('INVALID_INPUT', 400, 'اكتب كمية مرتجع أكبر من صفر الأول.');
  return { reason, lines };
}

/* ---------- stock helpers (mirror the accept endpoint's two models) ---------- */
export function resolveRules(publicRules, privateRules) {
  const pub = isMap(publicRules) ? publicRules : {};
  const priv = isMap(privateRules) ? privateRules : {};
  const out = {};
  for (const medId of new Set([...Object.keys(priv), ...Object.keys(pub)])) {
    const merged = { ...(isMap(priv[medId]) ? priv[medId] : {}), ...(isMap(pub[medId]) ? pub[medId] : {}) };
    for (const f of ['stripsPerBox', 'tabsPerStrip'])
      if (!(Number(merged[f]) >= 1) && Number(priv[medId]?.[f]) >= 1) merged[f] = priv[medId][f];
    out[medId] = merged;
  }
  return out;
}
function conversion(rule) {
  const strips = Math.max(1, Number(rule?.stripsPerBox) || 2);
  const tabsPerStrip = Math.max(1, Number(rule?.tabsPerStrip) || 10);
  return { strips, tabsPerStrip, totalTabs: strips * tabsPerStrip };
}
const tabsFor = (rule, unit, qty) => {
  const { totalTabs, tabsPerStrip } = conversion(rule);
  return unit === 'box' ? qty * totalTabs : unit === 'strip' ? qty * tabsPerStrip : qty;
};
const isAppManaged = (e) => isMap(e) && ('boxPrice' in e || 'medName' in e || 'barcode' in e || 'rxOnly' in e);

/**
 * What was actually deducted for one line, as stock entries. New orders
 * carry per-line flags (available deducted at accept, alternative only
 * after customer approval); legacy orders fall back to order.deducted
 * with alternatives deducted as the original medicine, as they were.
 */
export function deductedEntriesForLine(line, order) {
  if (!isMap(line) || line.availability === 'unavailable') return [];
  const qty = Number(line.qty), unit = String(line.unit || 'box');
  if (!Number.isFinite(qty) || qty <= 0 || !['box', 'strip', 'tablet'].includes(unit)) return [];
  const alt = isMap(line.alternative) && String(line.alternative.medId || '') ? line.alternative : null;
  if (line.availability === 'alternative' && alt) {
    if (alt.deducted !== true) return [];
    const aQty = Number(alt.qty ?? qty), aUnit = String(alt.unit || unit);
    if (!Number.isFinite(aQty) || aQty <= 0 || !['box', 'strip', 'tablet'].includes(aUnit)) return [];
    return [{ medId: String(alt.medId), medName: String(alt.name || alt.medId), unit: aUnit, qty: aQty }];
  }
  const deducted = line.deducted === true || (line.deducted === undefined && order?.deducted === true);
  if (!deducted || !String(line.medId || '')) return [];
  return [{ medId: String(line.medId), medName: String(line.medName || line.medId), unit, qty }];
}

function aggregate(entries, unitRules) {
  const byMed = new Map();
  for (const e of entries) {
    const found = byMed.get(e.medId) || { medName: e.medName, tabs: 0, parts: [] };
    found.tabs += tabsFor(unitRules[e.medId], e.unit, e.qty);
    found.parts.push(`${e.qty} ${UNIT_LABEL[e.unit]}`);
    byMed.set(e.medId, found);
  }
  return byMed;
}
function ledgerFor(order, byMed, kind, sign, note) {
  return [...byMed.entries()].map(([medId, line]) => ({
    id: `mv-srv-${kind}-${String(order.id || '')}-${medId}`,
    type: kind === 'return' ? 'return' : 'online',
    medName: line.medName,
    delta: `${sign}${line.parts.join(' + ')}`,
    note, time: 'الآن',
  }));
}
function mergeLedger(privateData, fresh) {
  const cloud = Array.isArray(privateData?.stockLedger) ? privateData.stockLedger : [];
  const ids = new Set(fresh.map((e) => e.id));
  return [...fresh, ...cloud.filter((e) => !ids.has(e?.id))].slice(0, LEDGER_CAP);
}

/** Deduct entries or throw INSUFFICIENT_STOCK (never clamp). */
function planDeduction({ order, privateData, unitRules, entries, now, kind, note }) {
  const inventories = isMap(privateData?.inventories) ? privateData.inventories : {};
  if (!entries.length) return { inventoryEntries: {}, stockLedger: null, deductedNow: false, skipped: null };
  if (!Object.keys(inventories).length)
    return { inventoryEntries: {}, stockLedger: null, deductedNow: false, skipped: 'no-inventory' };
  const byMed = aggregate(entries, unitRules);
  const inventoryEntries = {};
  for (const [medId, line] of byMed) {
    const existing = inventories[medId];
    const { totalTabs } = conversion(unitRules[medId]);
    const label = line.parts.join(' + ');
    if (!isMap(existing))
      throw err('INSUFFICIENT_STOCK', 409, `المخزون مش كافي: «${line.medName}» مش موجود في جرد الصيدلية، والمطلوب ${label}. مفيش حاجة اتغيرت.`);
    if (isAppManaged(existing)) {
      const boxes = Number(existing.warehouseBoxes ?? existing.qty ?? 0);
      if (!Number.isFinite(boxes) || boxes * totalTabs < line.tabs)
        throw err('INSUFFICIENT_STOCK', 409, `المخزون مش كافي: «${line.medName}» المتاح ${round3(Math.max(0, boxes || 0))} علبة والمطلوب ${label}. مفيش حاجة اتغيرت.`);
      const nextBoxes = round3(boxes - line.tabs / totalTabs);
      inventoryEntries[medId] = { ...existing, warehouseBoxes: nextBoxes, shelfUnits: nextBoxes, outOfStock: nextBoxes <= 0, lastSoldAt: now };
    } else {
      const shelf = Number(existing.shelfUnits || 0);
      if (!Number.isFinite(shelf) || shelf < line.tabs)
        throw err('INSUFFICIENT_STOCK', 409, `المخزون مش كافي: «${line.medName}» المتاح على الرف ${round3(Math.max(0, shelf || 0) / totalTabs)} علبة والمطلوب ${label}. مفيش حاجة اتغيرت.`);
      const nextShelf = shelf - line.tabs;
      inventoryEntries[medId] = { ...existing, shelfUnits: nextShelf, outOfStock: nextShelf <= 0 && Number(existing.warehouseBoxes || 0) <= 0, lastSoldAt: now };
    }
  }
  return {
    inventoryEntries, deductedNow: true, skipped: null,
    stockLedger: mergeLedger(privateData, ledgerFor(order, byMed, kind, '-', note)),
  };
}

/** Restore entries back to the shelf (creates the entry if it vanished). */
function planRestore({ order, privateData, unitRules, entries, now, kind, note }) {
  if (!entries.length) return { inventoryEntries: {}, stockLedger: null, restored: false };
  const inventories = isMap(privateData?.inventories) ? privateData.inventories : {};
  const byMed = aggregate(entries, unitRules);
  const inventoryEntries = {};
  for (const [medId, line] of byMed) {
    const existing = isMap(inventories[medId]) ? inventories[medId] : null;
    const { totalTabs } = conversion(unitRules[medId]);
    if (existing && isAppManaged(existing)) {
      const boxes = Number(existing.warehouseBoxes ?? existing.qty ?? 0) || 0;
      const nextBoxes = round3(boxes + line.tabs / totalTabs);
      inventoryEntries[medId] = { ...existing, warehouseBoxes: nextBoxes, shelfUnits: nextBoxes, outOfStock: nextBoxes <= 0 };
    } else {
      const shelf = Number(existing?.shelfUnits || 0) || 0;
      const nextShelf = shelf + line.tabs;
      inventoryEntries[medId] = {
        ...(existing || { warehouseBoxes: 0 }),
        shelfUnits: nextShelf,
        outOfStock: nextShelf <= 0 && Number(existing?.warehouseBoxes || 0) <= 0,
      };
    }
  }
  return {
    inventoryEntries, restored: true,
    stockLedger: mergeLedger(privateData, ledgerFor(order, byMed, kind, '+', note)),
  };
}

const orderItems = (order) => (Array.isArray(order?.items) ? order.items : []);
/** Priced custom (non-catalogue) lines the pharmacy made available. */
const orderCustomItems = (order) => (Array.isArray(order?.customItems) ? order.customItems : []);
function customChargeOf(order) {
  let charge = 0, hasUnavailable = false;
  for (const line of orderCustomItems(order)) {
    if (line?.availability === 'unavailable') { hasUnavailable = true; continue; }
    if (line?.availability !== 'available') continue;
    const price = Number(line.unitPrice), qty = Number(line.qty);
    if (!Number.isFinite(price) || price <= 0 || !Number.isInteger(qty) || qty < 1)
      throw err('INVALID_LINE', 422, `سعر البند الخاص «${String(line?.name || '')}» مش سليم، فالموافقة ما اتسجلتش.`);
    charge += price * qty;
  }
  return { charge: round2(charge), hasUnavailable };
}
function moneyShape(order) {
  const has = ['subtotal', 'discount', 'deliveryFee'].every((f) => typeof order[f] === 'number');
  return { has, discount: has ? Math.max(0, order.discount || 0) : 0, deliveryFee: has ? Math.max(0, order.deliveryFee || 0) : 0 };
}
function finalTotals(order, subtotal) {
  const { has, discount, deliveryFee } = moneyShape(order);
  const sub = round2(subtotal);
  const disc = Math.min(discount, sub);
  const total = Math.max(0, round2(sub - disc + deliveryFee));
  return has ? { subtotal: sub, discount: disc, deliveryFee, total, collectedCash: total }
    : { collectedCash: total };
}
const zeroTotals = (order) => ({
  ...(moneyShape(order).has ? { subtotal: 0, discount: 0, deliveryFee: 0, total: 0 } : {}),
  collectedCash: 0, totalsProvisional: false,
  provisionalTotal: typeof order.total === 'number' ? order.total : (order.collectedCash ?? null),
});
const noopPlan = (order, message) => ({
  noop: true, already: true, remoteStatus: String(order.status || ''),
  orderPatch: {}, inventoryEntries: {}, stockLedger: null, message,
});

/* ---------- planners ---------- */
export function planCustomerDecision({ order, privateData, publicPharmacy, decision, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const items = orderItems(order);

  if (status !== 'awaiting_customer' || order.customerApproval !== 'pending') {
    if (decision === 'approve' && order.customerApproval === 'approved')
      return noopPlan(order, 'وافقت على الطلب ده قبل كده، ومفيش خصم تاني حصل.');
    if (decision === 'decline' && order.customerApproval === 'declined' && status === 'customer_declined') {
      // Legacy decline written directly by an old client may never have
      // restored the shelf; do that restore once, here, under the stamp.
      if (!order.stockRestoreAppliedAt) {
        const entries = items.flatMap((it) => deductedEntriesForLine(it, order));
        if (entries.length) {
          const r = planRestore({ order, privateData, unitRules, entries, now, kind: 'decline', note: `العميل رفض الطلب ${order.id} — رجع للمخزون` });
          return { noop: false, already: true, remoteStatus: status, inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
            orderPatch: { stockRestoreAppliedAt: now, updatedAt: now }, message: 'الطلب كان مرفوض قبل كده، والمخزون رجع للرف دلوقتي مرة واحدة بس.' };
        }
      }
      return noopPlan(order, 'رفضت الطلب ده قبل كده، والمخزون رجع للصيدلية ومفيش رجوع تاني.');
    }
    if (order.customerApproval === 'approved' || order.customerApproval === 'declined')
      throw err('ALREADY_DECIDED', 409, 'قرارك على الطلب ده اتسجل قبل كده وما ينفعش يتغير من هنا.');
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تاخد قرار على طلب حالته «${status}».`);
  }

  if (decision === 'decline') {
    const entries = items.flatMap((it) => deductedEntriesForLine(it, order));
    const r = order.stockRestoreAppliedAt
      ? { inventoryEntries: {}, stockLedger: null }
      : planRestore({ order, privateData, unitRules, entries, now, kind: 'decline', note: `العميل رفض الطلب ${order.id} — رجع للمخزون` });
    return {
      noop: false, remoteStatus: 'customer_declined',
      inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
      orderPatch: {
        status: 'customer_declined', customerApproval: 'declined', customerDecidedAt: now,
        stockRestoreAppliedAt: order.stockRestoreAppliedAt || now,
        archivedAt: now, updatedAt: now, ...zeroTotals(order),
      },
      message: 'تم رفض الطلب، والمخزون اللي اتجهز رجع للصيدلية.',
    };
  }

  // Approve: deduct the alternative lines now, exactly once. Priced
  // custom lines join the final total here — this approval is the
  // patient's consent to the pharmacy's custom prices; they never
  // deduct catalogue stock.
  const altEntries = [];
  const custom = customChargeOf(order);
  let subtotal = custom.charge, hasUnavailable = custom.hasUnavailable;
  const nextItems = items.map((it) => {
    if (it.availability === 'unavailable') { hasUnavailable = true; return it; }
    const qty = Number(it.qty) || 0;
    const alt = isMap(it.alternative) && String(it.alternative.medId || '') ? it.alternative : null;
    if (it.availability === 'alternative' && alt) {
      const altPrice = Number(alt.unitPrice);
      if (!Number.isFinite(altPrice) || altPrice < 0)
        throw err('INVALID_LINE', 422, `سعر البديل المقترح لـ«${String(it.medName || it.medId)}» مش سليم، فالموافقة ما اتسجلتش.`);
      subtotal += altPrice * (Number(alt.qty) || qty);
      if (alt.deducted !== true)
        altEntries.push({ medId: String(alt.medId), medName: String(alt.name || alt.medId), unit: String(alt.unit || it.unit || 'box'), qty: Number(alt.qty) || qty });
      return it;
    }
    subtotal += (Number(it.unitPrice) || 0) * qty;
    return it;
  });
  const d = planDeduction({ order, privateData, unitRules, entries: altEntries, now, kind: 'alt-approve', note: `خصم بديل بعد موافقة العميل — طلب ${order.id}` });
  const itemsPatch = d.skipped === 'no-inventory' ? nextItems : nextItems.map((it) => {
    const alt = isMap(it.alternative) && String(it.alternative.medId || '') ? it.alternative : null;
    return it.availability === 'alternative' && alt && alt.deducted !== true
      ? { ...it, alternative: { ...alt, deducted: true } } : it;
  });
  const remoteStatus = hasUnavailable ? 'partial_ready' : 'ready';
  return {
    noop: false, remoteStatus,
    inventoryEntries: d.inventoryEntries, stockLedger: d.stockLedger,
    orderPatch: {
      items: itemsPatch, status: remoteStatus,
      customerApproval: 'approved', customerDecidedAt: now, updatedAt: now,
      totalsProvisional: false,
      ...(orderCustomItems(order).length ? { customSubtotal: custom.charge } : {}),
      deducted: order.deducted === true || d.deductedNow,
      ...(d.deductedNow ? { stockDeductedAt: now } : {}),
      ...(d.skipped ? { stockDeductionSkipped: d.skipped } : {}),
      ...finalTotals(order, subtotal),
    },
    message: orderCustomItems(order).length
      ? 'وافقت على الإجمالي النهائي شامل البنود الخاصة، وتم تجهيز الطلب.'
      : d.skipped === 'no-inventory'
      ? 'وافقت على الطلب. الصيدلية لسه ما رفعتش جرد، فمفيش خصم مخزون حصل.'
      : 'وافقت على الطلب، وتم خصم البدائل من مخزون الصيدلية وتجهيز الطلب.',
  };
}

export function planNotReceived({ order, reason, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  if (isMap(order.returnRequest) && order.returnRequest.state === 'pending'
      && ['ready', 'partial_ready', 'picked_up', 'delivered'].includes(status))
    return noopPlan(order, 'بلاغ «لم يصلني الطلب» متسجل قبل كده والصيدلية بتراجعه.');
  if (!['ready', 'partial_ready', 'picked_up', 'delivered'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تبلّغ إن الطلب ما وصلكش وحالته «${status}».`);
  return {
    noop: false, remoteStatus: status, inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      returnRequest: { by: 'customer', reason, at: now, state: 'pending' },
      updatedAt: now,
    },
    message: 'اتسجل بلاغك إن الطلب ما وصلكش، والصيدلية هتراجعه وتأكد المرتجع.',
  };
}

export function planPharmacyReturn({ order, privateData, publicPharmacy, reason, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  if (status === 'returned' && (order.returnRestockedAt || order.stockReturnAppliedAt))
    return noopPlan(order, 'الطلب ده مرتجع قبل كده والمخزون رجع للرف، ومفيش رجوع تاني.');
  if (!['ready', 'partial_ready', 'picked_up', 'delivered', 'partial_return', 'returned'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تسجل مرتجع لطلب حالته «${status}».`);
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const items = orderItems(order);
  // Cumulative delta: restock only what was deducted and not yet restocked.
  // From partial_return the customer kept the rest: the target is the
  // recorded returnedQty, never the full line. From every other status
  // this is a not-received/full return: the whole fulfilled line comes back.
  const partial = status === 'partial_return';
  const entries = [];
  let anyDeducted = false;
  const nextItems = items.map((it) => {
    const deducted = deductedEntriesForLine(it, order);
    if (!deducted.length) return it;
    anyDeducted = true;
    const qty = Number(it.qty) || 0;
    const target = partial ? Math.min(Number(it.returnedQty) || 0, qty) : qty;
    const alreadyRestocked = Number.isFinite(Number(it.restockedQty))
      ? Math.min(Number(it.restockedQty), qty)
      : order.stockReturnAppliedAt ? Math.min(Number(it.returnedQty) || 0, qty) : 0;
    const deltaQty = round3(target - alreadyRestocked);
    if (deltaQty > 0)
      for (const e of deducted) entries.push({ ...e, qty: round3(e.qty * (deltaQty / qty)) });
    return { ...it, returnedQty: target, restockedQty: Math.max(alreadyRestocked, target) };
  });
  const hasPricedCustom = orderCustomItems(order).some((l) => l?.availability === 'available');
  if (!anyDeducted && !hasPricedCustom)
    throw err('NOT_DEDUCTED', 409, 'الطلب ده ما اتخصمش من المخزون أصلًا، فمفيش مرتجع يرجع للرف وما اتغيرتش حالته.');
  if (partial && !entries.length && order.stockReturnAppliedAt)
    return noopPlan(order, 'المرتجع الجزئي ده متسجل والمخزون رجع للرف قبل كده، ومفيش رجوع تاني.');
  const r = planRestore({ order, privateData, unitRules, entries, now, kind: 'return', note: `مرتجع طلب ${order.id}: ${reason}` });
  return {
    noop: false, remoteStatus: partial ? 'partial_return' : 'returned',
    inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
    orderPatch: {
      items: nextItems, status: partial ? 'partial_return' : 'returned',
      returnNote: reason, returnReason: reason, returnedAt: now,
      returnRestockedAt: now, stockReturnAppliedAt: order.stockReturnAppliedAt || now,
      ...(isMap(order.returnRequest)
        ? { returnRequest: { ...order.returnRequest, state: 'confirmed', confirmedAt: now } } : {}),
      ...(partial ? {} : { collectedCash: 0 }),
      archivedAt: now, updatedAt: now,
    },
    message: entries.length
      ? 'تم تسجيل المرتجع ورجع المخزون للرف مرة واحدة.'
      : 'تم تسجيل المرتجع — المخزون كان رجع للرف قبل كده فمفيش رجوع تاني.',
  };
}

export function planPharmacyCancel({ order, privateData, publicPharmacy, reason, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  if (status === 'cancelled') {
    if (!order.stockRestoreAppliedAt) {
      const entries = orderItems(order).flatMap((it) => deductedEntriesForLine(it, order));
      if (entries.length) {
        const r = planRestore({ order, privateData, unitRules, entries, now, kind: 'cancel', note: `الطلب ${order.id} اتلغى — رجع للمخزون` });
        return { noop: false, already: true, remoteStatus: status, inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
          orderPatch: { stockRestoreAppliedAt: now, updatedAt: now }, message: 'الطلب كان ملغي قبل كده، والمخزون رجع للرف دلوقتي مرة واحدة بس.' };
      }
    }
    return noopPlan(order, 'الطلب ده ملغي قبل كده والمخزون رجع للرف، ومفيش رجوع تاني.');
  }
  if (status !== 'awaiting_customer')
    throw err('INVALID_TRANSITION', 409, status === 'pending' || status === 'seen'
      ? 'الطلب لسه ما اتقبلش — استخدم الاعتذار/الرفض بسبب بدل الإلغاء.'
      : `ما ينفعش تلغي من هنا طلب حالته «${status}» — لو العميل ما استلمش استخدم تسجيل المرتجع.`);
  const entries = orderItems(order).flatMap((it) => deductedEntriesForLine(it, order));
  const r = order.stockRestoreAppliedAt
    ? { inventoryEntries: {}, stockLedger: null }
    : planRestore({ order, privateData, unitRules, entries, now, kind: 'cancel', note: `الطلب ${order.id} اتلغى — رجع للمخزون` });
  return {
    noop: false, remoteStatus: 'cancelled',
    inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
    orderPatch: {
      status: 'cancelled', rejectionReason: reason, cancelReason: reason,
      cancelledAt: now, cancelledBy: 'pharmacy',
      customerApproval: null, customerDecidedAt: null,
      stockRestoreAppliedAt: order.stockRestoreAppliedAt || now,
      archivedAt: now, updatedAt: now, ...zeroTotals(order),
    },
    message: 'تم إلغاء الطلب قبل رد العميل، والمخزون اللي اتجهز رجع للرف والسبب ظهر للعميل.',
  };
}


/**
 * Courier-recorded return at the door (partial or full). The courier
 * sends only cumulative returned quantities per line index; identity,
 * prices and stock come from the order snapshot, so an alternative
 * line restocks and refunds the ALTERNATIVE medicine that was actually
 * dispensed, never the original. Restock is the cumulative delta over
 * what was already restocked, in the same atomic commit as the status,
 * so a duplicate tap is a no-op and a second partial return can only
 * add the newly returned units.
 */
export function planCourierReturn({ order, privateData, publicPharmacy, reason, lines, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  if (!['picked_up', 'partial_return', 'returned'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش المندوب يسجل مرتجع لطلب حالته «${status}».`);
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const items = orderItems(order);
  if (!items.length) throw err('EMPTY_ORDER', 422, 'الطلب ده مفيهوش أصناف كتالوج ترجع من المندوب — مرتجع البنود الخاصة بيتم من الصيدلية.');
  const targetByIndex = new Map((lines || []).map((l) => [l.index, l.returnedQty]));
  for (const index of targetByIndex.keys())
    if (index >= items.length) throw err('INVALID_LINE', 422, 'بند المرتجع مش موجود في الطلب.');
  const entries = [];
  let returnedValue = 0;
  let fulfilledQty = 0;
  let returnedQtyTotal = 0;
  let changed = false;
  const nextItems = items.map((it, idx) => {
    const qty = Number(it.qty) || 0;
    const fulfilled = it.availability !== 'unavailable' && qty > 0;
    const previous = Math.min(Math.max(0, Number(it.returnedQty) || 0), qty);
    const target = targetByIndex.has(idx) ? Number(targetByIndex.get(idx)) : previous;
    if (!fulfilled) {
      if (target > 0) throw err('INVALID_LINE', 422, `الصنف «${String(it.medName || it.medId || '')}» ما اتسلمش أصلًا، فما ينفعش يرجع.`);
      return it;
    }
    if (!Number.isFinite(target) || target < previous || target > qty)
      throw err('INVALID_LINE', 422, `كمية مرتجع «${String(it.medName || it.medId || '')}» لازم تكون بين اللي رجع قبل كده والكمية المسلمة.`);
    fulfilledQty += qty;
    returnedQtyTotal += target;
    if (target !== previous) changed = true;
    const alt = isMap(it.alternative) && String(it.alternative.medId || '') ? it.alternative : null;
    const actualPrice = it.availability === 'alternative' && alt
      ? Number(alt.unitPrice) || 0 : Number(it.unitPrice) || 0;
    returnedValue += actualPrice * target;
    const alreadyRestocked = Number.isFinite(Number(it.restockedQty))
      ? Math.min(Math.max(0, Number(it.restockedQty)), qty)
      : order.stockReturnAppliedAt ? previous : 0;
    const deltaQty = round3(target - alreadyRestocked);
    if (deltaQty > 0)
      for (const e of deductedEntriesForLine(it, order))
        entries.push({ ...e, qty: round3(e.qty * (deltaQty / qty)) });
    return { ...it, returnedQty: target, restockedQty: Math.max(alreadyRestocked, target) };
  });
  if (!changed) {
    if (status === 'returned' || status === 'partial_return')
      return noopPlan(order, 'المرتجع ده متسجل قبل كده بنفس الكميات، ومفيش رجوع تاني للمخزون.');
    throw err('INVALID_LINE', 422, 'اكتب كمية مرتجع أكبر من صفر الأول.');
  }
  const hasPricedCustom = orderCustomItems(order).some((l) => l?.availability === 'available');
  const full = fulfilledQty > 0 && returnedQtyTotal >= fulfilledQty && !hasPricedCustom;
  const r = planRestore({ order, privateData, unitRules, entries, now, kind: 'return', note: `مرتجع مندوب طلب ${order.id}: ${reason}` });
  const { has, discount } = moneyShape(order);
  const subtotal = has ? Number(order.subtotal) || 0 : 0;
  const discountRatio = has && subtotal > 0 ? Math.max(0, (subtotal - Math.min(discount, subtotal)) / subtotal) : 1;
  const baseCash = Number(order.total ?? order.collectedCash ?? 0) || 0;
  const collectedCash = round2(Math.max(0, baseCash - returnedValue * discountRatio));
  return {
    noop: false, remoteStatus: full ? 'returned' : 'partial_return',
    inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
    orderPatch: {
      items: nextItems, status: full ? 'returned' : 'partial_return',
      collectedCash, returnNote: reason, returnReason: reason, returnedAt: now,
      returnRestockedAt: now, stockReturnAppliedAt: order.stockReturnAppliedAt || now,
      ...(full ? { archivedAt: now } : {}),
      updatedAt: now,
    },
    message: full
      ? 'تم تسجيل المرتجع الكامل ورجع المخزون للرف مرة واحدة.'
      : 'تم تسجيل المرتجع الجزئي ورجع المخزون للرف مرة واحدة.',
  };
}

/**
 * Assigned pharmacy confirms it reviewed a valid prescription for an
 * order the server flagged at creation (Rx/controlled lines). Until
 * this stamp exists the trusted accept endpoint refuses the order, so
 * a direct cart order can never be dispensed on trust alone.
 */
export function planPrescriptionVerify({ order, reason, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const required = order.prescriptionReviewRequired === true
    || orderItems(order).some((it) => it?.rxRequired === true);
  if (!required) return noopPlan(order, 'الطلب ده مش محتاج مراجعة روشتة.');
  if (order.prescriptionVerifiedAt)
    return noopPlan(order, 'الروشتة اتراجعت قبل كده للطلب ده.');
  const status = String(order.status || '');
  if (!['pending', 'seen'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تراجع روشتة طلب حالته «${status}».`);
  return {
    noop: false, remoteStatus: status, inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      prescriptionVerifiedAt: now, prescriptionVerifyNote: reason, updatedAt: now,
    },
    message: 'تم تسجيل مراجعة الروشتة، وتقدر تقبل الطلب دلوقتي.',
  };
}

/* ---------- manual payments (cash / Vodafone Cash / InstaPay) ----------
 * No gateway and Dawaya never charges anyone: the patient transfers
 * directly to the pharmacy's own account, then the assigned pharmacy
 * confirms receipt (the assigned courier may confirm cash only, never
 * a transfer, and never sees transfer details). Identifiers
 * live in commercePharmacyPaymentPrivate/{pharmacyId} (strict pharmacy
 * members only in the rules); this endpoint is the ONLY path that ever
 * reveals one, to the order's own patient, after acceptance (final
 * total known), and it snapshots the identifier per order in
 * commerceOrderPayments/{orderId} (client access denied in rules) so
 * a later settings change cannot re-point a payment in flight. */
export const PAYMENT_METHODS = ['cash', 'vodafone_cash', 'instapay'];
const PAYMENT_ACCEPTED_STATUSES = ['ready', 'partial_ready', 'picked_up', 'delivered'];
// Accepted AND final price fixed: provisional totals (awaiting the
// customer's alternative decision) must never trigger a transfer.
const paymentPriceIsFinal = (order) =>
  PAYMENT_ACCEPTED_STATUSES.includes(String(order.status || ''))
  && order.totalsProvisional !== true;

export function orderPaymentOf(order) {
  const p = isMap(order?.payment) ? order.payment : {};
  const method = PAYMENT_METHODS.includes(p.method) ? p.method : 'cash';
  const status = ['due_on_delivery', 'awaiting_transfer', 'transfer_reported', 'receipt_confirmed'].includes(p.status)
    ? p.status
    : method === 'cash' ? 'due_on_delivery' : 'awaiting_transfer';
  return { ...p, method, status };
}

export function paymentIdentifierFor(method, privatePayment) {
  if (!isMap(privatePayment)) return '';
  const raw = method === 'vodafone_cash'
    ? String(privatePayment.vodafoneCashNumber || '').trim()
    : method === 'instapay'
      ? String(privatePayment.instapayId || '').trim()
      : '';
  return raw;
}

export function planPaymentInstructions({ order, privatePayment, orderPaymentSnapshot, now }) {
  const payment = orderPaymentOf(order);
  if (payment.method === 'cash')
    throw err('PAYMENT_CASH', 409, 'الطلب ده دفع كاش عند الاستلام، مفيش بيانات تحويل.');
  if (payment.status === 'receipt_confirmed')
    return { ...noopPlan(order, 'الصيدلية أكدت استلام مبلغ الطلب ده خلاص.'),
      response: { method: payment.method, paymentStatus: payment.status } };
  if (!paymentPriceIsFinal(order))
    throw err('PAYMENT_NOT_READY', 409,
      'بيانات التحويل هتظهر بعد ما الصيدلية تقبل الطلب وتأكد الإجمالي النهائي، عشان ما تحوّلش مبلغ غلط أو لطلب ممكن يعتذروا عنه.');
  const snap = isMap(orderPaymentSnapshot) ? orderPaymentSnapshot : null;
  const identifier = snap && String(snap.identifier || '')
    ? String(snap.identifier)
    : paymentIdentifierFor(payment.method, privatePayment);
  if (!identifier)
    throw err('PAYMENT_NOT_CONFIGURED', 409,
      'الصيدلية لسه ما حطتش بيانات حساب التحويل، كلّمها في شات الطلب أو اختار الدفع كاش في طلب جديد.');
  const accountName = String((snap && snap.accountName) || privatePayment?.accountName || '').slice(0, 80);
  const amountDue = round2(Number(order.total ?? order.collectedCash ?? 0));
  return {
    noop: !snap ? false : true,
    already: Boolean(snap),
    remoteStatus: String(order.status || ''),
    orderPatch: {},
    inventoryEntries: {}, stockLedger: null,
    // First reveal snapshots the identifier for this order only.
    ...(snap ? {} : {
      paymentSnapshot: {
        orderId: String(order.id || ''), pharmacyId: String(order.pharmacyId || ''),
        patientUid: String(order.patientUid || order.uid || ''),
        method: payment.method, identifier, accountName,
        amountDueAtReveal: amountDue, revealedAt: now,
      },
    }),
    response: {
      method: payment.method, identifier, accountName, amountDue,
      paymentStatus: payment.status,
    },
    message: 'حوّل الإجمالي النهائي لحساب الصيدلية ده، وبعدين بلّغنا من هنا عشان الصيدلية تأكد الاستلام.',
  };
}

export function planPaymentSent({ order, reference, now }) {
  const payment = orderPaymentOf(order);
  if (payment.method === 'cash')
    throw err('PAYMENT_CASH', 409, 'الطلب ده دفع كاش عند الاستلام، مفيش تحويل تبلّغ عنه.');
  if (payment.status === 'receipt_confirmed')
    return { ...noopPlan(order, 'الصيدلية أكدت استلام المبلغ خلاص.'),
      response: { method: payment.method, paymentStatus: payment.status } };
  if (!paymentPriceIsFinal(order))
    throw err('PAYMENT_NOT_READY', 409, 'استنى قبول الصيدلية وتأكيد الإجمالي النهائي قبل التحويل والتبليغ.');
  if (payment.status === 'transfer_reported')
    return { ...noopPlan(order, 'بلاغ التحويل متسجل قبل كده والصيدلية بتراجعه.'),
      response: { method: payment.method, paymentStatus: payment.status } };
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      payment: {
        method: payment.method, status: 'transfer_reported', reportedAt: now,
        ...(reference ? { referenceLast: reference } : {}),
      },
      updatedAt: now,
    },
    response: { method: payment.method, paymentStatus: 'transfer_reported' },
    message: 'اتسجل بلاغ التحويل، والصيدلية هتأكد الاستلام من حسابها.',
  };
}

export function planPaymentConfirm({ order, actorRole, now }) {
  const payment = orderPaymentOf(order);
  if (actorRole === 'courier' && payment.method !== 'cash')
    throw err('FORBIDDEN', 403,
      'المندوب بيأكد استلام الكاش بس. التحويل لحساب الصيدلية الصيدلية نفسها هي اللي بتأكد وصوله.');
  if (payment.status === 'receipt_confirmed')
    return { ...noopPlan(order, 'استلام مبلغ الطلب ده متأكد قبل كده، ومفيش تأكيد تاني.'),
      response: { method: payment.method, paymentStatus: payment.status } };
  if (!paymentPriceIsFinal(order))
    throw err('PAYMENT_NOT_READY', 409,
      'تأكيد الاستلام بيتم بعد قبول الطلب وتجهيزه، مش قبل ما الإجمالي النهائي يثبت.');
  const amountConfirmed = round2(Number(order.total ?? order.collectedCash ?? 0));
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      payment: {
        method: payment.method, status: 'receipt_confirmed',
        ...(payment.reportedAt ? { reportedAt: payment.reportedAt } : {}),
        ...(payment.referenceLast ? { referenceLast: payment.referenceLast } : {}),
        confirmedAt: now, confirmedByRole: actorRole, amountConfirmed,
      },
      updatedAt: now,
    },
    response: { method: payment.method, paymentStatus: 'receipt_confirmed', amountDue: amountConfirmed },
    message: payment.method === 'cash'
      ? 'تم تأكيد استلام الكاش.'
      : 'تم تأكيد استلام التحويل.',
  };
}

/* ---------- auth ---------- */
const b64uBytes = (s) => {
  const b64 = String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4);
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};
const b64u = (bytes) => {
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
async function loadJwks(fetchFn, force = false) {
  const now = Date.now();
  if (!force && jwksCache.keys && now - jwksCache.at < 3600e3) return jwksCache.keys;
  // Single-flight: a load already in flight is fresher than the cache,
  // so force-refresh callers (unknown kid) join it too.
  if (jwksInFlight) return jwksInFlight;
  const p = (async () => {
    const resp = await fetchFn(JWK_URL);
    if (!resp.ok) throw err('AUTH_UNAVAILABLE', 503, 'خدمة التحقق مش متاحة دلوقتي.');
    const keys = (await resp.json())?.keys || [];
    jwksCache = { at: Date.now(), keys };
    return keys;
  })();
  jwksInFlight = p;
  try { return await p; } finally { if (jwksInFlight === p) jwksInFlight = null; }
}
/** Imported verify key cached by kid; key material must match exactly. */
function importVerifyKey(jwk) {
  const kid = String(jwk.kid || '');
  const hit = cryptoKeyCache.get(kid);
  if (hit && hit.n === jwk.n && hit.e === jwk.e) return hit.promise;
  const promise = crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (cryptoKeyCache.size >= 8) cryptoKeyCache.clear(); // Google publishes a few kids
  cryptoKeyCache.set(kid, { n: jwk.n, e: jwk.e, promise });
  promise.catch(() => { if (cryptoKeyCache.get(kid)?.promise === promise) cryptoKeyCache.delete(kid); });
  return promise;
}
export async function verifyIdToken(idToken, projectId, fetchFn = fetch, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64uBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64uBytes(parts[1])));
  } catch { return null; }
  if (header?.alg !== 'RS256' || !header.kid) return null;
  if (!payload?.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (!payload.exp || Number(payload.exp) <= nowSec) return null;
  if (!payload.iat || Number(payload.iat) > nowSec + 120) return null;
  if (payload.auth_time && Number(payload.auth_time) > nowSec + 120) return null;
  let keys = await loadJwks(fetchFn);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { keys = await loadJwks(fetchFn, true); jwk = keys.find((k) => k.kid === header.kid); }
  if (!jwk) return null;
  try {
    const key = await importVerifyKey(jwk);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    return ok ? { uid: payload.sub, authTime: Number(payload.auth_time || 0),
      email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
      emailVerified: payload.email_verified === true } : null;
  } catch { return null; }
}
export async function checkNotRevoked(idToken, claims, env, fetchFn) {
  const apiKey = String(env.FIREBASE_WEB_API_KEY || '').trim();
  if (!apiKey) return;
  const resp = await fetchFn(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
  });
  if (!resp.ok) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  const user = (await resp.json())?.users?.[0];
  if (!user || user.localId !== claims.uid || user.disabled)
    throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  const validAfter = Math.floor(Number(user.validSince || 0));
  if (validAfter && claims.authTime && claims.authTime < validAfter)
    throw err('UNAUTHORIZED', 401, 'جلسة الدخول اتلغت، سجل دخول تاني.');
}

/* ---------- service account / Firestore REST ---------- */
function pemBytes(pem) {
  const bin = atob(String(pem || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}
export async function googleAccessToken(sa, fetchFn) {
  const nowSec = Math.floor(Date.now() / 1000);
  const cacheKey = `${sa.project_id}:${sa.client_email}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.expiresAt - 60 > nowSec) return hit.token;
  // Single-flight per service account: a cold isolate under burst load
  // mints one token, not one per concurrent request.
  let p = tokenInFlight.get(cacheKey);
  if (!p) {
    p = mintGoogleAccessToken(sa, fetchFn, nowSec, cacheKey);
    tokenInFlight.set(cacheKey, p);
  }
  try { return await p; } finally { if (tokenInFlight.get(cacheKey) === p) tokenInFlight.delete(cacheKey); }
}
async function mintGoogleAccessToken(sa, fetchFn, nowSec, cacheKey) {
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64u(new TextEncoder().encode(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: nowSec, exp: nowSec + 3600,
  })));
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`));
  const resp = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(`${head}.${claim}.${b64u(new Uint8Array(sig))}`)}`,
  });
  if (!resp.ok) throw err('ORDER_FLOW_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي.');
  const data = await resp.json();
  if (!data?.access_token) throw err('ORDER_FLOW_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي.');
  if (tokenCache.size >= 4) tokenCache.clear(); // two allow-listed projects at most
  tokenCache.set(cacheKey, { token: data.access_token, expiresAt: nowSec + Number(data.expires_in || 3600) });
  return data.access_token;
}

/**
 * Public pharmacy doc, cached 30s and single-flight per pharmacy. Only
 * unitRules are consumed from it here (stock conversion); authorization
 * and the private inventory doc are never cached. A missing doc is not
 * cached, so a newly created pharmacy is seen immediately.
 */
async function loadPublicPharmacy(projectId, pharmacyId, fsGet) {
  const key = `${projectId}:${pharmacyId}`;
  const hit = pharmacyCache.get(key);
  if (hit && Date.now() - hit.at < PHARMACY_CACHE_TTL_MS) return hit.doc;
  let p = pharmacyInFlight.get(key);
  if (!p) {
    p = (async () => {
      const doc = await fsGet(`commercePharmacies/${encodeURIComponent(pharmacyId)}`);
      if (doc) {
        if (pharmacyCache.size >= 512) pharmacyCache.clear();
        pharmacyCache.set(key, { at: Date.now(), doc });
      }
      return doc;
    })();
    if (pharmacyInFlight.size < 256) pharmacyInFlight.set(key, p);
  }
  try { return await p; } finally { if (pharmacyInFlight.get(key) === p) pharmacyInFlight.delete(key); }
}

/* ---------- HTTP handler factory ---------- */
function cors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key',
    'Access-Control-Expose-Headers': 'Retry-After',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store', Vary: 'Origin',
  };
  if (isAllowedOrigin(origin, env)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
const reply = (body, status, headers) => new Response(JSON.stringify(body), { status, headers });
export const orderFlowOptions = ({ request, env }) => new Response(null, { status: 204, headers: cors(request, env) });
export const resetRateLimitsForTests = () => {
  rateBuckets.clear();
  pharmacyCache.clear(); pharmacyInFlight.clear(); // test isolation for the 30s doc cache
};
export function enforceRateLimit(key, limit) {
  try {
    const nowMs = Date.now();
    let b = rateBuckets.get(key);
    if (!b || nowMs - b.start >= 60000) {
      if (!b && rateBuckets.size >= 5000) {
        for (const [k, v] of rateBuckets) if (nowMs - v.start >= 60000) rateBuckets.delete(k);
        while (rateBuckets.size >= 5000) rateBuckets.delete(rateBuckets.keys().next().value);
      }
      b = { start: nowMs, count: 0 };
      rateBuckets.set(key, b);
    }
    b.count += 1;
    if (b.count > limit) {
      const e = err('RATE_LIMITED', 429, 'طلبات كتير في وقت قصير، استنى شوية وجرب تاني. مفيش حاجة اتغيرت.');
      e.retryAfterSec = Math.max(1, Math.ceil((b.start + 60000 - nowMs) / 1000));
      throw e;
    }
  } catch (e) {
    if (e instanceof OrderFlowError) throw e; // limiter bugs never block
  }
}

const KINDS = {
  'customer-decision': { actor: 'patient', validate: validateCustomerDecisionBody, plan: (a) => planCustomerDecision(a) },
  'not-received': { actor: 'patient', validate: validateReasonBody, plan: (a) => planNotReceived(a) },
  'pharmacy-return': { actor: 'pharmacy', roles: DECIDE_ROLES, validate: validateReasonBody, plan: (a) => planPharmacyReturn(a) },
  'pharmacy-cancel': { actor: 'pharmacy', roles: DECIDE_ROLES, validate: validateReasonBody, plan: (a) => planPharmacyCancel(a) },
  'payment-instructions': { actor: 'patient', validate: validateEmptyBody, plan: (a) => planPaymentInstructions(a) },
  'payment-sent': { actor: 'patient', validate: validatePaymentSentBody, plan: (a) => planPaymentSent(a) },
  'payment-confirm': { actor: 'pharmacy-or-courier', roles: PAYMENT_CONFIRM_ROLES, validate: validateEmptyBody, plan: (a) => planPaymentConfirm(a) },
  'courier-return': { actor: 'courier', validate: validateCourierReturnBody, plan: (a) => planCourierReturn(a) },
  'prescription-verify': { actor: 'pharmacy', roles: RX_VERIFY_ROLES, validate: validateReasonBody, plan: (a) => planPrescriptionVerify(a) },
};

export async function handleOrderFlow(kind, context, fetchFn = fetch) {
  const spec = KINDS[kind];
  const { request, env = {}, params = {} } = context;
  const headers = cors(request, env);
  let revokedP = null;
  try {
    if (!spec) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
    const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
    if (!ALLOWED_PROJECTS.has(projectId))
      throw err('ORDER_FLOW_NOT_CONFIGURED', 503, 'خدمة الطلبات لسه مش مهيأة.');
    let sa;
    try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
    if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
      throw err('ORDER_FLOW_NOT_CONFIGURED', 503, 'خدمة الطلبات لسه مش مهيأة.');
    const clientIp = request.headers.get('CF-Connecting-IP')
      || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'unknown';
    enforceRateLimit(`ip:${clientIp}`, 600);
    const orderId = String(params.orderId || '').trim();
    if (!orderId || orderId.length > 200 || orderId.includes('/'))
      throw err('INVALID_INPUT', 400, 'رقم طلب غير صالح.');
    const auth = request.headers.get('Authorization') || '';
    const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
    let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
    const input = spec.validate(body);
    const claims = await verifyIdToken(idToken, projectId, fetchFn);
    if (!claims) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
    enforceRateLimit(`uid:${claims.uid}`, 30);
    // Revocation runs in parallel with the Google token and every
    // Firestore read below; it is awaited before any noop response or
    // commit, and the catch below gives its 401 precedence over any
    // other error — same security, one less serial round-trip.
    revokedP = checkNotRevoked(idToken, claims, env, fetchFn);
    revokedP.catch(() => {});
    const accessTokenP = googleAccessToken(sa, fetchFn);
    accessTokenP.catch(() => {});
    const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    const fsGet = async (path) => {
      const accessToken = await accessTokenP;
      const resp = await fetchFn(`${base}/${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (resp.status === 404) return null;
      if (!resp.ok) throw err('ORDER_FLOW_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي.');
      return resp.json();
    };
    const fsBatchGet = async (paths) => {
      const wanted = paths.map((path, i) => [path, i]).filter(([path]) => path);
      const out = new Array(paths.length).fill(null);
      if (!wanted.length) return out;
      const accessToken = await accessTokenP;
      try {
        const documents = wanted.map(([path]) => `projects/${projectId}/databases/(default)/documents/${path}`);
        const resp = await fetchFn(`${base}:batchGet`, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ documents }) });
        if (resp.ok) {
          const rows = await resp.json();
          const byName = new Map((Array.isArray(rows) ? rows : []).map((r) => [r.found?.name || r.missing, r.found || null]));
          wanted.forEach(([, i], j) => { out[i] = byName.get(documents[j]) || null; });
          return out;
        }
      } catch {}
      const docs = await Promise.all(wanted.map(([path]) => fsGet(path)));
      wanted.forEach(([, i], j) => { out[i] = docs[j]; });
      return out;
    };
    // Role doc (pharmacy/courier kinds) loads in parallel with the order;
    // it is read fresh per request, never cached, and reused across the
    // bounded conflict retries of this one request.
    const roleP = spec.actor === 'patient' ? null
      : fsGet(`roles/${encodeURIComponent(claims.uid)}`);
    if (roleP) roleP.catch(() => {});
    const needsStock = !['not-received', 'payment-instructions', 'payment-sent', 'payment-confirm', 'prescription-verify'].includes(kind);
    for (let attempt = 0; attempt < 3; attempt++) {
      const orderDoc = await fsGet(`commerceOrders/${encodeURIComponent(orderId)}`);
      if (!orderDoc) throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على الطلب ده.');
      const order = { id: orderId, ...decodeFields(orderDoc.fields) };
      const pharmacyId = String(order.pharmacyId || '');
      if (spec.actor === 'patient'
          && String(order.patientUid || '') !== claims.uid && String(order.uid || '') !== claims.uid)
        // The order's own patient only — owner/admin/pharmacy are denied.
        throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على طلب مش بتاعك.');
      // Stock/payment docs start loading while authorization runs. These
      // are internal service-account reads only: nothing is returned or
      // committed until authorization AND revocation have both passed.
      const stockP = needsStock && pharmacyId
        ? Promise.all([
            fsGet(`commercePharmacyPrivate/${encodeURIComponent(pharmacyId)}`),
            loadPublicPharmacy(projectId, pharmacyId, fsGet),
          ])
        : null;
      if (stockP) stockP.catch(() => {});
      const paymentP = kind === 'payment-instructions' && pharmacyId
        ? fsBatchGet([
            `commercePharmacyPaymentPrivate/${encodeURIComponent(pharmacyId)}`,
            `commerceOrderPayments/${encodeURIComponent(orderId)}`,
          ])
        : null;
      if (paymentP) paymentP.catch(() => {});
      if (spec.actor !== 'patient') {
        if (!pharmacyId) throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على الطلب ده.');
        const roleDoc = await roleP;
        const role = decodeFields(roleDoc?.fields);
        const revoked = role.active === false;
        // Assigned courier may confirm receipt (cash at the door); the
        // assignment on the order plus the courier role, nothing else.
        // A courier never gets the pharmacy's account identifier.
        if (spec.actor === 'courier') {
          // Assigned courier only, with the courier role: assignment on
          // the order alone (or a pharmacy/admin login) is not enough.
          if (revoked || String(role.role || '') !== 'courier'
              || (String(order.courierUid || '') !== claims.uid
                  && String(order.courierId || '') !== claims.uid))
            throw err('FORBIDDEN', 403, 'مش مسموح تسجل مرتجع لطلب مش متعين ليك.');
          input.actorRole = 'courier';
        } else if (spec.actor === 'pharmacy-or-courier'
            && !revoked
            && String(role.role || '') === 'courier'
            && (String(order.courierUid || '') === claims.uid
                || String(order.courierId || '') === claims.uid)) {
          input.actorRole = 'courier';
        } else {
        const allowedRoles = spec.roles || DECIDE_ROLES;
        let authorized = !revoked
          && allowedRoles.has(String(role.role || ''))
          && String(role.pharmacyId || '') === pharmacyId;
        // ownerUid counts as pharmacy_owner: only where the matrix
        // grants the owner this action (all kinds above do).
        if (!authorized && !revoked && allowedRoles.has('pharmacy_owner')) {
          const ownerDocs = await fsBatchGet([
            `pharmacies/${encodeURIComponent(pharmacyId)}`,
            `partners/${encodeURIComponent(pharmacyId)}`,
          ]);
          authorized = ownerDocs.some((d) => String(decodeFields(d?.fields).ownerUid || '') === claims.uid);
        }
        // Verified-email staff binding (commerceStaffRoles/{email}),
        // explicit role only — same contract as firestore.rules
        // staffBindingRoleIn. A roles/{uid} pharmacy binding to a
        // different pharmacy blocks it.
        if (!authorized && !revoked && claims.emailVerified && claims.email
            && !(['pharmacy_owner', 'pharmacy_manager', 'pharmacist',
                  'employee', 'pharmacy_employee'].includes(String(role.role || ''))
                 && String(role.pharmacyId || '') !== pharmacyId)) {
          const staffDoc = await fsGet(
            `commerceStaffRoles/${encodeURIComponent(claims.email)}`);
          const staff = decodeFields(staffDoc?.fields);
          authorized = staff.active !== false
            && allowedRoles.has(String(staff.role || ''))
            && String(staff.pharmacyId || '') === pharmacyId
            && (!staff.uid || String(staff.uid) === claims.uid);
        }
        // Admin/owner role alone: denied, exactly like trusted accept.
        if (!authorized) throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على طلبات الصيدلية دي.');
        input.actorRole = 'pharmacy';
        }
      }
      const [privateDoc, publicDoc] = stockP ? await stockP : [null, null];
      let privatePayment = null, orderPaymentSnapshot = null;
      if (paymentP) {
        const [ppDoc, snapDoc] = await paymentP;
        privatePayment = ppDoc ? decodeFields(ppDoc.fields) : null;
        orderPaymentSnapshot = snapDoc ? decodeFields(snapDoc.fields) : null;
        // A snapshot belongs to exactly this order/patient/pharmacy;
        // anything else is ignored and re-derived, never revealed.
        if (orderPaymentSnapshot
            && (String(orderPaymentSnapshot.orderId || '') !== orderId
                || String(orderPaymentSnapshot.patientUid || '') !== claims.uid
                || String(orderPaymentSnapshot.pharmacyId || '') !== pharmacyId))
          orderPaymentSnapshot = null;
      }
      const now = Date.now();
      const plan = spec.plan({
        order,
        privateData: privateDoc ? decodeFields(privateDoc.fields) : null,
        publicPharmacy: publicDoc ? decodeFields(publicDoc.fields) : null,
        privatePayment, orderPaymentSnapshot,
        ...input, now,
      });
      if (plan.noop) {
        await revokedP; // a revoked session learns nothing, not even a noop
        return reply({ ok: true, already: true, status: plan.remoteStatus, message: plan.message, ...(plan.response || {}) }, 200, headers);
      }
      const writes = [];
      if (Object.keys(plan.orderPatch || {}).length) writes.push({
        update: { name: orderDoc.name, fields: encodeFields(plan.orderPatch) },
        updateMask: { fieldPaths: Object.keys(plan.orderPatch) },
        currentDocument: { updateTime: orderDoc.updateTime },
      });
      if (plan.paymentSnapshot) writes.push({
        update: {
          name: `projects/${projectId}/databases/(default)/documents/commerceOrderPayments/${encodeURIComponent(orderId)}`,
          fields: encodeFields(plan.paymentSnapshot),
        },
        currentDocument: { exists: false },
      });
      if (Object.keys(plan.inventoryEntries).length || plan.stockLedger) {
        if (!privateDoc)
          throw err('ORDER_FLOW_UNAVAILABLE', 503, 'بيانات مخزون الصيدلية مش متاحة، فالإجراء ما اتنفذش ومفيش حاجة اتغيرت.');
        const patch = { updatedAt: now };
        if (plan.stockLedger) patch.stockLedger = plan.stockLedger;
        const fields = encodeFields(patch);
        const fieldPaths = Object.keys(patch);
        for (const [medId, entry] of Object.entries(plan.inventoryEntries)) {
          fields.inventories = fields.inventories || { mapValue: { fields: {} } };
          fields.inventories.mapValue.fields[medId] = encodeFields({ v: entry }).v;
          fieldPaths.push(`inventories.\`${medId.replace(/`/g, '')}\``);
        }
        writes.push({
          update: { name: privateDoc.name, fields },
          updateMask: { fieldPaths },
          currentDocument: { updateTime: privateDoc.updateTime },
        });
      }
      await revokedP; // revocation gate: nothing commits for a revoked session
      const accessToken = await accessTokenP;
      const commit = await fetchFn(`${base}:commit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes }),
      });
      if (commit.ok)
        return reply({ ok: true, already: Boolean(plan.already), status: plan.remoteStatus, message: plan.message, ...(plan.response || {}) }, 200, headers);
      if (commit.status !== 409 && commit.status !== 400)
        throw err('ORDER_FLOW_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي، ومفيش حاجة اتغيرت.');
    }
    throw err('CONFLICT', 409, 'الطلب أو المخزون اتغير أثناء التنفيذ، حدّث الصفحة وجرب تاني. مفيش حركة مخزون مكررة حصلت.');
  } catch (e) {
    // A revoked/disabled session gets its 401 even when another check
    // failed first while the revocation lookup was still in flight.
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError) {
      const h = e.retryAfterSec ? { ...headers, 'Retry-After': String(e.retryAfterSec) } : headers;
      return reply({ ok: false, error: e.code, message: e.message }, e.status, h);
    }
    return reply({ ok: false, error: 'ORDER_FLOW_UNAVAILABLE', message: 'خدمة الطلبات مش متاحة دلوقتي، ومفيش حاجة اتغيرت.' }, 503, headers);
  }
}

export const makeOrderFlowHandlers = (kind) => ({
  onRequestOptions: orderFlowOptions,
  onRequestPost: (context) => handleOrderFlow(kind, context),
});
