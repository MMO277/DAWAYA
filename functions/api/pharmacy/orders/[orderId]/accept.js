/**
 * Phase 3.5 — Trusted pharmacy order acceptance (Cloudflare Pages Function).
 * POST /api/pharmacy/orders/:orderId/accept
 *
 * Local implementation only; NOT deployed by this phase. Fail-closed:
 * env.FIREBASE_PROJECT_ID must be allow-listed AND match the service
 * account's project_id, else 503. The client sends only mode + per-line
 * availability decisions; medicine identity, quantities, prices and stock
 * are loaded from Firestore with the service account and never trusted
 * from the body. Owner/admin alone cannot accept: the caller must be an
 * authorized member of the order's assigned pharmacy, and every stock /
 * integrity check applies to them exactly as to any pharmacist.
 *
 * Phase 3.6 hardening (still local only):
 *  - CORS is an exact allow-list (main site, pharmacy Pages site, Capacitor
 *    https://localhost / capacitor://localhost). Preview subdomains are NOT
 *    allowed. Plain localhost dev origins are honoured only on the staging
 *    project or when env.ACCEPT_ALLOW_LOCALHOST_ORIGINS === 'true', never by
 *    default on production. A disallowed Origin gets no
 *    Access-Control-Allow-Origin header at all (auth still gates everything;
 *    CORS is not the security boundary, the ID token + membership check is).
 *  - Bounded in-isolate rate limiting per client IP (pre-auth) and per uid
 *    (post-auth): fixed 60s windows, capped bucket count, fail-safe (a
 *    limiter error never blocks acceptance). Isolate-local only — it blunts
 *    abuse from one source hitting one isolate; it is NOT a global quota.
 *    Production should ALSO carry a Cloudflare WAF/rate-limiting rule on
 *    this route. Limits: env.ACCEPT_RATE_LIMIT_IP_PER_MIN (default 600, staging only),
 *    env.ACCEPT_RATE_LIMIT_UID_PER_MIN (default 30), clamped 1..10000.
 *  - Pricing mirrors the client's computeUnitPricing from trusted sources:
 *    feature flags + markup cap from commerceConfig/global (admin-written,
 *    read here with the service account), allowLooseMarkup + unitRules from
 *    commercePharmacies/{id}. Markup is gated and capped exactly as the
 *    client does, and strip/tablet prices use the same auto-round-cash
 *    rule. Unified pricing (Phase 3.7): catalogue prices are read
 *    server-side from the same trusted sources the client registers —
 *    the deployed static index asset (/data/dawaya_medicines_search_
 *    index.json, via env.ASSETS or same-origin fetch, isolate-cached)
 *    overlaid with Firestore medicines/dawaya-live-price-overrides
 *    priceOverrides (service-account read). Client-submitted prices are
 *    never trusted. If the catalogue cannot be loaded while unified is
 *    on, the endpoint fails closed 503; a medicine with no catalogue
 *    price is rejected 422 PRICE_UNAVAILABLE, mirroring the client's
 *    priceUnavailable block. Markup never applies under unified, exactly
 *    as computeUnitPricing. A missing
 *    commerceConfig/global doc falls back to the client's own code
 *    defaults (unified off, markup on, auto-round on, cap 15%) — the same
 *    values every client computes when the doc is absent.
 *
 * Alternatives: a decision may mark a line 'alternative' ONLY with an
 * alternativeMedId from the catalogue (free-text alternativeName alone is
 * rejected). The server validates the alternative exists and requires
 * the same active ingredient, dosage form, route AND strength/
 * concentration as the original, all known in the catalogue (unknown
 * data fails closed), prices it from the catalogue server-side, and snapshots
 * alternative:{medId,name,unitPrice,qty,unit,deducted:false} plus
 * alternativeName for back-compat. Alternative lines are NOT deducted or
 * charged at accept time: the order goes awaiting_customer with
 * provisional totals (totalsProvisional, provisionalTotal,
 * availableSubtotal, alternativeSubtotal) and only the customer's
 * approval (POST /api/orders/:id/customer-decision) deducts them.
 *
 * Order-assistant custom lines (order.customItems, unpriced at
 * creation) are priced or rejected here via customDecisions
 * [{customId, availability, unitPrice?}] — the one place a pharmacy
 * price is accepted from the body, bounded and only for its own
 * assigned order, and only when env.ORDER_ASSISTANT_ENABLED==='true'
 * (staging; production rejects). Custom lines never deduct catalogue
 * stock, and any order carrying them goes awaiting_customer so the
 * patient approves the final total before payment/dispensing.
 *
 * Atomicity: one Firestore REST :commit with updateTime preconditions on
 * the order and the private pharmacy doc; on conflict the whole plan is
 * recomputed from fresh reads (bounded retries). Ledger ids are
 * deterministic per order+medicine, and an already-accepted order is a
 * no-op, so retries/replays cannot deduct twice.
 */
import { alternativeMatch } from '../../../../_orderFlowCore.js';
import {
  buildMovement, allocateBatches, normalizeAccountingFields, inventoryGate,
  mergeAccountingLines, movementWrite,
} from '../../../../_accountingCore.js';

const ALLOWED_PROJECTS = new Set(['dawaya-staging-962ea', 'dawaya-343f8']);
const ALLOWED_ORIGINS = new Set([
  'https://dawaya.online', 'https://www.dawaya.online', 'https://dawaya.pages.dev',
  'https://dawaya-pharmacy.pages.dev',
  // Capacitor: Android (androidScheme 'https' in both capacitor configs)
  // serves the app from https://localhost; iOS uses capacitor://localhost.
  // These two are the app's own origins, not dev origins — always allowed.
  'https://localhost', 'capacitor://localhost',
]);
// Dev-machine origins: honoured only on staging or behind an explicit env
// flag, so a random page on a pharmacist's own machine cannot call the
// production endpoint from their browser by default.
const LOCAL_DEV_ORIGINS = new Set(['http://localhost', 'http://localhost:5173']);
export function isAllowedOrigin(origin, env = {}) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (LOCAL_DEV_ORIGINS.has(origin))
    return env.ACCEPT_ALLOW_LOCALHOST_ORIGINS === 'true'
      || String(env.FIREBASE_PROJECT_ID || '').trim() === 'dawaya-staging-962ea';
  return false;
}
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
// Batch D matrix: accepting/deciding an order is
// owner/manager/pharmacist only — employee is view/progress only.
// active === false on roles/{uid} is revocation (ownerUid included).
const DECIDE_ROLES = new Set(['pharmacy_owner', 'pharmacy_manager', 'pharmacist']);
const MAX_LINES = 60, MAX_BODY = 16384, LEDGER_CAP = 60;
/* Capacity caches (isolate-local, all bounded, single-flight loads):
 * JWKS + imported CryptoKey per kid, Google token per service account,
 * catalogue/overrides, commerceConfig (10s) and the public pharmacy doc
 * (30s, unitRules/allowLooseMarkup only — authorization and the private
 * inventory doc are always read fresh). */
let jwksCache = { at: 0, keys: null };
let jwksInFlight = null;
const cryptoKeyCache = new Map(); // kid -> { n, e, promise }
const tokenCache = new Map(); // `${project}:${email}` -> { token, expiresAt }
const tokenInFlight = new Map();
const pharmacyCache = new Map(); // `${project}:${pharmacyId}` -> { at, doc }
const pharmacyInFlight = new Map();
const configInFlight = new Map(); // project -> promise
const overrideInFlight = new Map(); // project -> promise
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const retryDelayMs = (attempt, random = Math.random) => Math.min(800, 40 * 2 ** attempt) + Math.floor(random() * 60);

export class AcceptError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}

/* ---------- bounded in-isolate rate limiting (fail-safe) ---------- */
// Fixed-window counters in a capped Map. Bounded: at most maxEntries
// buckets; expired buckets are pruned first, then oldest-inserted evicted,
// so an attacker spraying unique keys cannot grow memory without limit
// (worst case they evict their own oldest buckets and start fresh — the
// per-IP/per-uid limits for honest callers are unaffected in practice).
// Fail-safe: check() never throws into the request path; the handler wraps
// it and allows the request if anything goes wrong. Isolate-local only.
export function createRateLimiter({ windowMs = 60000, maxEntries = 5000 } = {}) {
  const buckets = new Map(); // key -> { start, count }
  return {
    check(key, limit, nowMs = Date.now()) {
      const k = String(key || 'unknown').slice(0, 200);
      const lim = Math.max(1, Math.floor(Number(limit) || 1));
      let b = buckets.get(k);
      if (!b || nowMs - b.start >= windowMs) {
        if (!b && buckets.size >= maxEntries) {
          for (const [key2, b2] of buckets) if (nowMs - b2.start >= windowMs) buckets.delete(key2);
          while (buckets.size >= maxEntries) buckets.delete(buckets.keys().next().value);
        }
        b = { start: nowMs, count: 0 };
        buckets.set(k, b);
      }
      b.count += 1;
      if (b.count > lim)
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.start + windowMs - nowMs) / 1000)) };
      return { ok: true, retryAfterSec: 0 };
    },
    size: () => buckets.size,
    reset: () => buckets.clear(),
  };
}
const rateLimiter = createRateLimiter();
// Test-only: module state would otherwise leak counts between handler tests.
export const resetRateLimitsForTests = () => rateLimiter.reset();
function rateLimitFromEnv(env, name, fallback, projectId) {
  // Overrides exist for staging load tests only; production always uses the
  // defaults even if the vars are set there by mistake.
  if (projectId !== 'dawaya-staging-962ea') return fallback;
  const raw = String(env?.[name] ?? '').trim();
  if (!/^\d+$/.test(raw)) return fallback;
  const n = Number(raw);
  return n >= 1 ? Math.min(n, 10000) : fallback;
}
function enforceRateLimit(key, limit) {
  let verdict;
  try { verdict = rateLimiter.check(key, limit); } catch { return; } // fail-safe: never block on limiter bugs
  if (!verdict.ok) {
    const e = err('RATE_LIMITED', 429, 'طلبات كتير في وقت قصير، استنى شوية وجرب تاني. مفيش حاجة اتغيرت.');
    e.retryAfterSec = verdict.retryAfterSec;
    throw e;
  }
}
const err = (code, status, msg) => new AcceptError(code, status, msg);

/* ---------- Firestore REST value codec (generic, lossless for our schema) ---------- */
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

/* ---------- request validation: decisions only, nothing else trusted ---------- */
export function validateAcceptBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  for (const k of Object.keys(body)) {
    if (!['mode', 'decisions', 'expectedItems', 'customDecisions'].includes(k))
      throw err('INVALID_INPUT', 400, `حقل غير مسموح في طلب القبول: ${k}`);
  }
  // Pharmacy-app payloads send per-line decisions without mode: decisions
  // present means partial semantics (unavailable/alternative lines must
  // NOT be forced available). No decisions + no mode = full accept.
  const mode = body.mode === undefined
    ? (Array.isArray(body.decisions) && body.decisions.length ? 'partial' : 'full')
    : body.mode;
  if (!['full', 'partial'].includes(mode)) throw err('INVALID_INPUT', 400, 'وضع قبول غير صالح.');
  let decisions;
  if (body.decisions !== undefined) {
    if (!Array.isArray(body.decisions) || body.decisions.length > MAX_LINES)
      throw err('INVALID_INPUT', 400, 'قرارات الأصناف غير صالحة.');
    decisions = body.decisions.map((d) => {
      if (!d || typeof d !== 'object') throw err('INVALID_INPUT', 400, 'قرار صنف غير صالح.');
      // Decisions carry identity + availability only. Prices/quantities in
      // a decision are tampering and reject the whole request.
      for (const k of Object.keys(d))
        if (!['medId', 'availability', 'alternativeMedId', 'alternativeName'].includes(k))
          throw err('INVALID_INPUT', 400, `حقل غير مسموح في قرار الصنف: ${k}`);
      if (!['available', 'unavailable', 'alternative'].includes(d.availability))
        throw err('INVALID_INPUT', 400, 'توفر صنف غير صالح.');
      const medId = d.medId === undefined ? undefined : String(d.medId).trim();
      if (medId !== undefined && (!medId || medId.length > 200))
        throw err('INVALID_INPUT', 400, 'قرار صنف غير صالح.');
      const alternativeMedId = d.alternativeMedId === undefined ? undefined : String(d.alternativeMedId).trim();
      if (alternativeMedId !== undefined && (!alternativeMedId || alternativeMedId.length > 200))
        throw err('INVALID_INPUT', 400, 'بديل غير صالح.');
      if (d.availability === 'alternative' && !alternativeMedId)
        throw err('ALTERNATIVE_MED_ID_REQUIRED', 400, 'البديل لازم يختار من الموسوعة (alternativeMedId)، الاسم الحر لوحده ما ينفعش.');
      const alt = d.alternativeName === undefined ? undefined : String(d.alternativeName).trim().slice(0, 120);
      return {
        ...(medId ? { medId } : {}),
        availability: d.availability,
        ...(d.availability === 'alternative' ? { alternativeMedId } : {}),
        ...(alt ? { alternativeName: alt } : {}),
      };
    });
  }
  let customDecisions;
  if (body.customDecisions !== undefined) {
    if (!Array.isArray(body.customDecisions) || body.customDecisions.length > 10)
      throw err('INVALID_INPUT', 400, 'قرارات البنود الخاصة غير صالحة.');
    const seenCustom = new Set();
    customDecisions = body.customDecisions.map((d) => {
      if (!d || typeof d !== 'object' || Array.isArray(d)) throw err('INVALID_INPUT', 400, 'قرار بند خاص غير صالح.');
      for (const k of Object.keys(d))
        if (!['customId', 'availability', 'unitPrice'].includes(k))
          throw err('INVALID_INPUT', 400, `حقل غير مسموح في قرار البند الخاص: ${k}`);
      const customId = String(d.customId || '').trim();
      if (!customId || customId.length > 60 || seenCustom.has(customId))
        throw err('INVALID_INPUT', 400, 'قرار بند خاص غير صالح.');
      seenCustom.add(customId);
      if (!['available', 'unavailable'].includes(d.availability))
        throw err('INVALID_INPUT', 400, 'توفر بند خاص غير صالح.');
      if (d.availability === 'unavailable') {
        if (d.unitPrice !== undefined)
          throw err('INVALID_INPUT', 400, 'البند الخاص المرفوض ما يتحطش له سعر.');
        return { customId, availability: 'unavailable' };
      }
      const unitPrice = Number(d.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 50000)
        throw err('CUSTOM_PRICE_INVALID', 422, 'سعر البند الخاص لازم يكون أكبر من صفر ولحد 50000 ج.م.');
      return { customId, availability: 'available', unitPrice: Math.round(unitPrice * 100) / 100 };
    });
  }
  let expectedItems;
  if (body.expectedItems !== undefined) {
    if (!Array.isArray(body.expectedItems) || body.expectedItems.length > MAX_LINES)
      throw err('INVALID_INPUT', 400, 'بنود متوقعة غير صالحة.');
    // Comparison only — never used as the quantities to deduct.
    expectedItems = body.expectedItems.map((e) => ({
      medId: String(e?.medId || ''), unit: String(e?.unit || 'box'), qty: Number(e?.qty),
    }));
  }
  return { mode, decisions, expectedItems, ...(customDecisions ? { customDecisions } : {}) };
}

/* ---------- pure acceptance planner (1–60 lines) ---------- */
const UNIT_LABEL = { box: 'علبة', strip: 'شريط', tablet: 'حباية' };
const ACCEPTED = ['ready', 'partial_ready', 'awaiting_customer', 'picked_up', 'delivered'];
const round2 = (n) => Math.round(n * 100) / 100;
const round3 = (n) => Math.round(n * 1000) / 1000;
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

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
/**
 * Pricing flags from commerceConfig/global, sanitized. Defaults are the
 * client's createInitialCommerceState() values, used when the doc/field is
 * absent — exactly what every client computes in that case.
 */
export function resolvePricingConfig(configData) {
  const flags = isMap(configData?.featureFlags) ? configData.featureFlags : {};
  const cap = Number(configData?.maxMarkupCapPct);
  return {
    unified: flags.unifiedPharmacyPrices === true,
    retailMarkupEnabled: flags.retailMarkupEnabled !== false,
    autoRoundCashEnabled: flags.autoRoundCashEnabled !== false,
    maxMarkupCapPct: Number.isFinite(cap) && cap >= 0 ? Math.min(cap, 1000) : 15,
  };
}
/**
 * Server price from trusted public unitRules. With `pricing` (the handler
 * always passes it, from commerceConfig/global) this mirrors the client's
 * computeUnitPricing: loose markup only when retailMarkupEnabled AND the
 * pharmacy's allowLooseMarkup, capped at maxMarkupCapPct over boxPrice,
 * strip/tablet rounded up to the nearest 0.5 EGP when autoRoundCashEnabled.
 * Without `pricing` (legacy unit-test callers) the pre-3.6 behaviour is
 * kept byte-for-byte. Unified pricing prices from the server-loaded
 * catalogue map (pricing.cataloguePrices); missing price returns null.
 * One deliberate deviation from the client: a rule with no usable boxPrice
 * falls back to the stored quote (then 50, the client's own fallback)
 * instead of the client's max(1, ...) 1-EGP price.
 */
export function serverUnitPrice(rule, unit, quoted, pricing, allowLooseMarkup, cataloguePrice) {
  if (pricing?.unified) {
    // Catalogue box price only; markup is inactive under unified (client parity).
    const box = Number(cataloguePrice);
    if (!(box > 0)) return null; // caller rejects: price unavailable
    if (unit === 'box') return round2(box);
    const { strips, totalTabs } = conversion(rule);
    const raw = unit === 'strip' ? box / strips : box / totalTabs;
    return pricing.autoRoundCashEnabled ? Math.ceil(raw * 2) / 2 : round2(raw);
  }
  const boxPrice = Number(rule?.boxPrice);
  if (!pricing) {
    if (!(boxPrice > 0)) return Number(quoted) || 0;
    const { strips, totalTabs } = conversion(rule);
    const looseBase = Math.max(boxPrice, Number(rule?.looseBoxBase) || boxPrice);
    if (unit === 'box') return round2(boxPrice);
    if (unit === 'strip') return round2(looseBase / strips);
    return round2(looseBase / totalTabs);
  }
  const box = boxPrice > 0 ? boxPrice : (Number(quoted) > 0 ? Number(quoted) : 50);
  if (unit === 'box') return round2(box);
  const { strips, totalTabs } = conversion(rule);
  const markupActive = pricing.retailMarkupEnabled && allowLooseMarkup === true;
  const maxAllowedBase = Math.round(box * (1 + pricing.maxMarkupCapPct / 100));
  const effectiveLooseBase = markupActive
    ? Math.min(maxAllowedBase, Math.max(box, Number(rule?.looseBoxBase) || box))
    : box;
  const raw = unit === 'strip' ? effectiveLooseBase / strips : effectiveLooseBase / totalTabs;
  return pricing.autoRoundCashEnabled ? Math.ceil(raw * 2) / 2 : round2(raw);
}

export function planTrustedAcceptance({ order, privateData, publicPharmacy, mode, decisions, expectedItems, customDecisions, assistantEnabled = false, now, pricing, catalogue, actorUid, actorRole, requireInventory = false }) {
  if (!order) throw err('ORDER_NOT_FOUND', 404, 'الطلب ده مش موجود.');
  // Unified pricing needs the server-loaded catalogue; without it fail
  // closed rather than silently repricing at the pharmacy's own price.
  if (pricing?.unified && !isMap(pricing.cataloguePrices))
    throw err('PRICING_CATALOGUE_UNAVAILABLE', 503, 'السعر الموحّد مفعّل، وأسعار الموسوعة مش متاحة على الخادم دلوقتي. الطلب ما اتقبلش ومفيش حاجة اتخصمت.');
  const pharmacyId = String(order.pharmacyId || '');
  if (!pharmacyId) throw err('ORDER_NO_PHARMACY', 422, 'الطلب ده مش مربوط بصيدلية.');
  const status = String(order.status || 'pending');
  if (ACCEPTED.includes(status))
    return { noop: true, remoteStatus: status, orderPatch: {}, inventoryEntries: {}, stockLedger: null, stockMovements: [], accountingLines: [], unitRulesMirror: null, message: 'الطلب ده اتقبل قبل كده، ومفيش خصم تاني حصل.' };
  if (!['pending', 'seen'].includes(status))
    throw err('INVALID_TRANSITION', 409, `ما ينفعش تقبل طلب حالته «${status}».`);
  // Fake-order policy: a pending order past its response window has
  // expired (lazy expiry; legacy orders without expiresAt are exempt).
  if (Number(order.expiresAt) > 0 && Number(now) > Number(order.expiresAt))
    throw err('ORDER_EXPIRED', 409, 'الطلب ده انتهى عشان ما اتردش عليه في معاد الرد، فما ينفعش يتقبل. العميل يقدر يعمل طلب جديد.');
  // Rx/controlled lines are flagged by the trusted creation endpoint.
  // Acceptance (dispensing) is refused until the assigned pharmacy has
  // stamped a prescription review through the trusted endpoint.
  if ((order.prescriptionReviewRequired === true
      || (Array.isArray(order.items) && order.items.some((it) => it?.rxRequired === true)))
      && !order.prescriptionVerifiedAt)
    throw err('RX_REVIEW_REQUIRED', 409, 'الطلب فيه أصناف محتاجة روشتة. راجع الروشتة وسجّل مراجعتها الأول، فالطلب ما اتقبلش ومفيش حاجة اتخصمت.');
  const items = Array.isArray(order.items) ? order.items : [];
  const customItems = Array.isArray(order.customItems) ? order.customItems : [];
  if (!items.length && !customItems.length) throw err('EMPTY_ORDER', 422, 'الطلب ده مفيهوش أصناف.');
  if (items.length + customItems.length > MAX_LINES) throw err('TOO_MANY_LINES', 422, `الطلب فيه أكتر من ${MAX_LINES} بند، ما ينفعش يتقبل.`);
  // Custom lines: every one must be priced or rejected by the assigned
  // pharmacy before acceptance; a missing decision never defaults to
  // available/free, and the feature flag gates the whole path.
  let decidedCustom = [];
  if (customItems.length) {
    if (assistantEnabled !== true)
      throw err('ORDER_ASSISTANT_DISABLED', 403, 'مساعد الطلب لسه مش مفعّل، فالطلب ده ما اتقبلش ومفيش حاجة اتخصمت.');
    const byId = new Map((customDecisions || []).map((d) => [String(d.customId || ''), d]));
    if (byId.size !== customItems.length)
      throw err('CUSTOM_PRICING_REQUIRED', 422, 'فيه بنود خاصة لسه من غير تسعير أو اعتذار. سعّر كل بند خاص أو اعتذر عنه الأول، فالطلب ما اتقبلش.');
    decidedCustom = customItems.map((line) => {
      const d = byId.get(String(line?.customId || ''));
      const qty = Number(line?.qty);
      if (!d || !Number.isInteger(qty) || qty < 1 || qty > 20 || !String(line?.name || '').trim())
        throw err('CUSTOM_PRICING_REQUIRED', 422, 'فيه بند خاص بياناته مش سليمة أو لسه من غير تسعير، فالطلب ما اتقبلش.');
      return d.availability === 'available'
        ? { ...line, availability: 'available', unitPrice: d.unitPrice, pricingStatus: 'priced', pricedAt: now }
        : { ...line, availability: 'unavailable', unitPrice: null, pricingStatus: 'rejected', pricedAt: now };
    });
  } else if (customDecisions?.length) {
    throw err('INVALID_INPUT', 400, 'الطلب ده مفيهوش بنود خاصة، فقرارات البنود الخاصة مش صالحة.');
  }
  if (decisions && decisions.length !== items.length)
    throw err('ORDER_CHANGED', 409, 'قرارات الأصناف مش مطابقة لعدد بنود الطلب، حدّث وراجع الطلب.');
  if (expectedItems) {
    const changed = expectedItems.length !== items.length || items.some((it, i) =>
      String(it?.medId || '') !== expectedItems[i].medId ||
      String(it?.unit || 'box') !== expectedItems[i].unit ||
      Number(it?.qty) !== expectedItems[i].qty);
    if (changed) throw err('ORDER_CHANGED', 409, 'الطلب اتغير من ساعة ما فتحته، فما اتقبلش ومفيش حاجة اتخصمت.');
  }
  const unitRules = resolveRules(publicPharmacy?.unitRules, privateData?.unitRules);
  const decided = items.map((it, idx) => {
    const medId = String(it?.medId || '').trim();
    const qty = Number(it?.qty);
    const unit = String(it?.unit || 'box');
    if (!medId || medId.length > 200 || !['box', 'strip', 'tablet'].includes(unit) ||
        !Number.isFinite(qty) || qty <= 0 || qty > 100000)
      throw err('INVALID_LINE', 422, `بند الطلب «${String(it?.medName || medId || 'دواء')}» بياناته مش سليمة.`);
    const d = decisions?.[idx];
    if (d?.medId && String(d.medId) !== medId)
      throw err('ORDER_CHANGED', 409, 'قرارات الأصناف مش مطابقة لبنود الطلب، حدّث وراجع الطلب.');
    const availability = mode === 'full' ? 'available'
      : d ? d.availability
      : ['available', 'unavailable', 'alternative'].includes(String(it?.availability)) ? String(it.availability) : 'available';
    const unitPrice = serverUnitPrice(unitRules[medId], unit, it?.unitPrice, pricing, publicPharmacy?.allowLooseMarkup,
      pricing?.unified ? pricing.cataloguePrices[medId] : undefined);
    if (unitPrice === null && availability !== 'unavailable')
      throw err('PRICE_UNAVAILABLE', 422, `سعر «${String(it?.medName || medId)}» الموحّد غير متاح في الموسوعة، فالطلب ما اتقبلش. علّم الصنف غير متوفر أو راجع الإدارة.`);
    const next = { ...it, medId, qty, unit, availability, unitPrice: unitPrice ?? 0, deducted: false };
    delete next.alternative;
    if (availability === 'alternative') {
      const alternativeMedId = String(d?.alternativeMedId || '').trim();
      if (!alternativeMedId)
        throw err('ALTERNATIVE_MED_ID_REQUIRED', 400, 'البديل لازم يختار من الموسوعة (alternativeMedId)، الاسم الحر لوحده ما ينفعش.');
      if (!isMap(catalogue))
        throw err('CATALOGUE_UNAVAILABLE', 503, 'الموسوعة مش متاحة على الخادم دلوقتي عشان نتحقق من البديل، فالطلب ما اتقبلش ومفيش حاجة اتخصمت.');
      const entry = catalogue[alternativeMedId];
      if (!isMap(entry))
        throw err('ALTERNATIVE_NOT_FOUND', 422, 'البديل المختار مش موجود في الموسوعة، فالطلب ما اتقبلش.');
      const original = catalogue[medId];
      if (!isMap(original))
        throw err('ALTERNATIVE_ORIGINAL_UNKNOWN', 422, `الصنف الأصلي «${String(it?.medName || medId)}» مش موجود في الموسوعة، فمش قادرين نتحقق إن البديل مطابق. علّم الصنف غير متوفر بدل البديل.`);
      if (alternativeMedId === medId)
        throw err('ALTERNATIVE_SAME_MEDICINE', 422, 'البديل هو نفس الصنف الأصلي، فالطلب ما اتقبلش.');
      const match = alternativeMatch(original, entry);
      if (!match.ok) {
        const failed = [!match.checks.ingredient && 'المادة الفعالة', !match.checks.form && 'الشكل الدوائي',
          !match.checks.route && 'طريقة الاستعمال', !match.checks.strength && 'التركيز']
          .filter(Boolean).join(' و');
        throw err('ALTERNATIVE_MISMATCH', 422, `البديل «${String(entry.name || alternativeMedId)}» مش مطابق للأصلي في ${failed} (أو البيانات دي مش مسجلة في الموسوعة)، فالطلب ما اتقبلش. اختار بديل مطابق تمامًا أو علّم الصنف غير متوفر.`);
      }
      if (!(Number(entry.price) > 0) && !(Number(unitRules[alternativeMedId]?.boxPrice) > 0))
        throw err('PRICE_UNAVAILABLE', 422, `سعر البديل «${String(entry.name || alternativeMedId)}» غير متاح في الموسوعة، فالطلب ما اتقبلش.`);
      const altUnitPrice = serverUnitPrice(unitRules[alternativeMedId], unit, entry.price, pricing,
        publicPharmacy?.allowLooseMarkup, pricing?.unified ? entry.price : undefined);
      if (altUnitPrice === null || !(altUnitPrice >= 0))
        throw err('PRICE_UNAVAILABLE', 422, `سعر البديل «${String(entry.name || alternativeMedId)}» غير متاح في الموسوعة، فالطلب ما اتقبلش.`);
      next.alternative = {
        medId: alternativeMedId,
        name: String(entry.name || alternativeMedId).slice(0, 200),
        unitPrice: altUnitPrice, qty, unit, deducted: false,
        ingredient: String(entry.ingredient || ''), form: String(entry.form || ''),
        route: String(entry.route || ''), strength: String(entry.strength || ''),
      };
      next.alternativeName = next.alternative.name;
    } else {
      delete next.alternativeName;
    }
    return next;
  });
  const unavailable = decided.filter((i) => i.availability === 'unavailable');
  const customUnavailable = decidedCustom.filter((i) => i.availability === 'unavailable');
  const alternatives = decided.filter((i) => i.availability === 'alternative');
  // Only available lines deduct/charge now. Alternatives wait for the
  // customer's approval; their price rides in the provisional totals.
  const chargeable = decided.filter((i) => i.availability === 'available');
  // Any custom line forces patient approval of the final total, even a
  // full accept: the patient confirmed unpriced lines, not this price.
  const isPartial = decidedCustom.length > 0
    || (mode === 'partial' && (unavailable.length > 0 || alternatives.length > 0));
  let availableCharge = 0, alternativeCharge = 0, customCharge = 0;
  for (const it of decided) {
    if (it.availability === 'available') availableCharge += it.unitPrice * it.qty;
    else if (it.availability === 'alternative') alternativeCharge += it.alternative.unitPrice * it.alternative.qty;
  }
  for (const line of decidedCustom)
    if (line.availability === 'available') customCharge += line.unitPrice * line.qty;
  const charge = availableCharge + alternativeCharge + customCharge;
  const hasPriceShape = ['subtotal', 'discount', 'deliveryFee'].every((f) => typeof order[f] === 'number');
  const subtotal = round2(charge);
  const discount = hasPriceShape ? Math.min(Math.max(0, order.discount || 0), subtotal) : 0;
  const deliveryFee = hasPriceShape ? Math.max(0, order.deliveryFee || 0) : 0;
  const total = Math.max(0, round2(subtotal - discount + deliveryFee));

  const inventories = isMap(privateData?.inventories) ? privateData.inventories : {};
  const hasInventory = Object.keys(inventories).length > 0;
  const alreadyDeducted = order.deducted === true;
  // Staging-only inventory gate (ACCOUNTING_REQUIRE_INVENTORY=1 on the
  // staging project; the handler never enables it on production, so
  // production behaviour is unchanged): no uploaded inventory = the
  // catalogue order cannot be accepted and nothing is deducted.
  if (!alreadyDeducted) {
    const gate = inventoryGate({ inventories, chargeableLines: chargeable, requireInventory });
    if (gate) throw err(gate.code, gate.status, gate.message);
  }
  const inventoryEntries = {};
  const stockMovements = [];
  const costPerBoxByMed = new Map();
  let stockLedger = null, deductedNow = false, skipped = null;
  if (alreadyDeducted) skipped = 'already-deducted';
  else if (!chargeable.length) skipped = 'no-available-lines';
  else if (!hasInventory) skipped = 'no-inventory';
  else {
    const byMed = new Map();
    for (const it of chargeable) {
      const { totalTabs, tabsPerStrip } = conversion(unitRules[it.medId]);
      const tabs = it.unit === 'box' ? it.qty * totalTabs : it.unit === 'strip' ? it.qty * tabsPerStrip : it.qty;
      const found = byMed.get(it.medId) || { medName: String(it.medName || it.medId), neededTabs: 0, parts: [] };
      found.neededTabs += tabs; found.parts.push(`${it.qty} ${UNIT_LABEL[it.unit]}`);
      byMed.set(it.medId, found);
    }
    const ledger = [];
    for (const [medId, line] of byMed) {
      const label = line.parts.join(' + ');
      const existing = inventories[medId];
      const { totalTabs } = conversion(unitRules[medId]);
      if (!isMap(existing))
        throw err('INSUFFICIENT_STOCK', 409, `المخزون مش كافي: «${line.medName}» مش موجود في جرد صيدليتك أصلًا، والمطلوب ${label}. ما اتقبلش الطلب ومفيش حاجة اتخصمت.`);
      const appManaged = 'boxPrice' in existing || 'medName' in existing || 'barcode' in existing || 'rxOnly' in existing;
      const deltaBoxes = round3(line.neededTabs / totalTabs);
      let beforeBoxes, fefo = null;
      if (appManaged) {
        const boxes = Number(existing.warehouseBoxes ?? existing.qty ?? 0);
        if (!Number.isFinite(boxes) || boxes * totalTabs < line.neededTabs)
          throw err('INSUFFICIENT_STOCK', 409, `المخزون مش كافي: «${line.medName}» المتاح ${round3(Math.max(0, boxes || 0))} علبة والمطلوب ${label}. ما اتقبلش الطلب ومفيش حاجة اتخصمت.`);
        beforeBoxes = round3(boxes);
        const nextBoxes = round3(boxes - deltaBoxes);
        inventoryEntries[medId] = { ...existing, warehouseBoxes: nextBoxes, shelfUnits: nextBoxes, outOfStock: nextBoxes <= 0, lastSoldAt: now };
        const acct0 = normalizeAccountingFields(existing);
        if (acct0.batches.length) {
          fefo = allocateBatches(acct0.batches, deltaBoxes, new Date(now).toISOString().slice(0, 10));
          const tracked = acct0.batches.reduce((sum, b) => sum + b.qtyBoxes, 0);
          if (fefo.shortfall > 0 && tracked >= beforeBoxes - 0.001)
            throw err('INSUFFICIENT_STOCK', 409, `المخزون الصالح مش كافي: «${line.medName}» الباقي منتهي الصلاحية أو أقل من المطلوب ${label}. ما اتقبلش الطلب ومفيش حاجة اتخصمت.`);
          inventoryEntries[medId] = { ...inventoryEntries[medId], batches: fefo.batches };
        }
      } else {
        const shelf = Number(existing.shelfUnits || 0);
        if (!Number.isFinite(shelf) || shelf < line.neededTabs)
          throw err('INSUFFICIENT_STOCK', 409, `المخزون مش كافي: «${line.medName}» المتاح على الرف ${round3(Math.max(0, shelf || 0) / totalTabs)} علبة والمطلوب ${label}. ما اتقبلش الطلب ومفيش حاجة اتخصمت.`);
        beforeBoxes = round3(shelf / totalTabs);
        const nextShelf = shelf - line.neededTabs;
        inventoryEntries[medId] = { ...existing, shelfUnits: nextShelf, outOfStock: nextShelf <= 0 && Number(existing.warehouseBoxes || 0) <= 0, lastSoldAt: now };
      }
      const acct = normalizeAccountingFields(existing);
      const allocCost = fefo?.allocations?.length
        && fefo.allocations.every((a) => a.costPrice !== null)
        ? round2(fefo.allocations.reduce((sum, a) => sum + a.qtyBoxes * a.costPrice, 0)
            / Math.max(0.001, fefo.allocations.reduce((sum, a) => sum + a.qtyBoxes, 0)))
        : acct.costPrice;
      costPerBoxByMed.set(medId, allocCost);
      stockMovements.push({
        ...buildMovement({
          pharmacyId, medId, medName: line.medName, type: 'sale',
          deltaBoxes: -deltaBoxes, beforeBoxes,
          actorUid: actorUid || 'accept', actorRole: actorRole || '',
          reason: `خصم تلقائي — تجهيز طلب ${String(order.id || '')}`,
          source: 'order_accept', sourceId: String(order.id || ''),
          batchNo: fefo?.allocations?.[0]?.batchNo || acct.batchNo,
          expiryDate: fefo?.allocations?.[0]?.expiryDate || acct.expiryDate,
          costPrice: allocCost, at: now,
        }),
        ...(fefo?.allocations?.length ? { batchAllocations: fefo.allocations } : {}),
      });
      ledger.push({ id: `mv-srv-accept-${String(order.id || '')}-${medId}`, type: 'online', medName: line.medName, delta: `-${label}`, note: `خصم تلقائي — تجهيز طلب ${String(order.id || '')}`, time: 'الآن' });
    }
    deductedNow = true;
    const cloud = Array.isArray(privateData?.stockLedger) ? privateData.stockLedger : [];
    const freshIds = new Set(ledger.map((e) => e.id));
    stockLedger = [...ledger, ...cloud.filter((e) => !freshIds.has(e?.id))].slice(0, LEDGER_CAP);
  }
  // Sanitized conversion mirror, synced in the same commit.
  let unitRulesMirror = null;
  if (isMap(publicPharmacy?.unitRules)) {
    unitRulesMirror = {};
    for (const [medId, rule] of Object.entries(publicPharmacy.unitRules))
      if (isMap(rule) && Number(rule.stripsPerBox) >= 1 && Number(rule.tabsPerStrip) >= 1)
        unitRulesMirror[medId] = { stripsPerBox: Number(rule.stripsPerBox), tabsPerStrip: Number(rule.tabsPerStrip) };
  }
  for (const it of decided)
    it.deducted = it.availability === 'available' && (alreadyDeducted || deductedNow);
  const remoteStatus = isPartial ? 'awaiting_customer' : 'ready';
  const orderPatch = {
    items: decided,
    totalsProvisional: isPartial,
    provisionalTotal: isPartial ? total : null,
    availableSubtotal: round2(availableCharge),
    alternativeSubtotal: round2(alternativeCharge),
    ...(decidedCustom.length ? {
      customItems: decidedCustom, hasCustomItems: true,
      customSubtotal: round2(customCharge),
    } : {}),
    ...(hasPriceShape ? { subtotal, discount, deliveryFee, total } : {}),
    collectedCash: hasPriceShape ? total : isPartial ? Math.max(0, round2(charge)) : (order.collectedCash ?? null),
    status: remoteStatus,
    customerApproval: isPartial ? 'pending' : null,
    customerDecidedAt: null,
    deducted: alreadyDeducted || deductedNow,
    ...(deductedNow ? { stockDeductedAt: now, stockRestoreAppliedAt: null } : {}),
    ...(skipped && skipped !== 'already-deducted' ? { stockDeductionSkipped: skipped } : {}),
    locationRevealed: true,
    updatedAt: now,
  };
  // Cost snapshots go to the server-only accounting doc, never on the
  // order lines the patient reads.
  const accountingLines = [];
  decided.forEach((it, index) => {
    if (it.availability !== 'available' || !deductedNow) return;
    const costPerBox = costPerBoxByMed.get(it.medId);
    if (costPerBox === null || costPerBox === undefined) return;
    const { totalTabs, tabsPerStrip } = conversion(unitRules[it.medId]);
    const tabsPerUnit = it.unit === 'box' ? totalTabs : it.unit === 'strip' ? tabsPerStrip : 1;
    accountingLines.push({ index, medId: it.medId,
      costPriceSnapshot: round2(costPerBox * tabsPerUnit / totalTabs) });
  });
  return {
    noop: false, remoteStatus, orderPatch, inventoryEntries, stockLedger,
    stockMovements, accountingLines, unitRulesMirror,
    message: decidedCustom.length
      ? `تم تسعير البنود الخاصة${customUnavailable.length ? ' والاعتذار عن غير المتوفر منها' : ''} وتجهيز المتوفر من الكتالوج، والطلب مستني موافقة العميل على الإجمالي النهائي قبل الدفع. البنود الخاصة ما اتخصمتش من مخزون الكتالوج.`
      : skipped === 'no-inventory' ? 'اتقبل الطلب. لسه ما رفعتش جرد، فمفيش خصم مخزون حصل — أكّد التوفر بنفسك.'
      : isPartial ? 'تم تجهيز الأصناف المتوفرة وخصمها من المخزون، والطلب مستني موافقة العميل. البدائل المقترحة لسه ما اتخصمتش ولا اتحاسبت، وخصمها بيحصل بس لو العميل وافق.'
      : 'تمت الموافقة على الطلب وخصم المخزون.',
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
/** Optional revocation check; only when a web API key binding exists. */
async function checkNotRevoked(idToken, claims, env, fetchFn) {
  const apiKey = String(env.FIREBASE_WEB_API_KEY || '').trim();
  if (!apiKey) return; // documented limitation: exp (<=1h) still enforced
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

/* ---------- unified catalogue prices (trusted server sources) ---------- */
let catalogueCache = { at: 0, prices: null, entries: null, origin: '', overlayKey: '', finalPrices: null, finalEntries: null };
const catalogueInFlight = new Map(); // origin -> promise
const catalogueShardCache = new Map();
const catalogueShardInFlight = new Map();
export function parseCatalogueIndex(items) {
  const out = {};
  if (!Array.isArray(items)) return out;
  for (const m of items) {
    const id = String(m?.i || ''); const price = Number(m?.p);
    if (id && price > 0) out[id] = price;
  }
  return out;
}
/** Full catalogue entries for alternative/order validation: name/ingredient/price/form/route/strength/category. */
export function parseCatalogueEntries(items) {
  const out = {};
  if (!Array.isArray(items)) return out;
  for (const m of items) {
    const id = String(m?.i || '');
    if (!id) continue;
    const price = Number(m?.p);
    out[id] = {
      name: String(m?.a || m?.n || id),
      ingredient: String(m?.g || ''),
      price: price > 0 ? price : null,
      form: String(m?.f || ''),
      route: String(m?.r || ''),
      strength: String(m?.s || ''),
      category: String(m?.k || ''),
    };
  }
  return out;
}
export function applyPriceOverrides(prices, overrides) {
  const out = { ...prices };
  if (isMap(overrides))
    for (const [key, entry] of Object.entries(overrides)) {
      const price = Number(entry?.p);
      if (price > 0) out[String(key)] = price;
    }
  return out;
}
export function catalogueShardBucket(id) {
  const m = /^eg-(\d+)$/.exec(String(id || ''));
  return m ? String(Math.floor((Number(m[1]) - 1) / 100)) : null;
}
async function loadCatalogueShards(context, fetchFn, origin, neededIds) {
  const ids = [...new Set((neededIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length || ids.some((id) => catalogueShardBucket(id) === null)) return null;
  const buckets = [...new Set(ids.map(catalogueShardBucket))];
  const shardMaps = await Promise.all(buckets.map(async (bucket) => {
    const key = `${origin}:${bucket}`;
    const cached = catalogueShardCache.get(key);
    if (cached && Date.now() - cached.at < 3600e3) return cached.entries;
    let p = catalogueShardInFlight.get(key);
    if (!p) {
      p = (async () => {
        const assetUrl = `${origin}/data/server-catalogue/id-${bucket}.json`;
        let resp = null;
        try { resp = context.env?.ASSETS?.fetch ? await context.env.ASSETS.fetch(assetUrl) : await fetchFn(assetUrl); } catch { resp = null; }
        if (!resp?.ok) return null;
        const data = await resp.json().catch(() => null);
        if (!isMap(data)) return null;
        const entries = {};
        for (const [id, row] of Object.entries(data)) {
          if (!Array.isArray(row)) continue;
          const price = Number(row[2]);
          entries[id] = { name: String(row[0] || id), ingredient: String(row[1] || ''),
            price: price > 0 ? price : null, form: String(row[3] || ''),
            route: String(row[4] || ''), strength: String(row[5] || ''),
            category: String(row[6] || '') };
        }
        if (catalogueShardCache.size >= 512) catalogueShardCache.clear();
        catalogueShardCache.set(key, { at: Date.now(), entries });
        return entries;
      })();
      if (catalogueShardInFlight.size < 256) catalogueShardInFlight.set(key, p);
    }
    try { return await p; }
    finally { if (catalogueShardInFlight.get(key) === p) catalogueShardInFlight.delete(key); }
  }));
  if (shardMaps.some((m) => !m)) return null;
  const entries = {};
  for (const map of shardMaps) for (const id of ids) if (map[id]) entries[id] = map[id];
  const prices = {};
  for (const [id, entry] of Object.entries(entries)) if (entry.price > 0) prices[id] = entry.price;
  return { prices, entries };
}
let overrideCache = { at: 0, doc: null, project: '' };
/** Price overrides: 30s isolate cache, single-flight per project. */
async function loadPriceOverrides(project, fsGet) {
  if (overrideCache.project === project && Date.now() - overrideCache.at < 30000)
    return overrideCache.doc;
  let p = overrideInFlight.get(project);
  if (!p) {
    p = (async () => {
      const doc = await fsGet('medicines/dawaya-live-price-overrides').catch(() => null);
      overrideCache = { at: Date.now(), doc, project };
      return doc;
    })();
    overrideInFlight.set(project, p);
  }
  try { return await p; } finally { if (overrideInFlight.get(project) === p) overrideInFlight.delete(project); }
}
/** Full catalogue index: 1h cache, single-flight per origin. */
async function loadFullCatalogue(context, fetchFn, origin) {
  if (catalogueCache.prices && catalogueCache.origin === origin && Date.now() - catalogueCache.at < 3600e3)
    return { prices: catalogueCache.prices, entries: catalogueCache.entries };
  let p = catalogueInFlight.get(origin);
  if (!p) {
    p = (async () => {
      const assetUrl = `${origin}/data/dawaya_medicines_search_index.json`;
      let resp = null;
      try { resp = context.env?.ASSETS?.fetch ? await context.env.ASSETS.fetch(assetUrl) : await fetchFn(assetUrl); } catch { resp = null; }
      if (!resp?.ok) throw err('PRICING_CATALOGUE_UNAVAILABLE', 503, 'السعر الموحّد مفعّل، وأسعار الموسوعة مش متاحة على الخادم دلوقتي. الطلب ما اتقبلش ومفيش حاجة اتخصمت.');
      const index = await resp.json().catch(() => null);
      const prices = parseCatalogueIndex(index); const entries = parseCatalogueEntries(index);
      if (!Object.keys(prices).length) throw err('PRICING_CATALOGUE_UNAVAILABLE', 503, 'السعر الموحّد مفعّل، وأسعار الموسوعة مش متاحة على الخادم دلوقتي. الطلب ما اتقبلش ومفيش حاجة اتخصمت.');
      catalogueCache = { at: Date.now(), prices, entries, origin, overlayKey: '', finalPrices: null, finalEntries: null };
      return { prices, entries };
    })();
    catalogueInFlight.set(origin, p);
  }
  try { return await p; } finally { if (catalogueInFlight.get(origin) === p) catalogueInFlight.delete(origin); }
}
export async function loadCatalogue(context, fetchFn, fsGet, neededIds = null) {
  const origin = new URL(context.request.url).origin;
  const project = String(context.env?.FIREBASE_PROJECT_ID || '');
  // Overrides and catalogue shards/index load in parallel; neither
  // depends on the other until the overlay is applied.
  const overrideP = loadPriceOverrides(project, fsGet);
  overrideP.catch(() => {});
  if (Array.isArray(neededIds) && neededIds.length) {
    const [overrideDoc, sharded] = await Promise.all([
      overrideP, loadCatalogueShards(context, fetchFn, origin, neededIds),
    ]);
    const overrides = overrideDoc ? decodeFields(overrideDoc.fields).priceOverrides : null;
    if (sharded) {
      const prices = applyPriceOverrides(sharded.prices, overrides);
      const entries = { ...sharded.entries };
      for (const [id, price] of Object.entries(prices)) if (entries[id]) entries[id] = { ...entries[id], price };
      return { prices, entries };
    }
    const base = await loadFullCatalogue(context, fetchFn, origin);
    return overlayCatalogue(origin, base, overrideDoc, overrides);
  }
  const [overrideDoc, base] = await Promise.all([
    overrideP, loadFullCatalogue(context, fetchFn, origin),
  ]);
  const overrides = overrideDoc ? decodeFields(overrideDoc.fields).priceOverrides : null;
  return overlayCatalogue(origin, base, overrideDoc, overrides);
}
function overlayCatalogue(origin, base, overrideDoc, overrides) {
  const overlayKey = overrideDoc ? String(overrideDoc.updateTime || JSON.stringify(overrideDoc.fields || {})) : '';
  if (catalogueCache.origin === origin && catalogueCache.finalPrices
      && catalogueCache.overlayKey === overlayKey)
    return { prices: catalogueCache.finalPrices, entries: catalogueCache.finalEntries };
  const finalPrices = applyPriceOverrides(base.prices, overrides);
  const finalEntries = { ...(base.entries || {}) };
  for (const [id, price] of Object.entries(finalPrices)) if (finalEntries[id]) finalEntries[id] = { ...finalEntries[id], price };
  if (catalogueCache.origin === origin)
    catalogueCache = { ...catalogueCache, overlayKey, finalPrices, finalEntries };
  return { prices: finalPrices, entries: finalEntries };
}
export const resetCatalogueCacheForTests = () => {
  overrideCache = { at: 0, doc: null, project: '' }; overrideInFlight.clear();
  configCache = { at: 0, doc: null, project: '' }; configInFlight.clear();
  pharmacyCache.clear(); pharmacyInFlight.clear();
  catalogueCache = { at: 0, prices: null, entries: null, origin: '', overlayKey: '', finalPrices: null, finalEntries: null };
  catalogueInFlight.clear(); catalogueShardCache.clear(); catalogueShardInFlight.clear();
};

/* ---------- service account / Firestore REST ---------- */
function pemBytes(pem) {
  const bin = atob(String(pem || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}
async function googleAccessToken(sa, fetchFn) {
  const nowSec = Math.floor(Date.now() / 1000);
  const cacheKey = `${sa.project_id}:${sa.client_email}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.expiresAt - 60 > nowSec) return hit.token;
  // Single-flight per service account (never shared across accounts).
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
  if (!resp.ok) throw err('ACCEPT_UNAVAILABLE', 503, 'خدمة قبول الطلبات مش متاحة دلوقتي.');
  const data = await resp.json();
  if (!data?.access_token) throw err('ACCEPT_UNAVAILABLE', 503, 'خدمة قبول الطلبات مش متاحة دلوقتي.');
  if (tokenCache.size >= 4) tokenCache.clear(); // two allow-listed projects at most
  tokenCache.set(cacheKey, { token: data.access_token, expiresAt: nowSec + Number(data.expires_in || 3600) });
  return data.access_token;
}

/* ---------- HTTP ---------- */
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
  // Exact allow-list only; a disallowed Origin gets no ACAO header, so the
  // browser blocks the read instead of us vouching for a default origin.
  if (isAllowedOrigin(origin, env)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
const reply = (body, status, headers) => new Response(JSON.stringify(body), { status, headers });
export const onRequestOptions = ({ request, env }) => new Response(null, { status: 204, headers: cors(request, env) });

let configCache = { at: 0, doc: null, project: '' };
/** commerceConfig/global: 10s isolate cache, single-flight per project.
 * Pricing flags only here; a read failure throws 503 (fail closed) and
 * is never cached. */
async function loadConfig(projectId, fsGet) {
  if (configCache.project === projectId && Date.now() - configCache.at < 10000)
    return configCache.doc;
  let p = configInFlight.get(projectId);
  if (!p) {
    p = (async () => {
      const doc = await fsGet('commerceConfig/global');
      configCache = { at: Date.now(), doc, project: projectId };
      return doc;
    })();
    configInFlight.set(projectId, p);
  }
  try { return await p; } finally { if (configInFlight.get(projectId) === p) configInFlight.delete(projectId); }
}
/** Public pharmacy doc: 30s cache, single-flight. unitRules /
 * allowLooseMarkup only — authorization and private inventory are
 * always read fresh. A missing doc is not cached. */
async function loadPublicPharmacy(projectId, pharmacyId, fsGet) {
  const key = `${projectId}:${pharmacyId}`;
  const hit = pharmacyCache.get(key);
  if (hit && Date.now() - hit.at < 30000) return hit.doc;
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
export async function handleAccept(context, fetchFn = fetch) {
  const { request, env = {}, params = {} } = context;
  const headers = cors(request, env);
  let revokedP = null;
  try {
    const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
    if (!ALLOWED_PROJECTS.has(projectId))
      throw err('ACCEPT_NOT_CONFIGURED', 503, 'خدمة قبول الطلبات لسه مش مهيأة.');
    let sa;
    try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
    if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
      throw err('ACCEPT_NOT_CONFIGURED', 503, 'خدمة قبول الطلبات لسه مش مهيأة.');
    // Pre-auth IP limit: blunts token-spraying / JWKS hammering from one
    // source. CF-Connecting-IP is set by Cloudflare; XFF is only a fallback
    // for non-Cloudflare test rigs and is never trusted for authorization.
    const clientIp = request.headers.get('CF-Connecting-IP')
      || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'unknown';
    enforceRateLimit(`ip:${clientIp}`, rateLimitFromEnv(env, 'ACCEPT_RATE_LIMIT_IP_PER_MIN', 600, projectId));
    const orderId = String(params.orderId || '').trim();
    if (!orderId || orderId.length > 200 || orderId.includes('/'))
      throw err('INVALID_INPUT', 400, 'رقم طلب غير صالح.');
    const auth = request.headers.get('Authorization') || '';
    const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
    let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
    const input = validateAcceptBody(body);
    const claims = await verifyIdToken(idToken, projectId, fetchFn);
    if (!claims) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
    enforceRateLimit(`uid:${claims.uid}`, rateLimitFromEnv(env, 'ACCEPT_RATE_LIMIT_UID_PER_MIN', 30, projectId));
    // Revocation runs in parallel with the Google token, config, order,
    // catalogue and authorization reads; it is awaited before any noop
    // response or commit, and the catch gives its 401 precedence over
    // any other error — same security, one less serial round-trip.
    revokedP = checkNotRevoked(idToken, claims, env, fetchFn);
    revokedP.catch(() => {});
    const accessTokenP = googleAccessToken(sa, fetchFn);
    accessTokenP.catch(() => {});
    const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    const fsGet = async (path) => {
      const accessToken = await accessTokenP; // token errors never enter the retry loop
      for (let attempt = 0; attempt < 4; attempt++) {
        let resp;
        try { resp = await fetchFn(`${base}/${path}`, { headers: { Authorization: `Bearer ${accessToken}` } }); }
        catch { if (attempt === 3) break; await sleep(retryDelayMs(attempt)); continue; }
        if (resp.status === 404) return null;
        if (resp.ok) return resp.json();
        if (![429, 500, 502, 503, 504].includes(resp.status) || attempt === 3) break;
        await sleep(retryDelayMs(attempt));
      }
      throw err('ACCEPT_UNAVAILABLE', 503, 'خدمة قبول الطلبات مش متاحة دلوقتي.');
    };
    const fsBatchGet = async (paths) => {
      // One HTTP round-trip for independent docs; falls back to parallel gets.
      const accessToken = await accessTokenP;
      try {
        const documents = paths.map((path) => `${base.replace('https://firestore.googleapis.com/v1/', '')}/${path}`);
        for (let attempt = 0; attempt < 4; attempt++) {
          const resp = await fetchFn(`${base}:batchGet`, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ documents }) });
          if (resp.ok) {
            const rows = await resp.json();
            const byName = new Map((Array.isArray(rows) ? rows : []).map((r) => [r.found?.name || r.missing, r.found || null]));
            return documents.map((name) => byName.get(name) || null);
          }
          if (![429, 500, 502, 503, 504].includes(resp.status) || attempt === 3) break;
          await sleep(retryDelayMs(attempt));
        }
      } catch {}
      return Promise.all(paths.map((path) => fsGet(path)));
    };
    // Trusted pricing flags (10s single-flight cache), the order and the
    // caller's role doc all load in parallel. Missing config doc ->
    // client code defaults (see header). A config read failure throws
    // 503 via fsGet: fail closed, never guess pricing. The role doc is
    // read fresh per request, never cached.
    const roleP = fsGet(`roles/${encodeURIComponent(claims.uid)}`);
    roleP.catch(() => {});
    const [configDoc, firstOrderDoc] = await Promise.all([
      loadConfig(projectId, fsGet),
      fsGet(`commerceOrders/${encodeURIComponent(orderId)}`),
    ]);
    const pricing = resolvePricingConfig(configDoc ? decodeFields(configDoc.fields) : null);
    let catalogue = null;
    const needsCatalogue = pricing.unified
      || (input.decisions || []).some((d) => d.availability === 'alternative');
    // Catalogue loads while authorization/stock reads run below; awaited
    // before the authorization verdict is returned (error precedence
    // unchanged) and before planning.
    let catalogueP = null;
    if (needsCatalogue) {
      const firstOrder = firstOrderDoc ? decodeFields(firstOrderDoc.fields) : {};
      const neededIds = [...(Array.isArray(firstOrder.items) ? firstOrder.items.map((it) => it?.medId) : []),
        ...(input.decisions || []).map((d) => d?.alternativeMedId)];
      catalogueP = loadCatalogue(context, fetchFn, fsGet, neededIds);
      catalogueP.catch(() => {});
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const orderDoc = attempt === 0 ? firstOrderDoc : await fsGet(`commerceOrders/${encodeURIComponent(orderId)}`);
      if (!orderDoc) throw err('FORBIDDEN', 403, 'مش مسموح تقبل الطلب ده.');
      const order = { id: orderId, ...decodeFields(orderDoc.fields) };
      const pharmacyId = String(order.pharmacyId || '');
      if (!pharmacyId) throw err('FORBIDDEN', 403, 'مش مسموح تقبل الطلب ده.');
      // Private inventory (fresh, updateTime-preconditioned) and the
      // cached public doc load while authorization runs; nothing is
      // returned or committed until authorization + revocation pass.
      const stockP = Promise.all([
        fsGet(`commercePharmacyPrivate/${encodeURIComponent(pharmacyId)}`),
        loadPublicPharmacy(projectId, pharmacyId, fsGet),
      ]);
      stockP.catch(() => {});
      // Authorization from trusted data only. Admin/owner role alone: denied.
      const roleDoc = await roleP;
      const role = decodeFields(roleDoc?.fields);
      const revoked = role.active === false;
      let authorized = !revoked
        && DECIDE_ROLES.has(String(role.role || ''))
        && String(role.pharmacyId || '') === pharmacyId;
      let actorRole = authorized ? String(role.role || '') : '';
      if (!authorized && !revoked) {
        const ownerDocs = await fsBatchGet([`pharmacies/${encodeURIComponent(pharmacyId)}`, `partners/${encodeURIComponent(pharmacyId)}`]);
        authorized = ownerDocs.some((d) => String(decodeFields(d?.fields).ownerUid || '') === claims.uid);
        if (authorized) actorRole = 'pharmacy_owner';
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
            && DECIDE_ROLES.has(String(staff.role || ''))
            && String(staff.pharmacyId || '') === pharmacyId
            && (!staff.uid || String(staff.uid) === claims.uid);
          if (authorized) actorRole = String(staff.role || '');
        }
      if (catalogueP && !catalogue) {
        const loaded = await catalogueP;
        pricing.cataloguePrices = loaded.prices;
        catalogue = loaded.entries;
      }
      if (!authorized) throw err('FORBIDDEN', 403, 'مش مسموح تقبل طلبات الصيدلية دي.');
      const [privateDoc, publicDoc] = await stockP;
      const now = Date.now();
      const plan = planTrustedAcceptance({
        order, privateData: privateDoc ? decodeFields(privateDoc.fields) : null,
        publicPharmacy: publicDoc ? decodeFields(publicDoc.fields) : null,
        ...input, now, pricing, catalogue,
        assistantEnabled: String(env.ORDER_ASSISTANT_ENABLED || '') === 'true',
        actorUid: claims.uid, actorRole,
        // Inventory gate is staging-only by construction: even if the
        // flag were set on production by mistake it cannot activate.
        requireInventory: projectId === 'dawaya-staging-962ea'
          && String(env.ACCOUNTING_REQUIRE_INVENTORY || '') === '1',
      });
      if (plan.noop) {
        await revokedP; // a revoked session learns nothing, not even a noop
        return reply({ ok: true, already: true, status: plan.remoteStatus, message: plan.message }, 200, headers);
      }
      const writes = [{
        update: { name: orderDoc.name, fields: encodeFields(plan.orderPatch) },
        updateMask: { fieldPaths: Object.keys(plan.orderPatch) },
        currentDocument: { updateTime: orderDoc.updateTime },
      }];
      const medIds = Object.keys(plan.inventoryEntries);
      if (medIds.length || plan.stockLedger || plan.unitRulesMirror) {
        if (!privateDoc) throw err('ACCEPT_UNAVAILABLE', 503, 'بيانات مخزون الصيدلية مش متاحة، الطلب ما اتقبلش.');
        // Nested field paths: rewrite only the touched inventory
        // entries, not the pharmacy's whole inventories map (write
        // size grew with catalogue size and amplified contention).
        const patch = { updatedAt: now };
        if (plan.stockLedger) patch.stockLedger = plan.stockLedger;
        if (plan.unitRulesMirror) patch.unitRules = plan.unitRulesMirror;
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
      for (const movement of plan.stockMovements || [])
        writes.push(movementWrite(movement, projectId, encodeFields));
      if ((plan.accountingLines || []).length) {
        const acctPath = `commerceOrderAccounting/${encodeURIComponent(orderId)}`;
        const acctRaw = await fsGet(acctPath);
        const acct = acctRaw ? decodeFields(acctRaw.fields) : null;
        const acctDoc = {
          pharmacyId, orderId,
          lines: mergeAccountingLines(acct?.lines, plan.accountingLines),
          ...(acct?.salesApplied ? { salesApplied: acct.salesApplied } : {}),
          updatedAt: now,
        };
        writes.push({
          update: {
            name: `projects/${projectId}/databases/(default)/documents/${acctPath}`,
            fields: encodeFields(acctDoc),
          },
          updateMask: { fieldPaths: Object.keys(acctDoc) },
          ...(acctRaw ? { currentDocument: { updateTime: acctRaw.updateTime } }
            : { currentDocument: { exists: false } }),
        });
      }
      await revokedP; // revocation gate: nothing commits for a revoked session
      const accessToken = await accessTokenP;
      const commit = await fetchFn(`${base}:commit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes }),
      });
      if (commit.ok) return reply({ ok: true, status: plan.remoteStatus, message: plan.message }, 200, headers);
      if (![400, 409, 429, 500, 502, 503, 504].includes(commit.status))
        throw err('ACCEPT_UNAVAILABLE', 503, 'خدمة قبول الطلبات مش متاحة دلوقتي، ومفيش حاجة اتغيرت.');
      if (attempt < 5) await sleep(retryDelayMs(attempt));
      // Conflict: someone else wrote first. Re-read and replan; the next
      // pass sees accepted/insufficient state and answers accordingly.
    }
    throw err('CONFLICT', 409, 'الطلب أو المخزون اتغير أثناء القبول، حدّث الصفحة وجرب تاني. مفيش خصم مكرر حصل.');
  } catch (e) {
    // A revoked/disabled session gets its 401 even when another check
    // failed first while the revocation lookup was still in flight.
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof AcceptError) {
      const h = e.retryAfterSec ? { ...headers, 'Retry-After': String(e.retryAfterSec) } : headers;
      return reply({ ok: false, error: e.code, message: e.message }, e.status, h);
    }
    return reply({ ok: false, error: 'ACCEPT_UNAVAILABLE', message: 'خدمة قبول الطلبات مش متاحة دلوقتي، ومفيش حاجة اتغيرت.' }, 503, headers);
  }
}
export const onRequestPost = (context) => handleAccept(context);
