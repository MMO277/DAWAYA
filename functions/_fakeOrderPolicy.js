/**
 * Fake-order policy (pure, shared by the trusted endpoints).
 *
 * Goal: make fake / abandoned orders expensive for the abuser without
 * punishing an honest patient for a pharmacy or courier mistake, and
 * without ever reading customer-pharmacy chat or prescription threads.
 * Everything here is a pure function of structured order metadata
 * (stage, reason code, evidence counters, trust events) so it can be
 * unit-tested without Firestore.
 *
 * Policy summary
 *  - Contact: an Egyptian mobile (normalized) + a real address are
 *    validated server-side and stored atomically with the order.
 *  - Cancel by stage: pending/seen/awaiting_customer = free cancel
 *    (stock restored once); ready/partial_ready/picked_up = a
 *    cancellation *request* the pharmacy decides (the order is already
 *    prepared / with the courier); delivered/terminal = no cancel.
 *  - Address edit: free until dispatch (picked_up); after dispatch the
 *    contact document is the frozen dispatch snapshot.
 *  - Failed delivery: structured reason codes with a fault owner
 *    (patient / pharmacy / courier / unknown), evidence requirements
 *    for patient-fault reasons, retry or return (restock exactly
 *    once), and a patient dispute path that holds the points until a
 *    human reviews. Points are never applied from chat/Rx content.
 *  - Trust levels from counted points (90-day window):
 *      0-1 normal · 2-3 warning · 4-5 restricted (1 active order)
 *      6-9 prepay (transfer + receipt confirmed before dispatch)
 *      >=10 manual review (new orders held until a human decides)
 *    Suspension ("ban") is manual-only, after review — never automatic.
 *  - Delivery fee: patient-fault failure after dispatch = the patient
 *    owes the delivery fee (recorded, never auto-charged; Dawaya has
 *    no gateway). Pharmacy/courier fault or pre-dispatch cancel = the
 *    patient owes nothing and a prepaid transfer is refunded in full.
 *  - Pending orders expire after PENDING_TTL_MS without a pharmacy
 *    response: no points, no fee, prepaid money refunded.
 */

export const PENDING_TTL_MS = 2 * 60 * 60 * 1000; // pharmacy response window
export const POINTS_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
export const DUPLICATE_WINDOW_MS = 15 * 60 * 1000;
export const DISPUTE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const round2 = (n) => Math.round(n * 100) / 100;
export const policyError = (code, status, message) => {
  const e = new Error(message); e.code = code; e.status = status; return e;
};
const err = policyError;

/* ---------- Egyptian mobile + delivery contact ---------- */
/**
 * Normalize an Egyptian mobile to national (01xxxxxxxxx) + E.164 form.
 * Accepts Arabic-Indic digits, spaces/dashes, +20 / 0020 / 20 prefixes.
 * Returns null for anything that is not a real Egyptian mobile prefix
 * (010/011/012/015) — landlines and short numbers are rejected.
 */
export function normalizeEgyptianMobile(raw) {
  let s = String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[\s\-().]/g, '');
  if (s.startsWith('+20')) s = `0${s.slice(3)}`;
  else if (s.startsWith('0020')) s = `0${s.slice(4)}`;
  else if (/^20(1[0125]\d{8})$/.test(s)) s = `0${s.slice(2)}`;
  else if (/^1[0125]\d{8}$/.test(s)) s = `0${s}`;
  if (!/^01[0125]\d{8}$/.test(s)) return null;
  return { national: s, e164: `+2${s}` };
}

const cleanText = (v, max) => String(v || '')
  .replace(/[\u0000-\u001F\u007F<>]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);

/**
 * Validate the delivery contact the patient sends with the order.
 * Address must be a real, deliverable description (not "x", not only
 * digits/punctuation). GPS is optional "lat,lng" inside Egypt's bounds.
 */
export function validateDeliveryContact(contact) {
  if (!isMap(contact))
    throw err('CONTACT_REQUIRED', 422, 'لازم رقم موبايل وعنوان توصيل عشان الطلب يتبعت.');
  for (const k of Object.keys(contact))
    if (!['phone', 'address', 'gps'].includes(k))
      throw err('INVALID_INPUT', 400, `حقل غير مسموح في بيانات التوصيل: ${k}`);
  const phone = normalizeEgyptianMobile(contact.phone);
  if (!phone)
    throw err('PHONE_INVALID', 422, 'رقم الموبايل مش رقم مصري سليم (لازم يبدأ بـ010 أو 011 أو 012 أو 015 ويكون 11 رقم).');
  const address = cleanText(contact.address, 500);
  const letters = (address.match(/[\u0600-\u06FFa-zA-Z]/g) || []).length;
  if (address.length < 10 || letters < 6)
    throw err('ADDRESS_INVALID', 422, 'العنوان قصير زيادة عن اللزوم — اكتب المحافظة والمنطقة والشارع ورقم العمارة/علامة مميزة عشان المندوب يوصلك.');
  let gps = '';
  if (contact.gps !== undefined && String(contact.gps).trim()) {
    const m = String(contact.gps).trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    const lat = m ? Number(m[1]) : NaN, lng = m ? Number(m[2]) : NaN;
    // Egypt bounding box (generous): a GPS pin outside it is a typo/fake.
    if (!m || lat < 21.5 || lat > 32 || lng < 24.5 || lng > 37)
      throw err('GPS_INVALID', 422, 'موقع GPS مش سليم أو بره مصر، شيله أو حدّده تاني.');
    gps = `${round2(lat * 1e6) / 1e6},${round2(lng * 1e6) / 1e6}`;
  }
  return { phone: phone.national, phoneE164: phone.e164, address, ...(gps ? { gps } : {}) };
}

/* ---------- stages: cancel / address edit ---------- */
export const ACTIVE_STATUSES = ['pending', 'seen', 'awaiting_customer', 'ready', 'partial_ready', 'picked_up'];
export const TERMINAL_STATUSES = [
  'delivered', 'cancelled', 'rejected', 'customer_declined',
  'returned', 'partial_return', 'expired',
];

/** What a patient cancel means at each stage. */
export function cancelPolicyForStatus(status) {
  const s = String(status || '');
  if (['pending', 'seen'].includes(s))
    return { action: 'cancel_free', stage: 'before_acceptance', points: 0, feeResponsibility: 'none' };
  if (s === 'awaiting_customer')
    return { action: 'cancel_free', stage: 'awaiting_customer', points: 0, feeResponsibility: 'none' };
  if (['ready', 'partial_ready'].includes(s))
    return { action: 'cancellation_request', stage: 'prepared', pointsIfApproved: 1, feeResponsibility: 'none' };
  if (s === 'picked_up')
    return { action: 'cancellation_request', stage: 'dispatched', pointsIfApproved: 2, feeResponsibility: 'patient' };
  return { action: 'not_allowed', stage: s || 'unknown', points: 0, feeResponsibility: 'none' };
}

/** Address/phone edits are free until the courier has the order. */
export function addressEditPolicyForStatus(status) {
  const s = String(status || '');
  if (['pending', 'seen', 'awaiting_customer', 'ready', 'partial_ready'].includes(s))
    return { allowed: true, frozen: false };
  if (s === 'picked_up')
    return { allowed: false, frozen: true, reason: 'dispatched' };
  return { allowed: false, frozen: true, reason: 'terminal' };
}

export const isPendingExpired = (order, now) =>
  ['pending', 'seen'].includes(String(order?.status || ''))
  && Number(order?.expiresAt) > 0 && now > Number(order.expiresAt);

/* ---------- failed delivery: structured reasons ---------- */
/**
 * fault: who the failure is attributed to. Patient-fault reasons carry
 * points and delivery-fee responsibility, and require evidence so a
 * pharmacy/courier cannot farm points onto a patient. Pharmacy/courier
 * fault never points the patient and the fee is theirs.
 */
export const FAILED_DELIVERY_REASONS = {
  patient_unreachable: {
    labelAr: 'العميل مش بيرد على الموبايل', fault: 'patient', points: 2,
    evidence: 'calls_or_wait', // >=2 call attempts OR >=10 min wait
  },
  patient_refused: {
    labelAr: 'العميل رفض الاستلام عند الباب', fault: 'patient', points: 3,
    evidence: 'note',
  },
  patient_refused_payment: {
    labelAr: 'العميل رفض يدفع عند الاستلام', fault: 'patient', points: 3,
    evidence: 'note',
  },
  wrong_address: {
    labelAr: 'العنوان غلط / مش موجود', fault: 'patient', points: 2,
    evidence: 'calls_or_wait',
  },
  wrong_phone: {
    labelAr: 'رقم الموبايل غلط / مش بتاع العميل', fault: 'patient', points: 2,
    evidence: 'calls_or_wait',
  },
  address_inaccessible: {
    labelAr: 'العنوان مقفول / مفيش حد يستلم', fault: 'patient', points: 1,
    evidence: 'wait',
  },
  pharmacy_wrong_items: {
    labelAr: 'الصيدلية جهّزت أصناف غلط', fault: 'pharmacy', points: 0, evidence: 'none',
  },
  pharmacy_late: {
    labelAr: 'التجهيز/التوصيل اتأخر عن المعاد المتفق عليه', fault: 'pharmacy', points: 0, evidence: 'none',
  },
  medicine_damaged: {
    labelAr: 'الدواء وصل تالف/مكسور', fault: 'pharmacy', points: 0, evidence: 'none',
  },
  courier_no_show: {
    labelAr: 'المندوب ما راحش للعميل', fault: 'courier', points: 0, evidence: 'none',
  },
  courier_wrong_address: {
    labelAr: 'المندوب راح عنوان غلط رغم إن العنوان المسجل سليم', fault: 'courier', points: 0, evidence: 'none',
  },
  other: {
    labelAr: 'سبب تاني (يحتاج مراجعة)', fault: 'unknown', points: 0, evidence: 'note',
  },
};

export function validateFailedDeliveryInput(body) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  for (const k of Object.keys(body))
    if (!['reasonCode', 'note', 'callAttempts', 'waitedMinutes', 'action'].includes(k))
      throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
  const reasonCode = String(body.reasonCode || '');
  const reason = FAILED_DELIVERY_REASONS[reasonCode];
  if (!reason)
    throw err('REASON_CODE_INVALID', 422, 'اختار سبب فشل التوصيل من القائمة.');
  const action = String(body.action || 'return');
  if (!['return', 'retry'].includes(action))
    throw err('INVALID_INPUT', 400, 'إجراء فشل التوصيل لازم يكون إعادة محاولة أو مرتجع.');
  const note = cleanText(body.note, 300);
  const callAttempts = body.callAttempts === undefined ? 0 : Number(body.callAttempts);
  const waitedMinutes = body.waitedMinutes === undefined ? 0 : Number(body.waitedMinutes);
  if (!Number.isInteger(callAttempts) || callAttempts < 0 || callAttempts > 50
      || !Number.isFinite(waitedMinutes) || waitedMinutes < 0 || waitedMinutes > 600)
    throw err('INVALID_INPUT', 400, 'بيانات محاولات الاتصال/الانتظار مش سليمة.');
  // Evidence gate: patient-fault points/fees need proof of a real attempt.
  if (reason.evidence === 'calls_or_wait' && !(callAttempts >= 2 || waitedMinutes >= 10))
    throw err('EVIDENCE_REQUIRED', 422, 'قبل تسجيل فشل توصيل على العميل لازم محاولتين اتصال على الأقل أو انتظار 10 دقايق عند العنوان.');
  if (reason.evidence === 'wait' && !(waitedMinutes >= 5 || callAttempts >= 1))
    throw err('EVIDENCE_REQUIRED', 422, 'قبل تسجيل فشل توصيل على العميل لازم انتظار 5 دقايق أو محاولة اتصال على الأقل.');
  if (reason.evidence === 'note' && note.length < 5)
    throw err('EVIDENCE_REQUIRED', 422, 'اكتب ملحوظة قصيرة توضح اللي حصل عند الباب.');
  return { reasonCode, reason, action, note, callAttempts, waitedMinutes };
}

/** Who bears the delivery fee for an outcome. Never auto-charged. */
export function deliveryFeeResponsibility({ fault, stage }) {
  if (fault === 'patient' && stage === 'dispatched') return 'patient';
  if (fault === 'pharmacy') return 'pharmacy';
  if (fault === 'courier') return 'courier';
  return 'none';
}

/**
 * Refund state for money already transferred to the pharmacy.
 * Dawaya never holds the money: refund_due means the pharmacy owes the
 * patient a manual transfer back, confirmed via refund-confirm.
 */
export function refundStateFor({ payment, total, deliveryFee, fault, stage, outcome }) {
  const p = isMap(payment) ? payment : {};
  // proof_needs_clearer still counts as money reported sent (only the
  // screenshot was unclear); proof_rejected is the pharmacy saying the
  // transfer was not accepted, so no refund is auto-asserted.
  const paid = ['receipt_confirmed', 'transfer_reported', 'proof_needs_clearer'].includes(p.status);
  const amount = round2(Math.max(0, Number(total) || 0));
  const fee = round2(Math.max(0, Number(deliveryFee) || 0));
  if (!paid || p.method === 'cash' || amount <= 0)
    return { state: 'none', amount: 0, outcome };
  if (fault === 'patient' && stage === 'dispatched' && fee > 0 && amount > fee)
    return { state: 'refund_due_minus_delivery_fee', amount: round2(amount - fee), deliveryFeeKept: fee, outcome };
  return { state: 'refund_due', amount, outcome };
}

/* ---------- trust record (server-only) ---------- */
export function emptyTrust(uid, now) {
  return {
    patientUid: uid, points: 0, level: 'normal', events: [],
    activeOrderIds: [], recentFingerprints: [],
    phoneVerified: false, createdAt: now, updatedAt: now,
  };
}

export function countedPoints(trust, now) {
  const events = Array.isArray(trust?.events) ? trust.events : [];
  return events.reduce((sum, e) => {
    if (!isMap(e) || e.state !== 'counted') return sum;
    if (Number(e.at) > 0 && now - Number(e.at) > POINTS_WINDOW_MS) return sum;
    return sum + Math.max(0, Number(e.points) || 0);
  }, 0);
}

export function levelForPoints(points) {
  if (points >= 10) return 'manual_review';
  if (points >= 6) return 'prepay';
  if (points >= 4) return 'restricted';
  if (points >= 2) return 'warning';
  return 'normal';
}

/**
 * Effective level: a manual decision (restrict / prepay / suspend,
 * after review) wins while it is in force; otherwise the level is
 * derived from counted points. Suspension is never derived.
 */
export function effectiveTrust(trust, now) {
  const points = countedPoints(trust, now);
  const manual = isMap(trust?.manual) ? trust.manual : null;
  const manualActive = manual && ['restricted', 'prepay', 'suspended'].includes(String(manual.level || ''))
    && (!Number(manual.until) || now < Number(manual.until));
  const level = manualActive ? String(manual.level) : levelForPoints(points);
  return {
    points, level,
    manual: manualActive ? manual : null,
    phoneVerified: trust?.phoneVerified === true,
    suspended: level === 'suspended',
    reviewRequired: level === 'manual_review',
    prepayRequired: level === 'prepay',
  };
}

export const MAX_ACTIVE_BY_LEVEL = {
  normal: 5, warning: 3, restricted: 1, prepay: 2, manual_review: 0, suspended: 0,
};

/**
 * Gate a new order against the trust record. Throws coded errors the
 * patient can act on; returns the limits/stamps for an allowed order.
 * An unverified phone caps active orders at 3 even for a clean record:
 * phone confirmation (Firebase phone auth) is what lifts the cap.
 */
export function trustGateForOrder(trust, { paymentMethod, phoneVerified, activeCount, hasRx, now }) {
  const eff = effectiveTrust(trust, now);
  if (eff.suspended)
    throw err('ACCOUNT_SUSPENDED', 403, 'حسابك موقوف عن الطلبات بعد مراجعة طلبات سابقة ما اتسلمتش. كلّم دعم دوايا لو شايف إن ده غلط.');
  if (eff.reviewRequired)
    throw err('TRUST_REVIEW_REQUIRED', 403, 'طلبات جديدة متوقفة مؤقتًا لحد ما نراجع طلبات سابقة ما اتسلمتش. المراجعة دي لحماية الصيدليات، ولو فيه غلط هيتصلح.');
  const verified = phoneVerified === true || eff.phoneVerified;
  let maxActive = MAX_ACTIVE_BY_LEVEL[eff.level] ?? 5;
  if (!verified) maxActive = Math.min(maxActive, 3);
  if (Number(activeCount) >= maxActive)
    throw err('ACTIVE_ORDER_LIMIT', 409,
      `عندك ${activeCount} طلب لسه شغال، والحد المسموح دلوقتي ${maxActive}. استنى طلب يخلص أو الغي طلب لسه ما اتقبلش، وبعدين اطلب تاني.`);
  // Prepay level (or a manual prepay decision): cash is closed; the
  // patient transfers to the pharmacy and receipt must be confirmed
  // before dispatch. Restricted + Rx lines also prepay: prescription
  // medicine is exactly what a fake order wastes most.
  const prepayRequired = eff.level === 'prepay'
    || (eff.level === 'restricted' && hasRx === true);
  if (prepayRequired && paymentMethod === 'cash')
    throw err('PREPAY_REQUIRED', 422,
      'بسبب طلبات سابقة ما اتسلمتش، الطلب ده لازم يتدفع مقدمًا بتحويل للصيدلية (فودافون كاش/إنستاباي) ومش كاش عند الاستلام. لو الصيدلية دي مش مفعّلة تحويل، اختار صيدلية تانية.');
  const notice = eff.level === 'warning'
    ? 'تنبيه: عندك طلبات سابقة ما اتسلمتش. تكرارها هيقيّد طلباتك أو يخلي الدفع مقدمًا.'
    : eff.level === 'restricted'
      ? 'طلباتك مقيدة مؤقتًا بسبب طلبات سابقة ما اتسلمتش: طلب واحد شغال في المرة.'
      : eff.level === 'prepay'
        ? 'الدفع المقدم مطلوب مؤقتًا بسبب طلبات سابقة ما اتسلمتش، لحد ما سجلك يتحسن.'
        : '';
  return { ...eff, phoneVerified: verified, maxActive, prepayRequired, notice };
}

/** Append a trust event and recompute the stored snapshot. */
export function applyTrustEvent(trust, event, now) {
  const base = isMap(trust) ? trust : emptyTrust(String(event?.patientUid || ''), now);
  const events = [...(Array.isArray(base.events) ? base.events : []), {
    at: now, state: 'counted', points: 0, ...event,
  }].slice(-60);
  const next = { ...base, events, updatedAt: now };
  const eff = effectiveTrust(next, now);
  next.points = eff.points;
  next.level = eff.level;
  return next;
}

/** Duplicate = same pharmacy + same lines, still active, just placed. */
export function orderFingerprint({ pharmacyId, items, customItems }) {
  const lines = (Array.isArray(items) ? items : [])
    .map((it) => `${it.medId}:${it.unit}:${it.qty}`).sort().join('|');
  const custom = (Array.isArray(customItems) ? customItems : [])
    .map((it) => `${String(it.name || '').trim().toLowerCase()}:${it.qty}`).sort().join('|');
  return `${String(pharmacyId || '')}#${lines}#${custom}`;
}

export function findDuplicateOrder(recentFingerprints, fingerprint, activeOrderIds, now) {
  const active = new Set(activeOrderIds || []);
  return (Array.isArray(recentFingerprints) ? recentFingerprints : [])
    .find((r) => isMap(r) && r.fingerprint === fingerprint
      && active.has(String(r.orderId || ''))
      && now - Number(r.at || 0) < DUPLICATE_WINDOW_MS) || null;
}
