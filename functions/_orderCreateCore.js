/**
 * Trusted order / prescription-thread creation (Cloudflare Pages Functions).
 *
 *   POST /api/orders       { pharmacyId, items:[{medId,unit,qty}],
 *                            customItems?:[{name,qty,note?}],
 *                            paymentMethod, promoCode?, patientName?,
 *                            prescriptionThreadId? }
 * Order-assistant custom (non-catalogue) lines ride in customItems,
 * unpriced (unitPrice:null, pricingStatus:'pending_pharmacy'), ONLY
 * when env.ORDER_ASSISTANT_ENABLED === 'true' (staging Pages project;
 * production env leaves it unset, so custom lines are rejected there).
 * The pharmacy prices or rejects each custom line at accept time and
 * the patient then approves the final total before any payment. The
 * assistant never reads patient-pharmacy chat: only the item lines
 * the patient confirmed are sent, never the raw typed text.
 *   POST /api/rx-threads   { pharmacyId, patientName?, text?, imageDataUrl? }
 *
 * Direct client creation of commerceOrders / commerceRxThreads is denied
 * in firestore.rules: the rules cannot check that a medicine exists in
 * the catalogue, that quantities are sane, that the pharmacy is approved,
 * that a promo code is real, or that a line needs a prescription. This
 * endpoint can, and it is the only creation path. Nothing about identity,
 * prices, discount, delivery fee or totals is taken from the body:
 * medicines are priced from the server catalogue / pharmacy unit rules,
 * the discount is computed from the promo document and redeemed
 * atomically (per-user counter + global usedCount in the same commit as
 * the order), and Rx/controlled lines are flagged so the trusted accept
 * endpoint refuses dispensing until the pharmacy stamps a prescription
 * review. Fail-closed env allow-list, same as the other trusted endpoints.
 *
 * The opening chat message is committed to commerceOrderChats/{orderId}
 * in the SAME commit — never onto the order document, which the assigned
 * courier reads whole (chat separation, 2026-12-27).
 *
 * Fake-order policy (see _fakeOrderPolicy.js): the body may carry
 * contact {phone,address,gps?} (validated server-side, stored in
 * commerceOrderContacts in the SAME commit as the order — production
 * requires it; staging still allows omission for the E2E harness),
 * idempotencyKey (deterministic order id; a retry returns the same
 * order, never a duplicate or a double promo redemption), and
 * rxConfirmed (patient confirmation for Rx/controlled lines). The
 * server-only trust record gates suspended/review/prepay patients,
 * active-order limits and exact duplicates, and is updated in the
 * same commit under its updateTime precondition, which also
 * serializes concurrent creates for one patient.
 */
import {
  OrderFlowError, verifyIdToken, checkNotRevoked, googleAccessToken,
  decodeFields, encodeFields, enforceRateLimit, isAllowedOrigin,
} from './_orderFlowCore.js';
import { loadCatalogue, resolvePricingConfig, serverUnitPrice } from './api/pharmacy/orders/[orderId]/accept.js';
import { retentionExpiryFrom } from './_retentionCore.js';
import {
  validateDeliveryContact, normalizeEgyptianMobile, trustGateForOrder,
  emptyTrust, effectiveTrust, orderFingerprint, findDuplicateOrder,
  PENDING_TTL_MS, ACTIVE_STATUSES, isPendingExpired,
} from './_fakeOrderPolicy.js';

const ALLOWED_PROJECTS = new Set(['dawaya-staging-962ea', 'dawaya-343f8']);
const MAX_BODY = 900000; // Rx image data URL rides in the body
const err = (code, status, msg) => new OrderFlowError(code, status, msg);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const round2 = (n) => Math.round(n * 100) / 100;

// Staging-only load-test override for the create IP limit. Production ignores
// the env var entirely; malformed values fail closed to the default. The
// projectId gate is trustworthy: handleCreate already verified the env
// project is allow-listed AND equals the service account's project_id.
export const orderAssistantEnabledFromEnv = (env) =>
  String(env?.ORDER_ASSISTANT_ENABLED || '') === 'true';

export function createIpRateLimitFromEnv(env, projectId, fallback = 300) {
  if (projectId !== 'dawaya-staging-962ea') return fallback;
  const raw = String(env?.CREATE_RATE_LIMIT_IP_PER_MIN ?? '').trim();
  if (!/^\d+$/.test(raw)) return fallback;
  const n = Number(raw);
  return n >= 1 ? Math.min(n, 10000) : fallback;
}

/* ---------- Rx / controlled classification ---------- */
// Categories the client already treats as prescription-required
// (dawayaDrugDatabaseService), plus controlled ingredients that must
// never be dispensed on a cart order alone, whatever their category.
export const RX_CATEGORIES = new Set([
  'antibiotics', 'neurology_psychiatry', 'cardiovascular',
  'endocrine_diabetes', 'oncology_immunology',
]);
export const CONTROLLED_INGREDIENTS = new Set([
  'pregabalin', 'gabapentin', 'tramadol', 'codeine', 'morphine',
  'pethidine', 'meperidine', 'fentanyl', 'oxycodone', 'hydrocodone',
  'alprazolam', 'clonazepam', 'diazepam', 'lorazepam', 'bromazepam',
  'chlordiazepoxide', 'zolpidem', 'zopiclone', 'phenobarbital',
  'methylphenidate', 'amphetamine', 'ketamine', 'clobazam',
  'midazolam', 'triazolam', 'flunitrazepam', 'buprenorphine',
]);
export function isRxRequiredEntry(entry) {
  if (!isMap(entry)) return true; // unknown medicine: fail closed
  if (entry.prescriptionRequired === true) return true;
  if (RX_CATEGORIES.has(String(entry.category || ''))) return true;
  const tokens = String(entry.ingredient || '').toLowerCase()
    .split(/[^a-z]+/).filter(Boolean);
  return tokens.some((t) => CONTROLLED_INGREDIENTS.has(t));
}

/* ---------- custom (non-catalogue) item safety ---------- */
// A custom line is for non-medicine pharmacy goods (toothbrush, shampoo).
// Anything that names a controlled/Rx medicine, a dosage form, or a
// strength must go through the catalogue (where Rx review is enforced)
// or a prescription thread — never as free text. The catalogue scan in
// planOrderCreate is the second layer; this blocklist also catches
// English/transliterated names the Arabic catalogue name would miss.
export function normalizeCustomName(raw) {
  return String(raw || '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[إأآا]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim().replace(/\s+/g, ' ');
}
const BLOCKED_CUSTOM_PHRASES = [
  // controlled ingredients + common brands (EN + Arabic transliteration)
  'pregabalin', 'gabapentin', 'tramadol', 'codeine', 'morphine', 'pethidine',
  'meperidine', 'fentanyl', 'oxycodone', 'hydrocodone', 'alprazolam',
  'clonazepam', 'diazepam', 'lorazepam', 'bromazepam', 'chlordiazepoxide',
  'zolpidem', 'zopiclone', 'phenobarbital', 'methylphenidate', 'amphetamine',
  'ketamine', 'clobazam', 'midazolam', 'triazolam', 'buprenorphine',
  'lyrica', 'xanax', 'valium', 'rivotril', 'concerta', 'ritalin',
  'بريجابالين', 'ليريكا', 'جابابنتين', 'ترامادول', 'كودايين', 'مورفين',
  'فنتانيل', 'اوكسيكودون', 'البرازولام', 'زاناكس', 'كلونازيبام', 'ريفوتريل',
  'ديازيبام', 'فاليوم', 'لورازيبام', 'زولبيديم', 'امفيتامين', 'كيتامين',
  'ميدازولام', 'بيثيدين',
  // medicine-like requests belong in the catalogue / Rx thread
  'مضاد حيوي', 'antibiotic', 'روشته', 'prescription', 'اقراص', 'كبسولات',
  'حقن', 'حقنه', 'شراب دواء', 'نقط للعين', 'قطره عين', 'مرهم', 'تحاميل',
  'لبوس', 'فيال', 'امبول',
];
export function isBlockedCustomItemName(name) {
  const n = ` ${normalizeCustomName(name)} `;
  if (/\d+\s*(mg|mcg|ml|iu|مجم|ملجم|ميكروجرام)\b/.test(String(name || '').toLowerCase()))
    return true; // a strength means a medicine, not a toothbrush
  return BLOCKED_CUSTOM_PHRASES.some((phrase) =>
    n.includes(` ${normalizeCustomName(phrase)} `)
    || n.includes(` ${normalizeCustomName(phrase)}`));
}

/* ---------- approved pharmacy ---------- */
export function approvedPharmacyOf(commerce, partner) {
  const c = isMap(commerce) ? commerce : null;
  const p = isMap(partner) ? partner : null;
  // An explicit suspension/closure on either record wins over approval
  // on the other: a suspended pharmacy must not keep taking orders
  // through its stale partner listing.
  const suspended = [c, p].some((d) => d && (
    ['suspended', 'rejected', 'temporarily_suspended', 'hidden', 'inactive', 'archived', 'expired', 'trial_ended'].includes(String(d.partnershipStatus || ''))
    || ['temporarily_suspended', 'hidden', 'archived'].includes(String(d.visibilityStatus || ''))
    || ['hidden', 'archived'].includes(String(d.publicationStatus || ''))
    || ['suspended', 'archived', 'trial_ended', 'rejected'].includes(String(d.status || ''))
    || String(d.operatingStatus || '') === 'closed'));
  const commerceApproved = Boolean(c)
    && String(c.verificationStatus || '') === 'verified'
    && String(c.partnershipStatus || '') === 'active';
  const partnerApproved = Boolean(p)
    && String(p.verificationStatus || '') === 'verified'
    && String(p.partnershipStatus || '') === 'active'
    && ['published', 'scheduled'].includes(String(p.publicationStatus || ''));
  const approved = !suspended && (commerceApproved || partnerApproved);
  return {
    approved,
    name: String(c?.name || p?.nameAr || p?.name || ''),
    chainId: String(c?.chainId || p?.chainId || ''),
    deliveryFee: Number(c?.deliveryFee),
    paymentMethods: isMap(c?.paymentMethods) ? c.paymentMethods : {},
    allowLooseMarkup: c?.allowLooseMarkup === true,
    unitRules: isMap(c?.unitRules) ? c.unitRules : {},
  };
}

/* ---------- body validation (strict: unknown fields rejected) ---------- */
function strictBody(body, allowedKeys) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  for (const k of Object.keys(body))
    if (!allowedKeys.includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
  return body;
}
const boundedId = (v, label) => {
  const s = String(v || '').trim();
  if (!s || s.length > 200 || s.includes('/')) throw err('INVALID_INPUT', 400, `${label} غير صالح.`);
  return s;
};
const cleanCustomText = (v, max) => String(v || '')
  .replace(/[\u0000-\u001F\u007F<>]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
export function validateOrderCreateBody(body) {
  strictBody(body, ['pharmacyId', 'items', 'customItems', 'paymentMethod', 'promoCode', 'patientName', 'prescriptionThreadId', 'contact', 'idempotencyKey', 'rxConfirmed']);
  const pharmacyId = boundedId(body.pharmacyId, 'كود الصيدلية');
  const rawCustom = body.customItems === undefined ? [] : body.customItems;
  if (!Array.isArray(rawCustom) || rawCustom.length > 10)
    throw err('INVALID_INPUT', 400, 'الطلبات الخاصة لازم تكون 10 بنود بالكتير.');
  if (!Array.isArray(body.items) || body.items.length > 60
      || body.items.length + rawCustom.length < 1
      || body.items.length + rawCustom.length > 60)
    throw err('INVALID_INPUT', 400, 'أصناف الطلب لازم تكون من 1 لـ60 صنف.');
  const seenCustom = new Set();
  const customItems = rawCustom.map((line, idx) => {
    if (!isMap(line)) throw err('INVALID_INPUT', 400, 'بند خاص مش سليم.');
    for (const k of Object.keys(line))
      if (!['name', 'qty', 'note'].includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في البند الخاص: ${k}`);
    const name = cleanCustomText(line.name, 80);
    const qty = Number(line.qty);
    if (name.length < 2 || !Number.isInteger(qty) || qty < 1 || qty > 20)
      throw err('INVALID_LINE', 422, 'اسم أو كمية بند خاص مش سليمة (الكمية من 1 لـ20).');
    if (isBlockedCustomItemName(name))
      throw err('CUSTOM_ITEM_NOT_ALLOWED', 422, `«${name}» ده دواء أو صنف محتاج روشتة/كتالوج، فما ينفعش يتبعت كطلب خاص. اختاره من موسوعة دوايا أو ابعت الروشتة للصيدلي.`);
    const key = normalizeCustomName(name);
    if (seenCustom.has(key)) throw err('INVALID_LINE', 422, 'نفس البند الخاص مكرر في الطلب، اجمع كميته في بند واحد.');
    seenCustom.add(key);
    const note = cleanCustomText(line.note, 120);
    return { customId: `custom-${idx + 1}`, name, qty, ...(note ? { note } : {}) };
  });
  const seen = new Set();
  const items = body.items.map((line) => {
    if (!isMap(line)) throw err('INVALID_INPUT', 400, 'بند طلب مش سليم.');
    for (const k of Object.keys(line))
      if (!['medId', 'unit', 'qty'].includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في بند الطلب: ${k}`);
    const medId = boundedId(line.medId, 'كود الدواء');
    const unit = String(line.unit || '');
    const qty = Number(line.qty);
    const cap = unit === 'tablet' ? 500 : 50;
    if (!['box', 'strip', 'tablet'].includes(unit) || !Number.isInteger(qty) || qty < 1 || qty > cap)
      throw err('INVALID_LINE', 422, 'كمية أو وحدة صنف في الطلب مش سليمة.');
    const key = `${medId}__${unit}`;
    if (seen.has(key)) throw err('INVALID_LINE', 422, 'نفس الصنف مكرر في الطلب، اجمع كميته في بند واحد.');
    seen.add(key);
    return { medId, unit, qty };
  });
  const paymentMethod = String(body.paymentMethod || 'cash');
  if (!['cash', 'vodafone_cash', 'instapay'].includes(paymentMethod))
    throw err('INVALID_INPUT', 400, 'وسيلة الدفع مش سليمة.');
  const promoCode = String(body.promoCode || '').trim().toUpperCase();
  if (promoCode && (promoCode.length > 40 || !/^[A-Z0-9][A-Z0-9_-]*$/.test(promoCode)))
    throw err('INVALID_INPUT', 400, 'كود الخصم مش سليم.');
  const idempotencyKey = String(body.idempotencyKey || '').trim();
  if (idempotencyKey && !/^[A-Za-z0-9_-]{8,80}$/.test(idempotencyKey))
    throw err('INVALID_INPUT', 400, 'مفتاح منع التكرار مش سليم.');
  if (body.rxConfirmed !== undefined && typeof body.rxConfirmed !== 'boolean')
    throw err('INVALID_INPUT', 400, 'تأكيد الروشتة مش سليم.');
  return {
    pharmacyId, items, customItems, paymentMethod, promoCode,
    patientName: String(body.patientName || '').trim().slice(0, 80),
    prescriptionThreadId: body.prescriptionThreadId
      ? boundedId(body.prescriptionThreadId, 'كود الروشتة') : '',
    contact: body.contact === undefined ? null : validateDeliveryContact(body.contact),
    idempotencyKey,
    rxConfirmed: body.rxConfirmed === true,
  };
}
export function validateRxCreateBody(body) {
  strictBody(body, ['pharmacyId', 'patientName', 'text', 'imageDataUrl']);
  const pharmacyId = boundedId(body.pharmacyId, 'كود الصيدلية');
  const text = String(body.text || '').trim().slice(0, 2000);
  const imageDataUrl = String(body.imageDataUrl || '');
  if (imageDataUrl && (imageDataUrl.length > 400000
      || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(imageDataUrl)))
    throw err('INVALID_INPUT', 400, 'صورة الروشتة مش سليمة أو كبيرة زيادة عن اللزوم.');
  if (!text && !imageDataUrl)
    throw err('INVALID_INPUT', 400, 'أرفق صورة الروشتة أو اكتب سؤالك للصيدلي الأول.');
  return {
    pharmacyId, text, imageDataUrl,
    patientName: String(body.patientName || '').trim().slice(0, 80),
  };
}

/* ---------- pure planners ---------- */
export function planOrderCreate({
  uid, input, commercePharmacy, partner, config, catalogue, promo,
  promoRedemptionCount = 0, paymentPrivate, prescriptionThread, now, orderId,
  assistantEnabled = false, contact = null, phoneVerified = false,
  trustGate = null, fingerprint = '',
}) {
  const sales = isMap(config?.salesSettings) ? config.salesSettings : {};
  const flags = isMap(config?.featureFlags) ? config.featureFlags : {};
  if (sales.acceptingOrders !== true) // fail closed: missing config must never open commerce
    throw err('ORDERS_CLOSED', 409, 'استقبال الطلبات متوقف مؤقتًا.');
  const pharmacy = approvedPharmacyOf(commercePharmacy, partner);
  if (!pharmacy.approved)
    throw err('PHARMACY_NOT_APPROVED', 422, 'الصيدلية دي مش معتمدة لاستقبال الطلبات على دوايا، اختار صيدلية تانية.');
  if (!isMap(catalogue))
    throw err('CATALOGUE_UNAVAILABLE', 503, 'موسوعة الأدوية مش متاحة على الخادم دلوقتي، فالطلب ما اتبعتش.');
  const pricing = resolvePricingConfig(config);
  const items = input.items.map((line) => {
    const entry = catalogue[line.medId];
    if (!isMap(entry))
      throw err('MEDICINE_NOT_FOUND', 422, 'فيه صنف في الطلب مش موجود في موسوعة دوايا، فالطلب ما اتبعتش.');
    const rule = pharmacy.unitRules[line.medId];
    if (line.unit === 'strip' && isMap(rule) && rule.allowStrip === false)
      throw err('UNIT_NOT_ALLOWED', 422, `«${String(entry.name || line.medId)}» ما بيتباعش بالشريط من الصيدلية دي.`);
    if (line.unit === 'tablet' && isMap(rule) && rule.allowTablet === false)
      throw err('UNIT_NOT_ALLOWED', 422, `«${String(entry.name || line.medId)}» ما بيتباعش بالحباية من الصيدلية دي.`);
    const unitPrice = serverUnitPrice(rule, line.unit, entry.price, pricing,
      pharmacy.allowLooseMarkup, entry.price);
    if (unitPrice === null || !(unitPrice > 0))
      throw err('PRICE_UNAVAILABLE', 422, `سعر «${String(entry.name || line.medId)}» غير متاح في الموسوعة، فالطلب ما اتبعتش.`);
    return {
      medId: line.medId, medName: String(entry.name || line.medId).slice(0, 200),
      unit: line.unit, qty: line.qty, unitPrice, returnedQty: 0,
      rxRequired: isRxRequiredEntry(entry),
    };
  });
  const customInput = Array.isArray(input.customItems) ? input.customItems : [];
  if (customInput.length && assistantEnabled !== true)
    throw err('ORDER_ASSISTANT_DISABLED', 403, 'مساعد الطلب لسه مش مفعّل، فالطلبات الخاصة ما اتبعتتش.');
  // Second layer: a custom name that is (or contains) a catalogue
  // medicine — above all an Rx/controlled one — must be ordered from
  // the catalogue so pricing and prescription review apply. The handler
  // loads the full catalogue whenever custom lines are present.
  const catalogueScan = customInput.length
    ? Object.values(catalogue).filter(isMap).map((entry) => ({
      entry, entryName: normalizeCustomName(entry.name),
      ingredientTokens: String(entry.ingredient || '').toLowerCase()
        .split(/[^a-z]+/).filter((t) => t.length >= 5),
    })) : [];
  const customItems = customInput.map((line) => {
    const wanted = normalizeCustomName(line.name);
    for (const { entry, entryName, ingredientTokens } of catalogueScan) {
      const nameHit = entryName && (entryName === wanted
        || ` ${wanted} `.includes(` ${entryName} `));
      const ingredientHit = ingredientTokens.some((t) => ` ${wanted} `.includes(` ${t} `));
      if (nameHit || (ingredientHit && isRxRequiredEntry(entry)))
        throw err('CUSTOM_ITEM_IS_CATALOGUE', 422, `«${line.name}» موجود في موسوعة دوايا، فاطلبه من الكتالوج عشان سعره ومراجعة الروشتة (لو محتاجها) يتطبقوا. ما ينفعش يتبعت كطلب خاص.`);
    }
    return {
      customId: String(line.customId || ''), name: line.name, qty: line.qty,
      ...(line.note ? { note: line.note } : {}),
      unitPrice: null, pricingStatus: 'pending_pharmacy', availability: 'pending',
    };
  });
  const hasCustomItems = customItems.length > 0;
  const prescriptionReviewRequired = items.some((it) => it.rxRequired);
  if (input.prescriptionThreadId) {
    const t = prescriptionThread;
    if (!isMap(t) || String(t.patientUid || '') !== uid
        || String(t.pharmacyId || '') !== input.pharmacyId
        || !(String(t.prescriptionImageUrl || '')
          || (Array.isArray(t.messages) && t.messages.some((m) => m?.imageDataUrl))))
      throw err('RX_THREAD_INVALID', 422, 'الروشتة المربوطة بالطلب مش سليمة أو مش بتاعة الصيدلية دي.');
  }
  const subtotal = round2(items.reduce((s, it) => s + it.unitPrice * it.qty, 0));
  let discount = 0;
  if (input.promoCode) {
    if (flags.promoCodesEnabled === false)
      throw err('PROMO_DISABLED', 409, 'أكواد الخصم متوقفة حاليًا، فالطلب ما اتبعتش بالكود ده.');
    const pct = Number(promo?.discountPct);
    const maxPerUser = Math.max(1, Math.floor(Number(promo?.maxUsesPerUser) || 1));
    if (!isMap(promo) || promo.active !== true
        || !(pct > 0) || pct > 30
        || !(String(promo.scope || '') === 'all' || String(promo.scope || '') === input.pharmacyId))
      throw err('PROMO_INVALID', 422, 'كود الخصم غير صالح للصيدلية دي، فالطلب ما اتبعتش.');
    if (promoRedemptionCount >= maxPerUser)
      throw err('PROMO_EXHAUSTED', 422, 'استخدمت كود الخصم ده قبل كده ووصلت للحد المسموح، فالطلب ما اتبعتش.');
    if (!(subtotal > 0))
      throw err('PROMO_INVALID', 422, 'كود الخصم بيتحسب على أصناف الكتالوج بس، والطلب ده مفيهوش أصناف كتالوج.');
    discount = Math.min(subtotal, round2((subtotal * pct) / 100));
  }
  const override = sales.deliveryFeeOverrideEgp;
  const deliveryFee = round2(typeof override === 'number' ? override
    : Number.isFinite(pharmacy.deliveryFee) ? pharmacy.deliveryFee : 0);
  if (!(deliveryFee >= 0) || deliveryFee > 1000)
    throw err('DELIVERY_FEE_INVALID', 422, 'رسوم توصيل الصيدلية دي مش سليمة، فالطلب ما اتبعتش.');
  const minimum = Number(sales.minimumOrderEgp) || 0;
  // Custom lines are unpriced until the pharmacy prices them and the
  // patient approves the final total, so the catalogue minimum cannot
  // be judged yet on an assistant order.
  if (!hasCustomItems && subtotal - discount < minimum)
    throw err('MINIMUM_ORDER', 422, `الحد الأدنى للأدوية بعد الخصم ${minimum} ج.م.`);
  const method = input.paymentMethod;
  const pm = pharmacy.paymentMethods;
  if (method === 'cash') {
    if (pm.cash === false || sales.cashOnDeliveryEnabled === false)
      throw err('PAYMENT_METHOD_DISABLED', 422, 'الصيدلية دي مش مفعّلة الدفع كاش حاليًا.');
  } else {
    const identifier = method === 'vodafone_cash'
      ? String(paymentPrivate?.vodafoneCashNumber || '')
      : String(paymentPrivate?.instapayId || '');
    const identifierOk = method === 'vodafone_cash'
      ? /^01[0125][0-9]{8}$/.test(identifier)
      : identifier.length >= 3 && identifier.length <= 64;
    if (pm[method] !== true || !identifierOk)
      throw err('PAYMENT_METHOD_DISABLED', 422, 'وسيلة التحويل دي مش مفعّلة عند الصيدلية دي حاليًا.');
  }
  const total = Math.max(0, round2(subtotal - discount + deliveryFee));
  const order = {
    id: orderId,
    patientName: input.patientName || 'عميل دوايا',
    patientUid: uid,
    pharmacyId: input.pharmacyId,
    pharmacyName: pharmacy.name || input.pharmacyId,
    ...(pharmacy.chainId ? { chainId: pharmacy.chainId } : {}),
    items, subtotal, discount, deliveryFee, total, collectedCash: total,
    ...(hasCustomItems ? {
      customItems, hasCustomItems: true, customSubtotal: 0,
      totalsProvisional: true, provisionalTotal: total,
      orderSource: 'order_assistant',
    } : {}),
    payment: {
      method, status: method === 'cash' ? 'due_on_delivery' : 'awaiting_transfer',
      // Prepay gate: dispatch (picked_up) is blocked in the rules
      // until the pharmacy confirms receipt of the transfer.
      ...(trustGate?.prepayRequired ? { prepayRequired: true } : {}),
    },
    status: 'pending', returnNote: '', time: 'الآن',
    // Fake-order policy stamps. Contact itself never rides on the
    // order document; it is committed atomically to
    // commerceOrderContacts and revealed only after acceptance.
    contactStatus: contact ? 'saved' : 'missing',
    contactPhoneVerified: contact ? phoneVerified === true : false,
    addressVersion: contact ? 1 : 0,
    expiresAt: now + PENDING_TTL_MS,
    ...(fingerprint ? { fingerprint } : {}),
    prescriptionReviewRequired,
    ...(prescriptionReviewRequired ? {
      prescriptionConfirmation: {
        required: true,
        patientConfirmedAt: input.rxConfirmed === true ? now : null,
      },
    } : {}),
    ...(input.prescriptionThreadId ? { prescriptionThreadId: input.prescriptionThreadId } : {}),
    ...(input.promoCode ? { promoCode: input.promoCode } : {}),
    createdAt: now, updatedAt: now,
  };
  // Opening message in its own courier-blind document, committed
  // atomically with the order (same pattern as commerceOrderContacts).
  const chat = {
    orderId,
    patientUid: uid,
    pharmacyId: input.pharmacyId,
    messages: [{
      sender: 'patient',
      text: hasCustomItems
        ? `تم إرسال الطلب وفيه ${customItems.length} طلب خاص لسه من غير سعر. الصيدلية هتسعّرهم أو تعتذر عنهم، والإجمالي النهائي هيظهر للعميل يوافق عليه قبل الدفع. الإجمالي المؤقت لأصناف الكتالوج والتوصيل ${total} ج.م.`
        : `تم إرسال الطلب من العربة بإجمالي ${total} ج.م. سيظهر العنوان ورقم الموبايل تلقائيًا عند موافقة الصيدلية.`,
      time: 'الآن', sentAt: now,
    }],
    chatExpiresAt: retentionExpiryFrom(now),
    createdAt: now, updatedAt: now,
  };
  return { order, chat, discount, prescriptionReviewRequired };
}

export function planRxCreate({ uid, input, commercePharmacy, partner, now, threadId }) {
  const pharmacy = approvedPharmacyOf(commercePharmacy, partner);
  if (!pharmacy.approved)
    throw err('PHARMACY_NOT_APPROVED', 422, 'الصيدلية دي مش معتمدة لاستقبال الروشتات على دوايا، اختار صيدلية تانية.');
  return {
    thread: {
      id: threadId,
      patientUid: uid,
      patientName: input.patientName || 'مريض دوايا',
      pharmacyId: input.pharmacyId,
      pharmacyName: pharmacy.name || input.pharmacyId,
      ...(pharmacy.chainId ? { chainId: pharmacy.chainId } : {}),
      ...(input.imageDataUrl ? { prescriptionImageUrl: input.imageDataUrl } : {}),
      status: 'waiting_pharmacist',
      createdAt: now, updatedAt: now,
      retentionExpiresAt: retentionExpiryFrom(now),
      items: [],
      messages: [{
        sender: 'patient',
        text: input.text || 'تم إرسال صورة الروشتة للتسعير والتأكد من التوفر.',
        time: 'الآن', sentAt: now,
        // The image lives once, in prescriptionImageUrl above. It used
        // to be duplicated here too, doubling the document size and
        // every listener read (and risking the 1MiB doc cap).
      }],
    },
  };
}

/* ---------- HTTP handler ---------- */
function cors(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store', Vary: 'Origin',
  };
  if (isAllowedOrigin(origin, env)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
const reply = (body, status, headers) => new Response(JSON.stringify(body), { status, headers });
export const orderCreateOptions = ({ request, env }) =>
  new Response(null, { status: 204, headers: cors(request, env) });

/* Capacity: commerceConfig (10s) and the pharmacy approval pair (30s)
 * are isolate-cached and single-flight — concurrent creates for the
 * same pharmacy share one load instead of one batchGet each. Only the
 * "open" states are cached (acceptingOrders === true / pharmacy
 * approved), so reopening or newly approving takes effect immediately;
 * closing/suspending takes effect within the TTL. Promo, redemption,
 * payment-private and Rx-thread docs are per-request and always read
 * fresh. Cached values are decoded docs treated as read-only. */
const sharedCache = new Map(); // key -> { at, value }
const sharedInFlight = new Map(); // key -> promise
export const resetCreateCapacityCachesForTests = () => {
  sharedCache.clear(); sharedInFlight.clear();
};
async function coalescedShared(key, ttlMs, loader, cacheable) {
  const hit = sharedCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  let p = sharedInFlight.get(key);
  if (!p) {
    p = (async () => {
      const value = await loader();
      if (cacheable(value)) {
        if (sharedCache.size >= 512) sharedCache.clear();
        sharedCache.set(key, { at: Date.now(), value });
      }
      return value;
    })();
    if (sharedInFlight.size < 256) sharedInFlight.set(key, p);
  }
  try { return await p; } finally { if (sharedInFlight.get(key) === p) sharedInFlight.delete(key); }
}
const loadSharedConfig = (projectId, fsGet) => coalescedShared(
  `config:${projectId}`, 10000,
  async () => {
    const doc = await fsGet('commerceConfig/global');
    return doc ? decodeFields(doc.fields) : null;
  },
  (config) => config?.salesSettings?.acceptingOrders === true);
const loadSharedPharmacy = (projectId, pharmacyId, fsBatchGet) => coalescedShared(
  `pharmacy:${projectId}:${pharmacyId}`, 30000,
  async () => {
    const [commerceDoc, partnerDoc] = await fsBatchGet([
      `commercePharmacies/${encodeURIComponent(pharmacyId)}`,
      `partners/${encodeURIComponent(pharmacyId)}`,
    ]);
    return {
      commerce: commerceDoc ? decodeFields(commerceDoc.fields) : null,
      partner: partnerDoc ? decodeFields(partnerDoc.fields) : null,
    };
  },
  (v) => approvedPharmacyOf(v.commerce, v.partner).approved);

const randomId = (prefix) => {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14).toUpperCase()}`;
};

export async function handleCreate(kind, context, fetchFn = fetch) {
  const { request, env = {} } = context;
  const headers = cors(request, env);
  let revokedP = null;
  try {
    const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
    if (!ALLOWED_PROJECTS.has(projectId))
      throw err('ORDER_CREATE_NOT_CONFIGURED', 503, 'خدمة الطلبات لسه مش مهيأة.');
    let sa;
    try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
    if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
      throw err('ORDER_CREATE_NOT_CONFIGURED', 503, 'خدمة الطلبات لسه مش مهيأة.');
    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
    enforceRateLimit(`create-ip:${clientIp}`, createIpRateLimitFromEnv(env, projectId));
    const auth = request.headers.get('Authorization') || '';
    const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
    let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
    const input = kind === 'order' ? validateOrderCreateBody(body) : validateRxCreateBody(body);
    const claims = await verifyIdToken(idToken, projectId, fetchFn);
    if (!claims) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
    enforceRateLimit(`create-uid:${claims.uid}`, 20);
    // Revocation runs in parallel with the Google token, catalogue,
    // config/pharmacy and per-request batchGet loads; it is awaited
    // before any commit, and the catch gives its 401 precedence over
    // any other error — same security, one less serial round-trip.
    revokedP = checkNotRevoked(idToken, claims, env, fetchFn);
    revokedP.catch(() => {});
    const accessTokenP = googleAccessToken(sa, fetchFn);
    accessTokenP.catch(() => {});
    const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    const fsGet = async (path) => {
      const accessToken = await accessTokenP;
      const resp = await fetchFn(`${base}/${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (resp.status === 404) return null;
      if (!resp.ok) throw err('ORDER_CREATE_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي، ومفيش حاجة اتبعتت.');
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
    const docName = (path) => `projects/${projectId}/databases/(default)/documents/${path}`;
    const now = Date.now();

    if (kind === 'rx') {
      const pharmacy = await loadSharedPharmacy(projectId, input.pharmacyId, fsBatchGet);
      const threadId = randomId('RX');
      const { thread } = planRxCreate({
        uid: claims.uid, input, now, threadId,
        commercePharmacy: pharmacy.commerce,
        partner: pharmacy.partner,
      });
      await revokedP; // revocation gate: nothing commits for a revoked session
      const accessToken = await accessTokenP;
      const commit = await fetchFn(`${base}:commit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes: [{
          update: { name: docName(`commerceRxThreads/${threadId}`), fields: encodeFields(thread) },
          currentDocument: { exists: false },
        }] }),
      });
      if (!commit.ok) throw err('ORDER_CREATE_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي، والروشتة ما اتبعتتش.');
      // Generic new-Rx push to the pharmacy's devices (locked phone
      // included). Dynamic import avoids a module cycle; best-effort —
      // a push failure never fails the Rx submission, and the sweep
      // backstop dedupes on the identical key.
      import('./_pushCore.js').then((push) => {
        push.notifyPharmacyInBackground(context, env, 'new-rx',
          { id: threadId, pharmacyId: input.pharmacyId }, fetchFn);
      }).catch(() => {});
      return reply({ ok: true, thread, message: 'تم إرسال الروشتة للصيدلية.' }, 200, headers);
    }

    // Catalogue, shared config/pharmacy and the per-request docs all
    // load in parallel (revocation and the Google token already in
    // flight above). Per-request docs are never cached or coalesced.
    // Fake-order policy inputs. Production requires a validated
    // contact with the order; staging keeps omission working for the
    // E2E/load harness (the order is stamped contactStatus:'missing').
    if (!input.contact && projectId === 'dawaya-343f8')
      throw err('CONTACT_REQUIRED', 422, 'لازم رقم موبايل مصري وعنوان توصيل عشان الطلب يتبعت للصيدلية.');
    const fingerprint = orderFingerprint({
      pharmacyId: input.pharmacyId, items: input.items, customItems: input.customItems,
    });
    const sha256Hex = async (text) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    };
    // Idempotency: a client key maps to one deterministic order id, so
    // a retry after a lost response returns the same order instead of
    // creating a duplicate (or redeeming a promo twice — the commit
    // is atomic and simply fails on the existing document).
    const idempotentOrderId = input.idempotencyKey
      ? `DW-${(await sha256Hex(`${claims.uid}:${input.idempotencyKey}`)).slice(0, 20).toUpperCase()}`
      : '';
    const phoneHash = input.contact ? await sha256Hex(input.contact.phone) : '';
    const claimedPhone = normalizeEgyptianMobile(claims.phoneNumber || '');
    const phoneVerified = Boolean(input.contact && claimedPhone
      && claimedPhone.national === input.contact.phone);
    // Active-order reconciliation query, used only when the trust
    // record is absent or near a limit (capacity: the common path
    // trusts the server-maintained active list in the trust record).
    const queryActiveOrders = async () => {
      const accessToken = await accessTokenP;
      const structuredQuery = (ordered) => ({
        from: [{ collectionId: 'commerceOrders' }],
        where: { fieldFilter: {
          field: { fieldPath: 'patientUid' }, op: 'EQUAL',
          value: { stringValue: claims.uid },
        } },
        ...(ordered ? { orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' }] } : {}),
        limit: ordered ? 60 : 100,
      });
      for (const ordered of [true, false]) {
        const resp = await fetchFn(`${base}:runQuery`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ structuredQuery: structuredQuery(ordered) }),
        });
        if (!resp.ok) continue; // e.g. composite index not deployed yet
        const rows = await resp.json();
        return (Array.isArray(rows) ? rows : [])
          .filter((r) => r.document)
          .map((r) => ({
            id: String(r.document.name || '').split('/').pop(),
            ...decodeFields(r.document.fields),
          }))
          .filter((o) => ACTIVE_STATUSES.includes(String(o.status || ''))
            && !isPendingExpired(o, now));
      }
      throw err('ORDER_CREATE_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي، والطلب ما اتبعتش.');
    };
    const queryTrustByPhoneHash = async () => {
      const accessToken = await accessTokenP;
      const resp = await fetchFn(`${base}:runQuery`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: {
          from: [{ collectionId: 'commercePatientTrust' }],
          where: { fieldFilter: {
            field: { fieldPath: 'phoneHash' }, op: 'EQUAL',
            value: { stringValue: phoneHash },
          } },
          limit: 5,
        } }),
      });
      if (!resp.ok) return [];
      const rows = await resp.json();
      return (Array.isArray(rows) ? rows : [])
        .filter((r) => r.document)
        .map((r) => decodeFields(r.document.fields));
    };

    const redemptionId = input.promoCode
      ? `${input.promoCode}_${claims.uid}`.replace(/[^A-Za-z0-9_-]/g, '_') : '';
    const loadPerRequestDocs = () => fsBatchGet([
      input.promoCode ? `commercePromos/${encodeURIComponent(input.promoCode)}` : null,
      input.promoCode ? `commercePromoRedemptions/${encodeURIComponent(redemptionId)}` : null,
      input.paymentMethod !== 'cash'
        ? `commercePharmacyPaymentPrivate/${encodeURIComponent(input.pharmacyId)}` : null,
      input.prescriptionThreadId
        ? `commerceRxThreads/${encodeURIComponent(input.prescriptionThreadId)}` : null,
      `commercePatientTrust/${encodeURIComponent(claims.uid)}`,
    ]);
    const [loaded, config, pharmacy, firstPerRequestDocs] = await Promise.all([
      // Custom lines need the full catalogue for the medicine-name scan;
      // catalogue-only orders keep the fast shard path.
      loadCatalogue(context, fetchFn, fsGet,
        input.customItems?.length ? null : input.items.map((it) => it.medId)),
      loadSharedConfig(projectId, fsGet),
      loadSharedPharmacy(projectId, input.pharmacyId, fsBatchGet),
      loadPerRequestDocs(),
    ]);
    const hasRx = input.items.some((it) => isRxRequiredEntry(loaded.entries?.[it.medId]));
    // Bounded replan on commit conflict: promo counters and the trust
    // record carry updateTime preconditions, so two simultaneous
    // creates cannot both pass the promo/active-order limits; the
    // loser replans from fresh per-request docs and is rejected (or,
    // with an idempotency key, returns the order that already landed).
    for (let attempt = 0; attempt < 3; attempt++) {
      const [promoDoc, redemptionDoc, paymentDoc, threadDoc, trustDocRaw] =
        attempt === 0 ? firstPerRequestDocs : await loadPerRequestDocs();
      const trust = trustDocRaw ? decodeFields(trustDocRaw.fields) : null;
      const orderId = idempotentOrderId || randomId('DW');
      // Idempotent replay: the deterministic order already exists.
      if (idempotentOrderId
          && (Array.isArray(trust?.activeOrderIds)
            && trust.activeOrderIds.map(String).includes(orderId))) {
        const existingDoc = await fsGet(`commerceOrders/${encodeURIComponent(orderId)}`);
        if (existingDoc) {
          const existing = { id: orderId, ...decodeFields(existingDoc.fields) };
          if (String(existing.patientUid || '') !== claims.uid
              || String(existing.fingerprint || '') !== fingerprint)
            throw err('IDEMPOTENCY_KEY_REUSED', 409, 'مفتاح منع التكرار ده اتستخدم لطلب مختلف، حدّث الصفحة وجرّب تاني.');
          await revokedP;
          return reply({
            ok: true, already: true, order: existing,
            contactSaved: existing.contactStatus === 'saved',
            message: 'الطلب ده اتبعت قبل كده بنفس المفتاح، ومفيش طلب مكرر اتعمل.',
          }, 200, headers);
        }
      }
      let activeOrderIds = (Array.isArray(trust?.activeOrderIds) ? trust.activeOrderIds : [])
        .map(String).filter((id) => id !== orderId);
      let activeOrders = null;
      if (!trust || activeOrderIds.length >= 2) {
        activeOrders = await queryActiveOrders();
        activeOrderIds = activeOrders.map((o) => String(o.id)).filter((id) => id !== orderId);
      }
      const duplicate = findDuplicateOrder(
        trust?.recentFingerprints, fingerprint, activeOrderIds, now)
        || (activeOrders || []).find((o) => String(o.fingerprint || '') === fingerprint
          && now - Number(o.createdAt || 0) < 15 * 60 * 1000
          && String(o.id) !== orderId);
      if (duplicate) {
        const e = err('DUPLICATE_ORDER', 409,
          'عندك طلب شبه ده بالظبط لسه شغال عند نفس الصيدلية، فما عملناش طلب مكرر. تابع الطلب الأول أو الغيه قبل ما تطلب تاني.');
        e.existingOrderId = String(duplicate.orderId || duplicate.id || '');
        throw e;
      }
      const gate = trustGateForOrder(trust, {
        paymentMethod: input.paymentMethod, phoneVerified,
        activeCount: activeOrderIds.length, hasRx, now,
      });
      // Same phone on another account with a bad record: cap to one
      // active order (families share phones, so never a hard ban).
      let sharedPhoneRisk = trust?.sharedPhoneRisk === true;
      if (input.contact && trust?.phoneHash !== phoneHash) {
        const others = await queryTrustByPhoneHash();
        sharedPhoneRisk = others.some((t) => String(t.patientUid || '') !== claims.uid
          && ['restricted', 'prepay', 'manual_review', 'suspended']
            .includes(effectiveTrust(t, now).level));
        if (sharedPhoneRisk && activeOrderIds.length >= 1)
          throw err('ACTIVE_ORDER_LIMIT', 409,
            'رقم الموبايل ده مرتبط بطلبات سابقة ما اتسلمتش، فالمسموح طلب واحد شغال في المرة لحد ما يخلص.');
      }
      const redemption = redemptionDoc ? decodeFields(redemptionDoc.fields) : null;
      const { order, chat } = planOrderCreate({
        uid: claims.uid, input, now, orderId,
        commercePharmacy: pharmacy.commerce,
        partner: pharmacy.partner,
        config,
        catalogue: loaded.entries,
        promo: promoDoc ? decodeFields(promoDoc.fields) : null,
        promoRedemptionCount: Number(redemption?.count) || 0,
        paymentPrivate: paymentDoc ? decodeFields(paymentDoc.fields) : null,
        prescriptionThread: threadDoc ? decodeFields(threadDoc.fields) : null,
        assistantEnabled: orderAssistantEnabledFromEnv(env),
        contact: input.contact, phoneVerified,
        trustGate: gate, fingerprint,
      });
      const writes = [{
        update: { name: docName(`commerceOrders/${orderId}`), fields: encodeFields(order) },
        currentDocument: { exists: false },
      }, {
        // Chat document in the same atomic commit: an order can never
        // exist with its conversation on the courier-readable document,
        // and a retry/conflict can never create a second chat.
        update: {
          name: docName(`commerceOrderChats/${orderId}`),
          fields: encodeFields(chat),
        },
        currentDocument: { exists: false },
      }];
      if (input.contact) writes.push({
        update: {
          name: docName(`commerceOrderContacts/${orderId}`),
          fields: encodeFields({
            orderId, patientUid: claims.uid, pharmacyId: input.pharmacyId,
            phone: input.contact.phone, address: input.contact.address,
            gps: input.contact.gps || '', addressVersion: 1,
            phoneVerified, createdAt: now, updatedAt: now,
          }),
        },
        currentDocument: { exists: false },
      });
      // Trust record in the same commit: active list + fingerprint +
      // phone binding, serialized by its updateTime precondition.
      const nextTrust = {
        ...(trust || emptyTrust(claims.uid, now)),
        patientUid: claims.uid,
        activeOrderIds: [...activeOrderIds, orderId],
        recentFingerprints: [
          ...(Array.isArray(trust?.recentFingerprints) ? trust.recentFingerprints : []),
          { fingerprint, orderId, at: now },
        ].slice(-20),
        ...(input.contact ? { phoneHash, sharedPhoneRisk } : {}),
        phoneVerified: phoneVerified || trust?.phoneVerified === true,
        lastOrderAt: now, updatedAt: now,
      };
      const eff = effectiveTrust(nextTrust, now);
      nextTrust.points = eff.points;
      nextTrust.level = eff.level;
      writes.push({
        update: {
          name: docName(`commercePatientTrust/${encodeURIComponent(claims.uid)}`),
          fields: encodeFields(nextTrust),
        },
        updateMask: { fieldPaths: Object.keys(nextTrust) },
        ...(trustDocRaw
          ? { currentDocument: { updateTime: trustDocRaw.updateTime } }
          : { currentDocument: { exists: false } }),
      });
      if (input.promoCode) {
        const promo = decodeFields(promoDoc.fields);
        writes.push({
          update: {
            name: promoDoc.name,
            fields: encodeFields({ usedCount: (Number(promo.usedCount) || 0) + 1, updatedAt: now }),
          },
          updateMask: { fieldPaths: ['usedCount', 'updatedAt'] },
          currentDocument: { updateTime: promoDoc.updateTime },
        }, {
          update: {
            name: docName(`commercePromoRedemptions/${redemptionId}`),
            fields: encodeFields({
              code: input.promoCode, patientUid: claims.uid,
              count: (Number(redemption?.count) || 0) + 1, updatedAt: now,
            }),
          },
          ...(redemptionDoc
            ? { updateMask: { fieldPaths: ['code', 'patientUid', 'count', 'updatedAt'] },
                currentDocument: { updateTime: redemptionDoc.updateTime } }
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
      if (commit.ok) {
        // Generic new-order push to the pharmacy's devices (locked
        // phone included), fired only after the atomic commit landed.
        // No patient/items/total in the payload; best-effort, sweep
        // backstop dedupes on the identical key.
        import('./_pushCore.js').then((push) => {
          push.notifyPharmacyInBackground(context, env, 'new-order',
            { id: orderId, pharmacyId: input.pharmacyId }, fetchFn);
        }).catch(() => {});
        return reply({
          ok: true,
          // Display shape only: stored order has no chat; the messages
          // ride back so the patient's screen shows the opening line
          // before the chat listener echoes it.
          order: { ...order, chat: chat.messages, chatExpiresAt: chat.chatExpiresAt },
          contactSaved: Boolean(input.contact),
          ...(gate.notice ? { trustNotice: gate.notice } : {}),
          ...(gate.prepayRequired ? { prepayRequired: true } : {}),
          message: gate.prepayRequired
            ? 'تم إرسال الطلب للصيدلية. الدفع مقدم بالتحويل: بيانات التحويل هتظهر بعد قبول الصيدلية وتأكيد الإجمالي، والتوصيل بيخرج بعد تأكيد الاستلام.'
            : 'تم إرسال الطلب للصيدلية.',
        }, 200, headers);
      }
      if (commit.status !== 409 && commit.status !== 400)
        throw err('ORDER_CREATE_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي، والطلب ما اتبعتش.');
      // Conflict: with an idempotency key the order may have landed
      // from a parallel retry — return it instead of duplicating.
      if (idempotentOrderId) {
        const existingDoc = await fsGet(`commerceOrders/${encodeURIComponent(orderId)}`);
        if (existingDoc) {
          const existing = { id: orderId, ...decodeFields(existingDoc.fields) };
          if (String(existing.patientUid || '') === claims.uid
              && String(existing.fingerprint || '') === fingerprint)
            return reply({
              ok: true, already: true, order: existing,
              contactSaved: existing.contactStatus === 'saved',
              message: 'الطلب ده اتبعت قبل كده بنفس المفتاح، ومفيش طلب مكرر اتعمل.',
            }, 200, headers);
          throw err('IDEMPOTENCY_KEY_REUSED', 409, 'مفتاح منع التكرار ده اتستخدم لطلب مختلف، حدّث الصفحة وجرّب تاني.');
        }
      }
    }
    throw err('CONFLICT', 409, 'حصل تعارض أثناء إرسال الطلب، جرّب تاني. مفيش طلب مكرر اتبعت.');
  } catch (e) {
    // A revoked/disabled session gets its 401 even when another check
    // failed first while the revocation lookup was still in flight.
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message)) {
      const h = e.retryAfterSec ? { ...headers, 'Retry-After': String(e.retryAfterSec) } : headers;
      return reply({ ok: false, error: e.code, message: e.message,
        ...(e.existingOrderId ? { existingOrderId: e.existingOrderId } : {}) }, e.status, h);
    }
    return reply({ ok: false, error: 'ORDER_CREATE_UNAVAILABLE', message: 'خدمة الطلبات مش متاحة دلوقتي، ومفيش حاجة اتبعتت.' }, 503, headers);
  }
}

export const makeCreateHandlers = (kind) => ({
  onRequestOptions: orderCreateOptions,
  onRequestPost: (context) => handleCreate(kind, context),
});
