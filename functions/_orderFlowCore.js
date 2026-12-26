/**
 * Trusted order-flow endpoints (Cloudflare Pages Functions, shared core).
 *
 *   POST /api/orders/:orderId/customer-decision   { decision: 'approve'|'decline' }
 *   POST /api/orders/:orderId/not-received        { reason }
 *   POST /api/pharmacy/orders/:orderId/return     { reason }
 *   POST /api/pharmacy/orders/:orderId/cancel     { reason }
 *   POST /api/orders/:orderId/payment-instructions {} (patient; identifier reveal)
 *   POST /api/orders/:orderId/payment-sent         { reference?, imageDataUrl } (patient; proof screenshot mandatory)
 *   POST /api/orders/:orderId/payment-proof-decision { decision, reason } (assigned pharmacy owner/manager)
 *   POST /api/orders/:orderId/payment-confirm      {} (assigned pharmacy/courier)
 *   POST /api/orders/:orderId/cancel               { reason? } (patient, by stage)
 *   POST /api/pharmacy/orders/:orderId/cancellation-decision { decision, reason? }
 *   POST /api/orders/:orderId/address              { phone, address, gps? } (patient, pre-dispatch)
 *   POST /api/pharmacy/orders/:orderId/failed-delivery { reasonCode, action, evidence… }
 *   POST /api/orders/:orderId/dispute-delivery     { note } (patient; holds points)
 *   POST /api/orders/:orderId/expire-pending       {} (patient/pharmacy; lazy expiry)
 *   POST /api/pharmacy/orders/:orderId/refund-confirm {} (pharmacy confirms manual refund)
 *   POST /api/orders/:orderId/delivery-progress { stage } (assigned courier/pharmacy)
 *
 * Fake-order policy lives in _fakeOrderPolicy.js (pure): cancel/address
 * rules by stage, structured failed-delivery reasons with fault +
 * evidence, trust points/levels (warning → restricted → prepay →
 * manual review; suspension is manual-only), delivery-fee
 * responsibility and refund states. Trust records
 * (commercePatientTrust/{uid}) and review tasks
 * (commerceTrustReviews/{orderId}) are server-only and are written in
 * the same atomic commit as the order patch; they never contain
 * chat or prescription content.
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
import {
  cancelPolicyForStatus, addressEditPolicyForStatus, isPendingExpired,
  validateDeliveryContact, validateFailedDeliveryInput,
  deliveryFeeResponsibility, refundStateFor, emptyTrust, applyTrustEvent,
  effectiveTrust, DISPUTE_WINDOW_MS,
} from './_fakeOrderPolicy.js';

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
// Only payment-sent carries a proof screenshot (<=400k chars); every
// other order-flow body stays at the small decision/reason cap.
const MAX_BODY_PAYMENT_SENT = 450000;
export const PAYMENT_PROOF_IMAGE_MAX_CHARS = 400000;
export const PAYMENT_PROOF_RETENTION_MS = 24 * 60 * 60 * 1000;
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
/**
 * Proof screenshot validation: a JPEG data URL only, hard-capped, with
 * real JPEG SOI/EOI markers after base64 decoding — a renamed PNG or
 * arbitrary blob never reaches Firestore. Returns the data URL or
 * throws; presence itself is enforced by the planner, so an idempotent
 * duplicate tap (already submitted / already confirmed) can noop
 * without re-uploading the image.
 */
export function validatePaymentProofImage(imageDataUrl) {
  const fail = () => { throw err('INVALID_INPUT', 400,
    'صورة إثبات التحويل مش سليمة. ارفع سكرين شوت واضحة من تطبيق التحويل وجرب تاني.'); };
  if (typeof imageDataUrl !== 'string' || !imageDataUrl) fail();
  if (imageDataUrl.length > PAYMENT_PROOF_IMAGE_MAX_CHARS)
    throw err('INVALID_INPUT', 400, 'صورة إثبات التحويل كبيرة زيادة. ارفع صورة أصغر أو سكرين شوت تانية.');
  const prefix = 'data:image/jpeg;base64,';
  if (!imageDataUrl.startsWith(prefix)) fail();
  const b64 = imageDataUrl.slice(prefix.length);
  if (!b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) fail();
  let bin;
  try { bin = atob(b64); } catch { fail(); }
  if (!bin || bin.length < 4
      || bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8
      || bin.charCodeAt(2) !== 0xff
      || bin.charCodeAt(bin.length - 2) !== 0xff
      || bin.charCodeAt(bin.length - 1) !== 0xd9) fail();
  return imageDataUrl;
}
export function validatePaymentSentBody(body) {
  strictBody(body, ['reference', 'imageDataUrl']);
  const reference = String(body.reference ?? '').replace(/[^A-Za-z0-9]/g, '').slice(-6);
  const imageDataUrl = body.imageDataUrl === undefined || body.imageDataUrl === ''
    ? '' : validatePaymentProofImage(body.imageDataUrl);
  return { reference, imageDataUrl };
}
export function validatePaymentProofDecisionBody(body) {
  strictBody(body, ['decision', 'reason']);
  if (!['reject', 'needs_clearer'].includes(body.decision))
    throw err('INVALID_INPUT', 400, 'قرار إثبات التحويل غير صالح.');
  const reason = String(body.reason ?? '').trim().slice(0, 300);
  if (!reason) throw err('REASON_REQUIRED', 400, 'لازم تكتب سبب الرفض أو طلب صورة أوضح الأول، عشان العميل يعرف يصلّح إيه.');
  return { decision: body.decision, reason };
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

export function validateDeliveryProgressBody(body) {
  strictBody(body, ['stage']);
  if (!['picked_up', 'arrived', 'delivered'].includes(body.stage))
    throw err('INVALID_INPUT', 400, 'مرحلة توصيل غير صالحة.');
  return { stage: body.stage };
}

/* ---------- fake-order policy bodies ---------- */
const optionalReason = (body, field = 'reason') => {
  strictBody(body, [field]);
  return { [field]: String(body[field] ?? '').trim().slice(0, 300) };
};
export const validatePatientCancelBody = (body) => optionalReason(body);
export function validateCancellationDecisionBody(body) {
  strictBody(body, ['decision', 'reason']);
  if (!['approve', 'decline'].includes(body.decision)) throw err('INVALID_INPUT', 400, 'قرار غير صالح.');
  return { decision: body.decision, reason: String(body.reason ?? '').trim().slice(0, 300) };
}
export function validateAddressEditBody(body) {
  strictBody(body, ['phone', 'address', 'gps']);
  return { newContact: validateDeliveryContact(body) };
}
export const validateFailedDeliveryBody = (body) => ({ input: validateFailedDeliveryInput(body) });
export function validateDisputeDeliveryBody(body) {
  strictBody(body, ['note']);
  const note = String(body.note ?? '').trim().slice(0, 500);
  if (note.length < 5) throw err('REASON_REQUIRED', 400, 'اكتب سبب اعتراضك على فشل التوصيل الأول.');
  return { note };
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

// Cost prices live in commercePharmacyCostPrivate (owner/manager
// only); entries the server writes back to the shared private
// document must never carry cost keys (legacy values are moved by
// the owner/manager migration before commerce opens).
const stripCostKeys = (entry) => {
  if (!isMap(entry)) return entry;
  const { costPrice: _c1, cost: _c2, netUnitCostEgp: _c3, ...rest } = entry;
  return rest;
};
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
      inventoryEntries[medId] = { ...stripCostKeys(existing), warehouseBoxes: nextBoxes, shelfUnits: nextBoxes, outOfStock: nextBoxes <= 0, lastSoldAt: now };
    } else {
      const shelf = Number(existing.shelfUnits || 0);
      if (!Number.isFinite(shelf) || shelf < line.tabs)
        throw err('INSUFFICIENT_STOCK', 409, `المخزون مش كافي: «${line.medName}» المتاح على الرف ${round3(Math.max(0, shelf || 0) / totalTabs)} علبة والمطلوب ${label}. مفيش حاجة اتغيرت.`);
      const nextShelf = shelf - line.tabs;
      inventoryEntries[medId] = { ...stripCostKeys(existing), shelfUnits: nextShelf, outOfStock: nextShelf <= 0 && Number(existing.warehouseBoxes || 0) <= 0, lastSoldAt: now };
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
      inventoryEntries[medId] = { ...stripCostKeys(existing), warehouseBoxes: nextBoxes, shelfUnits: nextBoxes, outOfStock: nextBoxes <= 0 };
    } else {
      const shelf = Number(existing?.shelfUnits || 0) || 0;
      const nextShelf = shelf + line.tabs;
      inventoryEntries[medId] = {
        ...(existing ? stripCostKeys(existing) : { warehouseBoxes: 0 }),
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
export function planCustomerDecision({ order, privateData, publicPharmacy, decision, trust, now }) {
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
      trustDoc: trustAfterTerminal(trust, order, now),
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

export function planPharmacyReturn({ order, privateData, publicPharmacy, reason, trust, now }) {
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
    ...(partial ? {} : { trustDoc: trustAfterTerminal(trust, order, now) }),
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

export function planPharmacyCancel({ order, privateData, publicPharmacy, reason, trust, now }) {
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
    trustDoc: trustAfterTerminal(trust, order, now),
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
export function planCourierReturn({ order, privateData, publicPharmacy, reason, lines, trust, now }) {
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
  const payment = orderPaymentOf(order);
  const refundAmount = round2(returnedValue * discountRatio);
  const prepaid = payment.method !== 'cash'
    && ['receipt_confirmed', 'transfer_reported'].includes(payment.status);
  return {
    noop: false, remoteStatus: full ? 'returned' : 'partial_return',
    inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
    ...(full ? { trustDoc: trustAfterTerminal(trust, order, now) } : {}),
    orderPatch: {
      items: nextItems, status: full ? 'returned' : 'partial_return',
      collectedCash, cashDue: collectedCash,
      returnNote: reason, returnReason: reason, returnedAt: now,
      returnRestockedAt: now, stockReturnAppliedAt: order.stockReturnAppliedAt || now,
      deliveryStage: 'delivered', deliveredAt: order.deliveredAt || now,
      timeline: appendTimeline(order, full ? 'returned' : 'partial_delivered', now),
      ...(prepaid && refundAmount > 0 ? { payment: { ...payment,
        refund: { state: 'refund_due', amount: refundAmount, outcome: full ? 'courier_return_full' : 'courier_return_partial', at: now } } } : {}),
      ...(full ? { archivedAt: now } : {}),
      updatedAt: now,
    },
    message: full
      ? 'تم تسجيل المرتجع الكامل ورجع المخزون للرف مرة واحدة.'
      : 'تم تسجيل المرتجع الجزئي ورجع المخزون للرف مرة واحدة.',
  };
}

/* ---------- delivery sync (picked_up -> arrived -> delivered) ---------- */
const DELIVERY_STAGE_ORDER = { picked_up: 1, arrived: 2, delivered: 3 };
function appendTimeline(order, stage, now) {
  const prev = Array.isArray(order.timeline) ? order.timeline.filter((e) => isMap(e) && e.stage) : [];
  if (prev.some((e) => e.stage === stage)) return prev.slice(-12);
  return [...prev, { stage, at: now }].slice(-12);
}
function currentDeliveryStage(order) {
  const ds = String(order.deliveryStage || '');
  if (DELIVERY_STAGE_ORDER[ds]) return ds;
  const st = String(order.status || '');
  if (st === 'picked_up') return order.arrivedAt ? 'arrived' : 'picked_up';
  if (['delivered', 'partial_return'].includes(st)) return 'delivered';
  return null;
}
/**
 * Trusted delivery-progress: assigned courier or pharmacy progress
 * roles only (enforced by the handler). One order doc is the source
 * of truth, so patient/pharmacy/courier all read the same stage,
 * timestamps and timeline. Repeating a reached stage is a noop;
 * skipping backwards or out of a closed order fails closed.
 * delivered may follow picked_up directly (pharmacy self-delivery);
 * arrived requires picked_up first.
 */
export function planDeliveryProgress({ order, stage, actorRole, actorUid, trust, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  const current = currentDeliveryStage(order);
  if (current && DELIVERY_STAGE_ORDER[current] >= DELIVERY_STAGE_ORDER[stage])
    return { ...noopPlan(order, 'مرحلة التوصيل دي متسجلة قبل كده، ومفيش تغيير تاني.'),
      response: { deliveryStage: current } };
  if (['rejected', 'cancelled', 'customer_declined', 'returned', 'partial_return', 'expired'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تسجل مرحلة توصيل لطلب حالته «${status}».`);
  const payment = orderPaymentOf(order);
  // Dispatch gate: NO transfer order (Vodafone Cash / InstaPay) leaves
  // the pharmacy until the assigned pharmacy confirmed receipt of the
  // proof screenshot — prepayRequired orders keep their stricter
  // meaning on top. Cash is unaffected, and picked_up -> delivered
  // stays allowed (already dispatched).
  const prepayBlocked = payment.status !== 'receipt_confirmed'
    && (payment.method !== 'cash' || payment.prepayRequired === true);
  const dispatchBlockedError = () => payment.prepayRequired === true
    ? err('PREPAY_REQUIRED', 409, 'الطلب ده لازم يتدفع مقدمًا الأول، والصيدلية تأكد استلام التحويل قبل ما يخرج.')
    : err('PAYMENT_NOT_CONFIRMED', 409, 'الطلب ده دفع تحويل، ولازم الصيدلية تأكد استلام المبلغ من صورة الإثبات قبل ما يخرج للتوصيل.');
  if (stage === 'picked_up') {
    if (!['ready', 'partial_ready'].includes(status))
      throw err('INVALID_TRANSITION', 409, `ما ينفعش الطلب يخرج للتوصيل وحالته «${status}».`);
    if (prepayBlocked) throw dispatchBlockedError();
    return { noop: false, remoteStatus: 'picked_up', inventoryEntries: {}, stockLedger: null,
      orderPatch: { status: 'picked_up', deliveryStage: 'picked_up',
        pickedUpAt: order.pickedUpAt || now,
        timeline: appendTimeline(order, 'picked_up', now), updatedAt: now },
      response: { deliveryStage: 'picked_up' },
      message: 'خرج الطلب مع المندوب، وظهر عند العميل والصيدلية والمندوب.' };
  }
  if (stage === 'arrived') {
    if (status !== 'picked_up' || current !== 'picked_up')
      throw err('INVALID_TRANSITION', 409, 'لازم الطلب يخرج مع المندوب الأول قبل تسجيل وصوله.');
    return { noop: false, remoteStatus: status, inventoryEntries: {}, stockLedger: null,
      orderPatch: { deliveryStage: 'arrived', arrivedAt: order.arrivedAt || now,
        timeline: appendTimeline(order, 'arrived', now), updatedAt: now },
      response: { deliveryStage: 'arrived' },
      message: 'المندوب وصل، وظهر عند العميل والصيدلية والمندوب.' };
  }
  // delivered
  if (!['picked_up', 'ready', 'partial_ready'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تسجل تسليم لطلب حالته «${status}».`);
  if (prepayBlocked && status !== 'picked_up') throw dispatchBlockedError();
  return { noop: false, remoteStatus: 'delivered', inventoryEntries: {}, stockLedger: null,
    trustDoc: trustAfterTerminal(trust, order, now),
    orderPatch: { status: 'delivered', deliveryStage: 'delivered',
      ...(status !== 'picked_up' ? { pickedUpAt: order.pickedUpAt || now } : {}),
      deliveredAt: order.deliveredAt || now,
      deliveredBy: actorRole === 'courier' ? String(actorUid || 'courier') : 'pharmacy',
      timeline: appendTimeline(order, 'delivered', now),
      archivedAt: now, updatedAt: now },
    response: { deliveryStage: 'delivered' },
    message: 'تم التسليم بالكامل، وظهر عند العميل والصيدلية والمندوب.' };
}

/* ---------- fake-order policy planners ---------- */
/**
 * Trust doc after an order leaves the active set (and optionally after
 * a points event). Returns null when there is no trust record and no
 * event to record, so terminal transitions never create empty docs.
 */
function trustAfterTerminal(trust, order, now, event = null) {
  const uid = String(order.patientUid || order.uid || '');
  if (!uid || (!trust && !event)) return null;
  let doc = trust ? { ...trust } : emptyTrust(uid, now);
  doc.activeOrderIds = (Array.isArray(doc.activeOrderIds) ? doc.activeOrderIds : [])
    .filter((id) => String(id) !== String(order.id || ''));
  if (event) doc = applyTrustEvent(doc, { patientUid: uid, orderId: String(order.id || ''), ...event }, now);
  else {
    const eff = effectiveTrust(doc, now);
    doc = { ...doc, points: eff.points, level: eff.level, updatedAt: now };
  }
  return doc;
}
const withRefundAt = (order, fault, stage, outcome, now) => {
  const payment = orderPaymentOf(order);
  return {
    ...payment,
    refund: {
      ...refundStateFor({
        payment, total: order.total ?? order.collectedCash,
        deliveryFee: order.deliveryFee, fault, stage, outcome,
      }),
      at: now,
    },
  };
};

/**
 * Patient cancel, by stage (see _fakeOrderPolicy). Free before the
 * order is prepared — cancelledBy is stamped 'patient' with the uid in
 * cancelledByUid (the old direct client write sent 'patient' where the
 * rules demanded the uid, so it was silently denied). After
 * preparation/dispatch this only records a cancellation request; the
 * pharmacy decides, and stock/fees/points settle on that decision or
 * on the courier's failed-delivery return.
 */
export function planPatientCancel({ order, privateData, publicPharmacy, reason, trust, actorUid, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  if (status === 'cancelled')
    return noopPlan(order, 'الطلب ده ملغي قبل كده، ومفيش إلغاء تاني.');
  const policy = cancelPolicyForStatus(status);
  if (policy.action === 'not_allowed')
    throw err('INVALID_TRANSITION', 409,
      status === 'delivered'
        ? 'الطلب اتسلم خلاص، فما ينفعش يتلغي. لو فيه مشكلة في اللي وصلك بلّغ الصيدلية من شات الطلب.'
        : `ما ينفعش تلغي طلب حالته «${status}».`);
  if (policy.action === 'cancellation_request') {
    const existing = isMap(order.cancellationRequest) ? order.cancellationRequest : null;
    if (existing?.state === 'pending')
      return noopPlan(order, 'طلب الإلغاء متسجل قبل كده والصيدلية بتراجعه.');
    if (existing?.state === 'approved_returning')
      return noopPlan(order, 'الصيدلية وافقت على الإلغاء والمندوب راجع بالطلب.');
    return {
      noop: false, remoteStatus: status, inventoryEntries: {}, stockLedger: null,
      orderPatch: {
        cancellationRequest: {
          state: 'pending', stage: policy.stage, by: 'patient',
          reason: reason || '', at: now,
        },
        updatedAt: now,
      },
      message: policy.stage === 'dispatched'
        ? 'الطلب خرج مع المندوب خلاص، فاتسجل طلب إلغاء للصيدلية. لو وافقت، رسوم التوصيل هتكون عليك لأن المندوب اتحرك فعلًا.'
        : 'الصيدلية جهّزت الطلب خلاص، فاتسجل طلب إلغاء وهي اللي هتقرر. لو وافقت، المخزون هيرجع للرف وأي مبلغ محوّل هيرجعلك.',
    };
  }
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const entries = orderItems(order).flatMap((it) => deductedEntriesForLine(it, order));
  const r = order.stockRestoreAppliedAt
    ? { inventoryEntries: {}, stockLedger: null }
    : planRestore({ order, privateData, unitRules, entries, now, kind: 'patient-cancel', note: `العميل لغى الطلب ${order.id} — رجع للمخزون` });
  return {
    noop: false, remoteStatus: 'cancelled',
    inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
    trustDoc: trustAfterTerminal(trust, order, now),
    orderPatch: {
      status: 'cancelled', cancelledAt: now, cancelledBy: 'patient',
      cancelledByUid: String(actorUid || order.patientUid || ''),
      cancelStage: policy.stage, cancelReason: reason || '',
      ...(status === 'awaiting_customer' ? { customerApproval: 'declined', customerDecidedAt: now } : {}),
      stockRestoreAppliedAt: order.stockRestoreAppliedAt || now,
      payment: withRefundAt(order, 'none', policy.stage, 'patient_cancel', now),
      archivedAt: now, updatedAt: now, ...zeroTotals(order),
    },
    message: 'تم إلغاء الطلب من غير أي التزام، لأن الصيدلية لسه ما جهّزتهوش.',
  };
}

/** Pharmacy decides a post-preparation cancellation request. */
export function planCancellationDecision({ order, privateData, publicPharmacy, decision, reason, trust, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  const req = isMap(order.cancellationRequest) ? order.cancellationRequest : null;
  if (!req || req.state !== 'pending')
    throw err('NO_CANCELLATION_REQUEST', 409, 'مفيش طلب إلغاء مستني قرار على الطلب ده.');
  if (decision === 'decline') {
    return {
      noop: false, remoteStatus: status, inventoryEntries: {}, stockLedger: null,
      orderPatch: {
        cancellationRequest: { ...req, state: 'declined', decidedAt: now, decisionReason: reason || '' },
        updatedAt: now,
      },
      message: 'تم رفض طلب الإلغاء، والطلب هيكمل عادي. السبب هيظهر للعميل.',
    };
  }
  if (status === 'picked_up' || req.stage === 'dispatched') {
    // Goods are with the courier: approve the return, but stock only
    // restocks when the courier actually brings them back (the
    // failed-delivery return), and the delivery fee is the patient's.
    return {
      noop: false, remoteStatus: status, inventoryEntries: {}, stockLedger: null,
      orderPatch: {
        cancellationRequest: { ...req, state: 'approved_returning', decidedAt: now, decisionReason: reason || '' },
        deliveryFeeOwed: round2(Math.max(0, Number(order.deliveryFee) || 0)),
        deliveryFeeResponsibility: 'patient',
        updatedAt: now,
      },
      message: 'تمت الموافقة على الإلغاء بعد خروج المندوب. سجّل فشل التوصيل/المرتجع لما الطلب يرجع عشان المخزون يرجع للرف مرة واحدة، ورسوم التوصيل على العميل.',
    };
  }
  if (!['ready', 'partial_ready'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش توافق على إلغاء طلب حالته «${status}» من هنا.`);
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const entries = orderItems(order).flatMap((it) => deductedEntriesForLine(it, order));
  const r = order.stockRestoreAppliedAt
    ? { inventoryEntries: {}, stockLedger: null }
    : planRestore({ order, privateData, unitRules, entries, now, kind: 'late-cancel', note: `إلغاء بعد التجهيز بموافقة الصيدلية — طلب ${order.id}` });
  return {
    noop: false, remoteStatus: 'cancelled',
    inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
    trustDoc: trustAfterTerminal(trust, order, now, {
      code: 'late_cancel_prepared', points: 1, reasonCode: 'late_cancel_prepared',
    }),
    orderPatch: {
      status: 'cancelled', cancelledAt: now, cancelledBy: 'patient',
      cancelledByUid: String(order.patientUid || ''),
      cancelStage: 'prepared', cancelReason: req.reason || '',
      cancellationRequest: { ...req, state: 'approved', decidedAt: now, decisionReason: reason || '' },
      stockRestoreAppliedAt: order.stockRestoreAppliedAt || now,
      payment: withRefundAt(order, 'none', 'prepared', 'late_cancel_approved', now),
      archivedAt: now, updatedAt: now, ...zeroTotals(order),
    },
    message: 'تمت الموافقة على الإلغاء بعد التجهيز، والمخزون رجع للرف وأي مبلغ محوّل يرجع للعميل.',
  };
}

/**
 * Patient edits phone/address before dispatch. After dispatch the
 * contact document is frozen (it is the snapshot the courier is
 * working from); the rules enforce the same freeze for direct writes.
 */
export function planAddressEdit({ order, contact, newContact, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const policy = addressEditPolicyForStatus(order.status);
  if (!policy.allowed)
    throw err('ADDRESS_FROZEN', 409,
      policy.reason === 'dispatched'
        ? 'الطلب خرج مع المندوب خلاص، فالعنوان ورقم الموبايل اتجمدوا على اللي المندوب ماشي بيه. كلّم الصيدلية في شات الطلب لو فيه تصحيح عاجل.'
        : 'الطلب ده اتقفل، فما ينفعش تعدّل عنوانه.');
  const next = newContact;
  const version = (Number(order.addressVersion) || 0) + 1;
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    contactDoc: {
      ...(isMap(contact) ? contact : {}),
      orderId: String(order.id || ''),
      patientUid: String(order.patientUid || ''),
      pharmacyId: String(order.pharmacyId || ''),
      phone: next.phone, address: next.address, gps: next.gps || '',
      addressVersion: version,
      createdAt: Number(contact?.createdAt) || now,
      updatedAt: now,
    },
    orderPatch: {
      addressVersion: version, addressUpdatedAt: now,
      contactStatus: 'saved', updatedAt: now,
    },
    message: 'تم تعديل رقم الموبايل/العنوان، والصيدلية هتشوف الجديد قبل التوصيل.',
  };
}

/**
 * Structured failed delivery (assigned pharmacy or assigned courier).
 * action 'retry' sends the order back to ready for another attempt —
 * no points, no restock. action 'return' finalizes: restock exactly
 * once (cumulative delta), fee responsibility + refund state stamped,
 * and patient-fault points recorded on the trust record (disputable).
 * Unknown fault goes to manual review with no points.
 */
export function planFailedDelivery({ order, privateData, publicPharmacy, contact, trust, input, actorRole, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  const prevFailure = isMap(order.deliveryFailure) ? order.deliveryFailure : null;
  if (status === 'returned' && prevFailure?.finalizedAt)
    return noopPlan(order, 'فشل التوصيل والمرتجع متسجلين قبل كده، والمخزون رجع للرف ومفيش رجوع تاني.');
  if (status !== 'picked_up')
    throw err('INVALID_TRANSITION', 409,
      `فشل التوصيل بيتسجل بعد خروج المندوب بالطلب بس، وحالة الطلب دلوقتي «${status}».`);
  const { reasonCode, reason, action, note, callAttempts, waitedMinutes } = input;
  const attempt = (Number(order.deliveryAttempts) || 0) + 1;
  const failure = {
    reasonCode, labelAr: reason.labelAr, fault: reason.fault, action,
    note: note || '', callAttempts, waitedMinutes, attempt,
    at: now, byRole: actorRole || 'pharmacy', disputed: false,
    // Frozen dispatch snapshot reference (never the raw address on the
    // order document): which contact version / phone tail was used.
    contactAddressVersion: Number(contact?.addressVersion ?? order.addressVersion) || 0,
    contactPhoneLast4: String(contact?.phone || '').slice(-4),
  };
  if (action === 'retry') {
    return {
      noop: false, remoteStatus: 'ready', inventoryEntries: {}, stockLedger: null,
      orderPatch: {
        status: 'ready', deliveryAttempts: attempt,
        deliveryFailure: { ...failure, state: 'retry' },
        updatedAt: now,
      },
      message: 'اتسجلت محاولة توصيل فاشلة، والطلب رجع «جاهز» لمحاولة تانية. مفيش نقاط ولا مرتجع اتسجلوا.',
    };
  }
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const items = orderItems(order);
  const entries = [];
  const nextItems = items.map((it) => {
    const deducted = deductedEntriesForLine(it, order);
    if (!deducted.length) return it;
    const qty = Number(it.qty) || 0;
    const alreadyRestocked = Number.isFinite(Number(it.restockedQty))
      ? Math.min(Math.max(0, Number(it.restockedQty)), qty)
      : order.stockReturnAppliedAt ? Math.min(Number(it.returnedQty) || 0, qty) : 0;
    const deltaQty = round3(qty - alreadyRestocked);
    if (deltaQty > 0 && qty > 0)
      for (const e of deducted) entries.push({ ...e, qty: round3(e.qty * (deltaQty / qty)) });
    return { ...it, returnedQty: qty, restockedQty: qty };
  });
  const r = planRestore({
    order, privateData, unitRules, entries, now, kind: 'failed-delivery',
    note: `فشل توصيل طلب ${order.id}: ${reason.labelAr}`,
  });
  const feeResponsibility = deliveryFeeResponsibility({ fault: reason.fault, stage: 'dispatched' });
  const points = reason.fault === 'patient' ? reason.points : 0;
  const trustDoc = trustAfterTerminal(trust, order, now,
    points > 0 ? { code: 'failed_delivery', points, reasonCode } : null);
  return {
    noop: false, remoteStatus: 'returned',
    inventoryEntries: r.inventoryEntries, stockLedger: r.stockLedger,
    trustDoc,
    ...(reason.fault === 'unknown' ? {
      reviewDoc: {
        orderId: String(order.id || ''), patientUid: String(order.patientUid || ''),
        pharmacyId: String(order.pharmacyId || ''), reasonCode,
        state: 'pending_review', kind: 'failed_delivery_unknown',
        createdAt: now, updatedAt: now,
      },
    } : {}),
    orderPatch: {
      items: nextItems, status: 'returned',
      deliveryAttempts: attempt,
      deliveryFailure: { ...failure, state: 'returned', finalizedAt: now, pointsApplied: points },
      returnNote: note || reason.labelAr, returnReason: reason.labelAr,
      returnedAt: now, returnRestockedAt: now,
      stockReturnAppliedAt: order.stockReturnAppliedAt || now,
      deliveryFeeResponsibility: feeResponsibility,
      deliveryFeeOwed: feeResponsibility === 'patient'
        ? round2(Math.max(0, Number(order.deliveryFee) || 0)) : 0,
      payment: withRefundAt(order, reason.fault, 'dispatched', 'failed_delivery', now),
      collectedCash: 0, archivedAt: now, updatedAt: now,
    },
    message: reason.fault === 'patient'
      ? 'تم تسجيل فشل التوصيل والمرتجع، والمخزون رجع للرف مرة واحدة. رسوم التوصيل على العميل، والعميل يقدر يعترض لو شايف إن السبب غلط.'
      : 'تم تسجيل فشل التوصيل والمرتجع، والمخزون رجع للرف مرة واحدة. العميل مش عليه رسوم توصيل، وأي مبلغ محوّل يرجعله كامل.',
  };
}

/**
 * Patient disputes a finalized failed delivery. Points for the order
 * are held (excluded from the level) and a manual-review task opens;
 * nothing is decided automatically. The refund deduction is held too.
 */
export function planDisputeDelivery({ order, trust, note, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const failure = isMap(order.deliveryFailure) ? order.deliveryFailure : null;
  if (!failure?.finalizedAt)
    throw err('NO_FAILED_DELIVERY', 409, 'مفيش فشل توصيل متسجل على الطلب ده تعترض عليه.');
  if (failure.disputed === true)
    return noopPlan(order, 'اعتراضك متسجل قبل كده وبيتراجع، والنقاط موقوفة لحد القرار.');
  if (now - Number(failure.finalizedAt) > DISPUTE_WINDOW_MS)
    throw err('DISPUTE_WINDOW_CLOSED', 409, 'مدة الاعتراض على فشل التوصيل (7 أيام) خلصت. كلّم دعم دوايا لو فيه ظرف خاص.');
  let trustDoc = null;
  if (trust && Array.isArray(trust.events)) {
    const events = trust.events.map((e) => (
      isMap(e) && String(e.orderId || '') === String(order.id || '')
        && e.code === 'failed_delivery' && e.state === 'counted'
        ? { ...e, state: 'disputed' } : e));
    trustDoc = { ...trust, events, updatedAt: now };
    const eff = effectiveTrust(trustDoc, now);
    trustDoc.points = eff.points; trustDoc.level = eff.level;
  }
  const payment = orderPaymentOf(order);
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    trustDoc,
    reviewDoc: {
      orderId: String(order.id || ''), patientUid: String(order.patientUid || ''),
      pharmacyId: String(order.pharmacyId || ''),
      reasonCode: String(failure.reasonCode || ''),
      state: 'pending_review', kind: 'delivery_dispute',
      disputeNote: note, createdAt: now, updatedAt: now,
    },
    orderPatch: {
      deliveryFailure: { ...failure, disputed: true, disputedAt: now, disputeNote: note },
      ...(isMap(payment.refund) && payment.refund.state !== 'none'
        ? { payment: { ...payment, refund: { ...payment.refund, heldPendingReview: true } } } : {}),
      updatedAt: now,
    },
    message: 'اتسجل اعتراضك، ونقاط فشل التوصيل موقوفة لحد ما المراجعة تقرر. مفيش حظر تلقائي.',
  };
}

/** Lazy expiry of a pending order the pharmacy never answered. */
export function planExpirePending({ order, trust, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const status = String(order.status || '');
  if (status === 'expired')
    return noopPlan(order, 'الطلب ده منتهي قبل كده عشان الصيدلية ما ردتش في المعاد.');
  if (!['pending', 'seen'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تنهي طلب حالته «${status}» بالانتهاء.`);
  if (!isPendingExpired(order, now))
    throw err('NOT_EXPIRED', 409, 'لسه معاد رد الصيدلية ما خلصش، فالطلب لسه شغال.');
  return {
    noop: false, remoteStatus: 'expired', inventoryEntries: {}, stockLedger: null,
    trustDoc: trustAfterTerminal(trust, order, now),
    orderPatch: {
      status: 'expired', expiredAt: now, cancelledBy: 'system',
      cancelStage: 'pending_expired',
      payment: withRefundAt(order, 'pharmacy', 'before_acceptance', 'pending_expired', now),
      archivedAt: now, updatedAt: now, ...zeroTotals(order),
    },
    message: 'الطلب انتهى عشان الصيدلية ما ردتش في المعاد. مفيش نقاط ولا رسوم عليك، وأي مبلغ محوّل يرجعلك.',
  };
}

/** Pharmacy confirms it manually refunded a prepaid transfer. */
export function planRefundConfirm({ order, now }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  const payment = orderPaymentOf(order);
  const refund = isMap(payment.refund) ? payment.refund : null;
  if (!refund || refund.state === 'none')
    throw err('NO_REFUND_DUE', 409, 'مفيش مبلغ مستحق الرد للعميل على الطلب ده.');
  if (refund.state === 'refunded')
    return noopPlan(order, 'رد المبلغ للعميل متأكد قبل كده.');
  if (refund.heldPendingReview === true)
    throw err('REFUND_HELD', 409, 'رد المبلغ موقوف لحد ما مراجعة الاعتراض تخلص.');
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      payment: { ...payment, refund: { ...refund, state: 'refunded', refundedAt: now } },
      updatedAt: now,
    },
    message: 'تم تأكيد رد المبلغ للعميل.',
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

export const PAYMENT_STATUSES = [
  'due_on_delivery', 'awaiting_transfer', 'transfer_reported',
  'proof_rejected', 'proof_needs_clearer', 'receipt_confirmed',
];
export function orderPaymentOf(order) {
  const p = isMap(order?.payment) ? order.payment : {};
  const method = PAYMENT_METHODS.includes(p.method) ? p.method : 'cash';
  const status = PAYMENT_STATUSES.includes(p.status)
    ? p.status
    : method === 'cash' ? 'due_on_delivery' : 'awaiting_transfer';
  // Preserve every existing payment field (prepayRequired, refund, …)
  // when patching, but never let an image or an account identifier
  // ride on the order document.
  const { imageDataUrl: _img, identifier: _id, ...rest } = p;
  return { ...rest, method, status };
}

/**
 * The proof doc for exactly this order/patient/pharmacy/method, or
 * null. A doc that does not belong to the order is treated as absent
 * (never trusted, never revealed).
 */
export function paymentProofOf(order, proof) {
  if (!isMap(proof)) return null;
  const payment = orderPaymentOf(order);
  if (String(proof.orderId || '') !== String(order?.id || '')
      || String(proof.pharmacyId || '') !== String(order?.pharmacyId || '')
      || String(proof.patientUid || '') !== String(order?.patientUid || order?.uid || '')
      || String(proof.method || '') !== payment.method) return null;
  return proof;
}
const submittedProofOf = (order, proof) => {
  const p = paymentProofOf(order, proof);
  return p && p.status === 'submitted'
    && typeof p.imageDataUrl === 'string' && p.imageDataUrl ? p : null;
};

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

export function planPaymentSent({ order, reference, imageDataUrl, paymentProof, now }) {
  const payment = orderPaymentOf(order);
  if (payment.method === 'cash')
    throw err('PAYMENT_CASH', 409, 'الطلب ده دفع كاش عند الاستلام، مفيش تحويل تبلّغ عنه.');
  if (payment.status === 'receipt_confirmed')
    return { ...noopPlan(order, 'الصيدلية أكدت استلام المبلغ خلاص.'),
      response: { method: payment.method, paymentStatus: payment.status } };
  if (!paymentPriceIsFinal(order))
    throw err('PAYMENT_NOT_READY', 409, 'استنى قبول الصيدلية وتأكيد الإجمالي النهائي قبل التحويل والتبليغ.');
  // Already submitted and awaiting review: never silently replace the
  // screenshot the pharmacy is looking at. A legacy transfer_reported
  // order with no proof doc may still upload one (that is how it can
  // ever be confirmed under the proof rule).
  if (payment.status === 'transfer_reported' && submittedProofOf(order, paymentProof))
    return { ...noopPlan(order, 'صورة إثبات التحويل وصلت قبل كده والصيدلية بتراجعها.'),
      response: { method: payment.method, paymentStatus: payment.status, proofStatus: 'submitted' } };
  if (!['awaiting_transfer', 'proof_rejected', 'proof_needs_clearer', 'transfer_reported'].includes(payment.status))
    throw err('INVALID_TRANSITION', 409, 'ما ينفعش تبعت إثبات تحويل للطلب ده دلوقتي.');
  if (!imageDataUrl)
    throw err('PAYMENT_PROOF_REQUIRED', 400,
      'لازم ترفع سكرين شوت إثبات التحويل الأول، عشان الصيدلية تقدر تأكد الاستلام.');
  validatePaymentProofImage(imageDataUrl);
  const amountDue = round2(Number(order.total ?? order.collectedCash ?? 0));
  const { proofDecisionReason: _r, proofDecidedAt: _d, referenceLast: _oldRef, ...kept } = payment;
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      payment: {
        ...kept, method: payment.method, status: 'transfer_reported',
        reportedAt: now, proofStatus: 'submitted', proofSubmittedAt: now,
        ...(reference ? { referenceLast: reference } : {}),
      },
      updatedAt: now,
    },
    // Server-written only; commits atomically with the order patch
    // under the proof doc's updateTime/exists precondition. Stale
    // decision/confirm stamps from a previous round are deleted in
    // the same commit, so a re-upload starts clean.
    paymentProofDoc: {
      orderId: String(order.id || ''), pharmacyId: String(order.pharmacyId || ''),
      patientUid: String(order.patientUid || order.uid || ''),
      method: payment.method, amountDue,
      ...(reference ? { referenceLast: reference } : {}),
      imageDataUrl, status: 'submitted', submittedAt: now, updatedAt: now,
    },
    paymentProofDeleteFields: [
      'decisionReason', 'decidedAt', 'decidedByRole',
      'confirmedAt', 'expiresAt', 'imagePurgedAt',
      ...(reference ? [] : ['referenceLast']),
    ],
    pushEvent: { kind: 'payment-proof-submitted', at: now },
    response: { method: payment.method, paymentStatus: 'transfer_reported', proofStatus: 'submitted' },
    message: 'وصلت صورة إثبات التحويل للصيدلية، وهي بتراجعها دلوقتي. الطلب مش هيخرج غير بعد تأكيد الاستلام.',
  };
}

/**
 * Assigned pharmacy owner/manager rejects the proof or asks for a
 * clearer screenshot, with a reason the patient sees. The image is
 * deleted in the same atomic commit — a rejected screenshot is never
 * kept — and the patient can re-upload.
 */
export function planPaymentProofDecision({ order, paymentProof, decision, reason, now }) {
  const payment = orderPaymentOf(order);
  if (payment.method === 'cash')
    throw err('PAYMENT_CASH', 409, 'الطلب ده دفع كاش عند الاستلام، مفيش إثبات تحويل يتراجع.');
  if (payment.status !== 'transfer_reported' || !submittedProofOf(order, paymentProof))
    throw err('PAYMENT_PROOF_NOT_SUBMITTED', 409,
      'مفيش صورة إثبات تحويل مستنية مراجعة على الطلب ده دلوقتي.');
  const proofStatus = decision === 'needs_clearer' ? 'needs_clearer' : 'rejected';
  const paymentStatus = decision === 'needs_clearer' ? 'proof_needs_clearer' : 'proof_rejected';
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      payment: {
        ...payment, method: payment.method, status: paymentStatus,
        proofStatus, proofDecisionReason: reason, proofDecidedAt: now,
      },
      updatedAt: now,
    },
    paymentProofDoc: {
      status: proofStatus, decisionReason: reason,
      decidedAt: now, decidedByRole: 'pharmacy', updatedAt: now,
    },
    paymentProofDeleteFields: ['imageDataUrl', 'expiresAt', 'confirmedAt'],
    pushEvent: { kind: `payment-proof-${proofStatus}`, at: now },
    response: { method: payment.method, paymentStatus, proofStatus },
    message: decision === 'needs_clearer'
      ? 'اتطلبت صورة أوضح من العميل، والصورة القديمة اتمسحت.'
      : 'اترفض إثبات التحويل واتمسحت صورته، والعميل يقدر يرفع صورة جديدة.',
  };
}

export function planPaymentConfirm({ order, actorRole, paymentProof, now }) {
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
  // A transfer can only be confirmed against a submitted proof
  // screenshot the pharmacy actually reviewed.
  if (payment.method !== 'cash'
      && (payment.status !== 'transfer_reported' || !submittedProofOf(order, paymentProof)))
    throw err('PAYMENT_PROOF_REQUIRED', 409,
      'لسه مفيش صورة إثبات تحويل من العميل مستنية تأكيد. العميل لازم يرفع سكرين شوت التحويل الأول، وبعدين تأكد الاستلام.');
  const amountConfirmed = round2(Number(order.total ?? order.collectedCash ?? 0));
  return {
    noop: false, remoteStatus: String(order.status || ''),
    inventoryEntries: {}, stockLedger: null,
    orderPatch: {
      payment: {
        ...payment, method: payment.method, status: 'receipt_confirmed',
        ...(payment.method !== 'cash' ? { proofStatus: 'confirmed' } : {}),
        confirmedAt: now, confirmedByRole: actorRole, amountConfirmed,
      },
      updatedAt: now,
    },
    // The screenshot is kept for 24h after settlement, then the
    // retention cleanup deletes the image (metadata stays).
    ...(payment.method !== 'cash' ? {
      paymentProofDoc: {
        status: 'confirmed', confirmedAt: now,
        expiresAt: now + PAYMENT_PROOF_RETENTION_MS, updatedAt: now,
      },
      paymentProofDeleteFields: ['decisionReason', 'decidedAt', 'decidedByRole', 'imagePurgedAt'],
      pushEvent: { kind: 'payment-proof-confirmed', at: now },
    } : {}),
    response: { method: payment.method, paymentStatus: 'receipt_confirmed', amountDue: amountConfirmed },
    message: payment.method === 'cash'
      ? 'تم تأكيد استلام الكاش.'
      : 'تم تأكيد استلام التحويل، والطلب يقدر يخرج للتوصيل دلوقتي.',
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
      emailVerified: payload.email_verified === true,
      phoneNumber: typeof payload.phone_number === 'string' ? payload.phone_number : '',
      name: typeof payload.name === 'string' ? payload.name.slice(0, 120) : '',
      picture: typeof payload.picture === 'string' ? payload.picture.slice(0, 500) : '' } : null;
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
  'customer-decision': { actor: 'patient', trust: true, validate: validateCustomerDecisionBody, plan: (a) => planCustomerDecision(a) },
  'not-received': { actor: 'patient', validate: validateReasonBody, plan: (a) => planNotReceived(a) },
  'pharmacy-return': { actor: 'pharmacy', roles: DECIDE_ROLES, trust: true, validate: validateReasonBody, plan: (a) => planPharmacyReturn(a) },
  'pharmacy-cancel': { actor: 'pharmacy', roles: DECIDE_ROLES, trust: true, validate: validateReasonBody, plan: (a) => planPharmacyCancel(a) },
  'payment-instructions': { actor: 'patient', validate: validateEmptyBody, plan: (a) => planPaymentInstructions(a) },
  'payment-sent': { actor: 'patient', validate: validatePaymentSentBody, plan: (a) => planPaymentSent(a) },
  'payment-proof-decision': { actor: 'pharmacy', roles: PAYMENT_CONFIRM_ROLES, validate: validatePaymentProofDecisionBody, plan: (a) => planPaymentProofDecision(a) },
  'payment-confirm': { actor: 'pharmacy-or-courier', roles: PAYMENT_CONFIRM_ROLES, validate: validateEmptyBody, plan: (a) => planPaymentConfirm(a) },
  'courier-return': { actor: 'courier', trust: true, validate: validateCourierReturnBody, plan: (a) => planCourierReturn(a) },
  'prescription-verify': { actor: 'pharmacy', roles: RX_VERIFY_ROLES, validate: validateReasonBody, plan: (a) => planPrescriptionVerify(a) },
  // Fake-order policy endpoints.
  'patient-cancel': { actor: 'patient', trust: true, validate: validatePatientCancelBody, plan: (a) => planPatientCancel(a) },
  'cancellation-decision': { actor: 'pharmacy', roles: DECIDE_ROLES, trust: true, validate: validateCancellationDecisionBody, plan: (a) => planCancellationDecision(a) },
  'address-edit': { actor: 'patient', contact: true, validate: validateAddressEditBody, plan: (a) => planAddressEdit(a) },
  'failed-delivery': { actor: 'pharmacy-or-courier', roles: DECIDE_ROLES, trust: true, contact: true, validate: validateFailedDeliveryBody, plan: (a) => planFailedDelivery(a) },
  'dispute-delivery': { actor: 'patient', trust: true, validate: validateDisputeDeliveryBody, plan: (a) => planDisputeDelivery(a) },
  'expire-pending': { actor: 'patient-or-pharmacy', roles: DECIDE_ROLES, trust: true, validate: validateEmptyBody, plan: (a) => planExpirePending(a) },
  'refund-confirm': { actor: 'pharmacy', roles: PAYMENT_CONFIRM_ROLES, validate: validateEmptyBody, plan: (a) => planRefundConfirm(a) },
  'delivery-progress': { actor: 'pharmacy-or-courier', roles: new Set([...DECIDE_ROLES, 'employee', 'pharmacy_employee']), trust: true, validate: validateDeliveryProgressBody, plan: (a) => planDeliveryProgress(a) },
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
    const maxBody = kind === 'payment-sent' ? MAX_BODY_PAYMENT_SENT : MAX_BODY;
    if (raw.length > maxBody) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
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
    const needsStock = !['not-received', 'payment-instructions', 'payment-sent', 'payment-proof-decision', 'payment-confirm', 'prescription-verify', 'address-edit', 'dispute-delivery', 'expire-pending', 'refund-confirm', 'delivery-progress'].includes(kind);
    for (let attempt = 0; attempt < 3; attempt++) {
      const orderDoc = await fsGet(`commerceOrders/${encodeURIComponent(orderId)}`);
      if (!orderDoc) throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على الطلب ده.');
      const order = { id: orderId, ...decodeFields(orderDoc.fields) };
      const pharmacyId = String(order.pharmacyId || '');
      const isOwnPatient = String(order.patientUid || '') === claims.uid
        || String(order.uid || '') === claims.uid;
      if (spec.actor === 'patient' && !isOwnPatient)
        // The order's own patient only — owner/admin/pharmacy are denied.
        throw err('FORBIDDEN', 403, 'مش مسموح تعمل الإجراء ده على طلب مش بتاعك.');
      const patientUid = String(order.patientUid || order.uid || '');
      // Trust/contact docs load in parallel with authorization; they are
      // internal service-account reads, returned/committed only after
      // authorization AND revocation pass. Trust never holds chat/Rx.
      const trustP = spec.trust && patientUid
        ? fsGet(`commercePatientTrust/${encodeURIComponent(patientUid)}`) : null;
      if (trustP) trustP.catch(() => {});
      const contactP = spec.contact
        ? fsGet(`commerceOrderContacts/${encodeURIComponent(orderId)}`) : null;
      if (contactP) contactP.catch(() => {});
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
      // Proof doc loads alongside authorization; it is only used after
      // the actor check passes and its image is never returned.
      const paymentProofP = ['payment-sent', 'payment-proof-decision', 'payment-confirm'].includes(kind)
        ? fsGet(`commerceOrderPaymentProofs/${encodeURIComponent(orderId)}`) : null;
      if (paymentProofP) paymentProofP.catch(() => {});
      if (spec.actor !== 'patient' && !(spec.actor === 'patient-or-pharmacy' && isOwnPatient)) {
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
      if (!input.actorRole) input.actorRole = 'patient';
      const [privateDoc, publicDoc] = stockP ? await stockP : [null, null];
      const trustDocRaw = trustP ? await trustP : null;
      const contactDocRaw = contactP ? await contactP : null;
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
      const paymentProofDocRaw = paymentProofP ? await paymentProofP : null;
      const now = Date.now();
      const plan = spec.plan({
        order,
        privateData: privateDoc ? decodeFields(privateDoc.fields) : null,
        publicPharmacy: publicDoc ? decodeFields(publicDoc.fields) : null,
        privatePayment, orderPaymentSnapshot,
        paymentProof: paymentProofDocRaw ? decodeFields(paymentProofDocRaw.fields) : null,
        trust: trustDocRaw ? decodeFields(trustDocRaw.fields) : null,
        contact: contactDocRaw ? decodeFields(contactDocRaw.fields) : null,
        actorUid: claims.uid,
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
      // Fake-order policy side documents commit atomically with the
      // order patch, each under its updateTime/exists precondition, so
      // points/restock/active-list can never double-apply on a retry.
      const sideWrite = (path, doc, existing, deleteFields = []) => {
        if (!doc) return;
        writes.push({
          update: {
            name: `projects/${projectId}/databases/(default)/documents/${path}`,
            fields: encodeFields(doc),
          },
          updateMask: { fieldPaths: [...Object.keys(doc), ...deleteFields] },
          ...(existing
            ? { currentDocument: { updateTime: existing.updateTime } }
            : { currentDocument: { exists: false } }),
        });
      };
      if (plan.trustDoc) sideWrite(
        `commercePatientTrust/${encodeURIComponent(patientUid)}`, plan.trustDoc, trustDocRaw);
      if (plan.contactDoc) sideWrite(
        `commerceOrderContacts/${encodeURIComponent(orderId)}`, plan.contactDoc, contactDocRaw);
      if (plan.paymentProofDoc) sideWrite(
        `commerceOrderPaymentProofs/${encodeURIComponent(orderId)}`,
        plan.paymentProofDoc, paymentProofDocRaw, plan.paymentProofDeleteFields || []);
      if (plan.reviewDoc) {
        const reviewExisting = await fsGet(`commerceTrustReviews/${encodeURIComponent(orderId)}`);
        sideWrite(`commerceTrustReviews/${encodeURIComponent(orderId)}`, plan.reviewDoc, reviewExisting);
      }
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
      if (commit.ok) {
        // Push the patient when someone else moved their order (pharmacy
        // cancel, courier picked_up/delivered, …). Dynamic import avoids
        // a module cycle (_pushCore imports this file); best-effort and
        // deduped, so it can never delay or fail the order action.
        // Payment-proof push: generic copy only (no patient, amount,
        // reason or image on a lock screen), deduped per event time so
        // a re-upload after rejection can notify again. Best-effort.
        if (plan.pushEvent) {
          import('./_pushCore.js').then((push) => {
            if (plan.pushEvent.kind === 'payment-proof-submitted') {
              push.notifyPharmacyPaymentProofInBackground(
                context, env, { id: orderId, pharmacyId }, plan.pushEvent.at, fetchFn);
            } else if (patientUid) {
              const event = plan.pushEvent.kind.replace('payment-proof-', '');
              const notification = push.patientPaymentProofNotification(orderId, event);
              if (notification) push.pushInBackground(
                context, env, patientUid, notification,
                push.paymentProofDedupeKey(orderId, event, plan.pushEvent.at), fetchFn);
            }
          }).catch(() => {});
        }
        if (patientUid && claims.uid !== patientUid
            && plan.remoteStatus && plan.remoteStatus !== order.status) {
          import('./_pushCore.js').then((push) => {
            const notification = push.orderStatusNotification(orderId, plan.remoteStatus);
            if (notification) push.pushInBackground(
              context, env, patientUid, notification,
              push.statusDedupeKey(orderId, plan.remoteStatus), fetchFn);
          }).catch(() => {});
        }
        return reply({ ok: true, already: Boolean(plan.already), status: plan.remoteStatus, message: plan.message, ...(plan.response || {}) }, 200, headers);
      }
      if (commit.status !== 409 && commit.status !== 400)
        throw err('ORDER_FLOW_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي، ومفيش حاجة اتغيرت.');
    }
    throw err('CONFLICT', 409, 'الطلب أو المخزون اتغير أثناء التنفيذ، حدّث الصفحة وجرب تاني. مفيش حركة مخزون مكررة حصلت.');
  } catch (e) {
    // A revoked/disabled session gets its 401 even when another check
    // failed first while the revocation lookup was still in flight.
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message)) {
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
