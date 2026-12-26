/**
 * Owner/admin pharmacy follow-up and lifecycle control.
 *
 * POST /api/admin/pharmacy-control
 *   { action: 'summary', days?: 1..90 }
 *   { action: 'set_status', pharmacyId, decision, reason, confirmName? }
 *
 * Privacy contract:
 * - Summary reads only pharmacy registry fields and a field-masked
 *   projection of commerceOrders (pharmacyId/status/money/timestamps).
 * - It never selects or returns chat, prescription threads/images,
 *   patient identity/contact, order items, payment identifiers,
 *   inventory, cost prices, or linking secrets.
 * - Lifecycle changes are server-side and audited. Archive/remove-trial
 *   is a soft removal: public/commerce access stops and staff access is
 *   revoked, while orders, money records and audit history are retained.
 */
import {
  OrderFlowError, verifyIdToken, checkNotRevoked, googleAccessToken,
  decodeFields, encodeFields, enforceRateLimit, isAllowedOrigin,
  ALLOWED_PROJECTS,
} from './_orderFlowCore.js';

const err = (code, status, msg) => new OrderFlowError(code, status, msg);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const ADMIN_ROLES = new Set(['admin', 'super_admin', 'owner']);
export const PHARMACY_CONTROL_DECISIONS = ['suspend', 'reactivate', 'archive', 'remove_trial'];
export const ACTIVE_ORDER_STATUSES = [
  'pending', 'seen', 'awaiting_customer', 'ready', 'partial_ready', 'picked_up',
];
export const ACTIVE_RX_STATUSES = ['waiting_pharmacist', 'quoted'];
const TENANT_STAFF_ROLES = new Set([
  'pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'pharmacy_employee',
]);
const cleanText = (value, max) => String(value || '')
  .replace(/[\u0000-\u001F\u007F<>]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
export const pharmacyDisplayName = (...records) => {
  for (const record of records) {
    const name = cleanText(record?.nameAr || record?.name || record?.nameEn, 200);
    if (name) return name;
  }
  return '';
};
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function validatePharmacyControlBody(body) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  if (body.action === 'summary') {
    for (const k of Object.keys(body))
      if (!['action', 'days', 'refresh'].includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
    const days = body.days === undefined ? 30 : body.days;
    if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 90)
      throw err('INVALID_INPUT', 400, 'فترة المتابعة لازم تكون رقمًا صحيحًا من يوم لـ90 يوم.');
    if (body.refresh !== undefined && typeof body.refresh !== 'boolean')
      throw err('INVALID_INPUT', 400, 'طلب تحديث الأرقام غير صالح.');
    return { action: 'summary', days, refresh: body.refresh === true };
  }
  if (body.action !== 'set_status')
    throw err('INVALID_INPUT', 400, 'إجراء إدارة الصيدلية غير صالح.');
  for (const k of Object.keys(body))
    if (!['action', 'pharmacyId', 'decision', 'reason', 'confirmName'].includes(k))
      throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
  const pharmacyId = String(body.pharmacyId || '').trim();
  if (!pharmacyId || pharmacyId.length > 200 || pharmacyId.includes('/'))
    throw err('INVALID_INPUT', 400, 'كود الصيدلية غير صالح.');
  if (!PHARMACY_CONTROL_DECISIONS.includes(body.decision))
    throw err('INVALID_INPUT', 400, 'قرار حالة الصيدلية غير صالح.');
  if (typeof body.reason !== 'string' || body.reason.length > 300)
    throw err('INVALID_INPUT', 400, 'سبب الإجراء لازم يكون نصًا واضحًا لا يزيد عن 300 حرف.');
  const reason = cleanText(body.reason, 300);
  if (reason.length < 3)
    throw err('INVALID_INPUT', 400, 'اكتب سبب واضح للإجراء عشان يتسجل في سجل الإدارة.');
  if (body.confirmName !== undefined && typeof body.confirmName !== 'string')
    throw err('INVALID_INPUT', 400, 'تأكيد اسم الصيدلية غير صالح.');
  return {
    action: 'set_status', pharmacyId, decision: body.decision, reason,
    confirmName: cleanText(body.confirmName, 200),
  };
}

function emptyMetrics() {
  return {
    orders: 0, activeOrders: 0, deliveredOrders: 0, partialReturnOrders: 0,
    cancelledOrders: 0, rejectedOrders: 0, returnedOrders: 0, activeRxThreads: 0,
    failedDeliveryOrders: 0, revenueEgp: 0, averageDeliveredEgp: 0,
    lastOrderAt: 0, lastDeliveredAt: 0,
  };
}

/**
 * Aggregate only the masked order projection. Revenue is money attached
 * to delivered / partially delivered orders (collectedCash is adjusted
 * server-side for partial returns). It is operational follow-up, not a
 * substitute for the pharmacy's accounting ledger.
 */
export function aggregatePharmacyOrders(orders) {
  const byPharmacy = new Map();
  for (const raw of Array.isArray(orders) ? orders : []) {
    const pharmacyId = String(raw?.pharmacyId || '');
    if (!pharmacyId) continue;
    const m = byPharmacy.get(pharmacyId) || emptyMetrics();
    const status = String(raw.status || '');
    m.orders += 1;
    if (ACTIVE_ORDER_STATUSES.includes(status)) m.activeOrders += 1;
    if (status === 'delivered') m.deliveredOrders += 1;
    if (status === 'partial_return') m.partialReturnOrders += 1;
    if (status === 'cancelled' || status === 'customer_declined' || status === 'expired')
      m.cancelledOrders += 1;
    if (status === 'rejected') m.rejectedOrders += 1;
    if (status === 'returned') m.returnedOrders += 1;
    if (raw.deliveryFailure?.state) m.failedDeliveryOrders += 1;
    if (status === 'delivered' || status === 'partial_return') {
      const payment = isMap(raw.payment) ? raw.payment : null;
      const transferUnconfirmed = payment
        && ['vodafone_cash', 'instapay'].includes(String(payment.method || ''))
        && String(payment.status || '') !== 'receipt_confirmed';
      let amount = transferUnconfirmed ? 0 : Number(raw.collectedCash ?? raw.total ?? 0);
      const refund = isMap(payment?.refund) ? payment.refund : null;
      if (refund && String(refund.state || '').startsWith('refund_due'))
        amount -= Math.max(0, Number(refund.amount) || 0);
      if (Number.isFinite(amount) && amount > 0) m.revenueEgp = round2(m.revenueEgp + amount);
      m.lastDeliveredAt = Math.max(m.lastDeliveredAt, Number(raw.deliveredAt || raw.updatedAt || 0) || 0);
    }
    m.lastOrderAt = Math.max(m.lastOrderAt, Number(raw.createdAt || 0) || 0);
    byPharmacy.set(pharmacyId, m);
  }
  for (const m of byPharmacy.values()) {
    const completed = m.deliveredOrders + m.partialReturnOrders;
    m.averageDeliveredEgp = completed ? round2(m.revenueEgp / completed) : 0;
  }
  return byPharmacy;
}

export function mergePharmacyRegistry(partners, commercePharmacies, metricsById, pharmacyRecords = []) {
  const rows = new Map();
  const ensure = (id) => {
    if (!rows.has(id)) rows.set(id, {
      pharmacyId: id, name: '', city: '', partnershipStatus: '', verificationStatus: '',
      publicationStatus: '', visibilityStatus: '', operatingStatus: '',
      hasPartnerRecord: false, hasCommerceRecord: false, hasPharmacyRecord: false, updatedAt: 0,
      metrics: emptyMetrics(),
    });
    return rows.get(id);
  };
  for (const p of Array.isArray(partners) ? partners : []) {
    const id = String(p?.id || '');
    if (!id) continue;
    const r = ensure(id);
    r.hasPartnerRecord = true;
    r.name = pharmacyDisplayName(p) || r.name;
    r.partnershipStatus = String(p.partnershipStatus || r.partnershipStatus);
    r.verificationStatus = String(p.verificationStatus || r.verificationStatus);
    r.publicationStatus = String(p.publicationStatus || r.publicationStatus);
    r.visibilityStatus = String(p.visibilityStatus || r.visibilityStatus);
    r.updatedAt = Math.max(r.updatedAt, Date.parse(p.updatedAtIso || '') || 0);
  }
  for (const c of Array.isArray(commercePharmacies) ? commercePharmacies : []) {
    const id = String(c?.canonicalPharmacyId || c?.id || '');
    if (!id) continue;
    const r = ensure(id);
    r.hasCommerceRecord = true;
    r.name = r.name || pharmacyDisplayName(c);
    r.city = String(c.city || r.city);
    // A stale active commerce record must not hide a partner suspension,
    // and a stale active partner record must not hide a commerce closure.
    const blocked = ['suspended', 'archived', 'inactive', 'expired', 'rejected'];
    if (!blocked.includes(r.partnershipStatus) || blocked.includes(String(c.partnershipStatus || '')))
      r.partnershipStatus = String(c.partnershipStatus || r.partnershipStatus);
    if (r.verificationStatus !== 'verified')
      r.verificationStatus = String(c.verificationStatus || r.verificationStatus);
    r.operatingStatus = String(c.operatingStatus || r.operatingStatus);
    r.updatedAt = Math.max(r.updatedAt, Number(c.updatedAt || 0) || 0);
  }
  for (const rec of Array.isArray(pharmacyRecords) ? pharmacyRecords : []) {
    const id = String(rec?.canonicalPharmacyId || rec?.id || '');
    if (!id) continue;
    const r = ensure(id);
    r.hasPharmacyRecord = true;
    r.name = r.name || pharmacyDisplayName(rec);
    r.city = r.city || String(rec.city || rec.area || '');
    const recStatus = String(rec.partnershipStatus || rec.status || '');
    const blocked = ['suspended', 'archived', 'inactive', 'expired', 'rejected', 'trial_ended'];
    if (!r.partnershipStatus || blocked.includes(recStatus)) {
      r.partnershipStatus = recStatus === 'approved' ? 'active' : recStatus;
    }
    if (r.verificationStatus !== 'verified')
      r.verificationStatus = String(rec.verificationStatus || (recStatus === 'approved' ? 'verified' : r.verificationStatus));
    r.updatedAt = Math.max(r.updatedAt, Date.parse(rec.updatedAtIso || '') || Number(rec.updatedAt || 0) || 0);
  }
  for (const [id, metrics] of metricsById || []) if (rows.has(id)) rows.get(id).metrics = metrics;
  return [...rows.values()].sort((a, b) =>
    b.metrics.activeOrders - a.metrics.activeOrders
    || b.metrics.revenueEgp - a.metrics.revenueEgp
    || a.name.localeCompare(b.name, 'ar'));
}

/**
 * Pure lifecycle planner. The handler applies every patch in one commit,
 * together with staff-access revocation and the audit record.
 */
export function planPharmacyControl({
  pharmacyId, decision, reason, confirmName, partner, commerce, pharmacyRecord = null,
  activeOrderCount = 0, activeRxCount = 0, actorUid, actorRole = 'owner', now,
}) {
  if (!partner && !commerce && !pharmacyRecord)
    throw err('PHARMACY_NOT_FOUND', 404, 'الصيدلية دي مش موجودة في سجل دوايا.');
  const name = pharmacyDisplayName(partner, commerce, pharmacyRecord) || pharmacyId;
  const verified = partner?.verificationStatus === 'verified'
    || commerce?.verificationStatus === 'verified'
    || pharmacyRecord?.verificationStatus === 'verified'
    || pharmacyRecord?.status === 'approved';
  reason = cleanText(reason, 300);
  const stamp = {
    lifecycleDecision: decision, lifecycleReason: reason,
    lifecycleBy: actorUid, lifecycleAt: now,
  };

  if ((decision === 'archive' || decision === 'remove_trial') && activeRxCount > 0)
    throw err(
      'ACTIVE_RX_EXIST', 409,
      `لسه فيه ${activeRxCount} روشتة مفتوحة عند الصيدلية. أوقف استقبال طلبات وروشتات جديدة الأول، وبعد ما الروشتات المفتوحة تخلص تقدر تنهي التجربة أو تأرشفها.`,
    );
  if ((decision === 'archive' || decision === 'remove_trial') && activeOrderCount > 0)
    throw err(
      'ACTIVE_ORDERS_EXIST', 409,
      `لسه فيه ${activeOrderCount} طلب شغال عند الصيدلية. أوقف استقبال طلبات جديدة الأول، وبعد ما الطلبات الشغالة تخلص أو تتلغي وتتسوى تقدر تنهي التجربة أو تأرشفها.`,
    );
  if ((decision === 'archive' || decision === 'remove_trial') && cleanText(confirmName, 200) !== name)
    throw err('CONFIRM_NAME_MISMATCH', 400, 'اكتب اسم الصيدلية بالظبط للتأكيد قبل الإزالة أو الأرشفة.');
  if (decision === 'reactivate' && !verified)
    throw err('PHARMACY_NOT_VERIFIED', 409, 'الصيدلية دي مش موثقة، فمش هينفع تتفعل قبل مراجعة الترخيص واعتمادها.');
  const currentStatuses = [
    partner?.partnershipStatus, commerce?.partnershipStatus,
    pharmacyRecord?.partnershipStatus, pharmacyRecord?.status,
  ].map((v) => String(v || ''));
  const isArchived = currentStatuses.some((v) => ['archived', 'trial_ended'].includes(v))
    || Boolean(partner?.revokedOwnerUid);
  const isActive = currentStatuses.some((v) => ['active', 'approved'].includes(v)) && !isArchived;
  if (decision === 'suspend' && currentStatuses.some((v) => v === 'suspended'))
    throw err('PHARMACY_ALREADY_SUSPENDED', 409, 'الصيدلية دي موقوفة أصلًا.');
  if ((decision === 'archive' || decision === 'remove_trial')
      && !currentStatuses.some((v) => ['suspended', 'inactive'].includes(v)))
    throw err(
      'SUSPEND_BEFORE_REMOVAL', 409,
      'أوقف الصيدلية مؤقتًا الأول عشان ما تستقبلش طلبات أو روشتات جديدة، وبعد ما الشغل المفتوح يخلص تقدر تنهي التجربة أو تأرشفها بأمان.',
    );
  if ((decision === 'archive' || decision === 'remove_trial') && isActive)
    throw err(
      'SUSPEND_BEFORE_REMOVAL', 409,
      'أوقف الصيدلية مؤقتًا الأول عشان ما تستقبلش طلبات جديدة، وبعد ما الطلبات الشغالة تخلص تقدر تنهي التجربة أو تأرشفها بأمان.',
    );
  if (decision === 'reactivate' && isArchived)
    throw err(
      'PHARMACY_REMOVED', 409,
      'الصيدلية دي اتأرشفت أو انتهت تجربتها وصلاحيات فريقها اتلغت، فمش هينفع ترجع بزر إعادة التفعيل. لازم تتعين لها إدارة وصلاحيات من جديد الأول.',
    );
  if (decision === 'reactivate' && isActive)
    throw err('PHARMACY_ALREADY_ACTIVE', 409, 'الصيدلية دي نشطة أصلًا.');
  if (decision === 'reactivate' && !currentStatuses.some((v) => ['suspended', 'inactive'].includes(v)))
    throw err('PHARMACY_NOT_SUSPENDED', 409, 'إعادة التفعيل متاحة للصيدلية الموقوفة أو غير النشطة بس، بعد اعتمادها.');
  if (decision === 'suspend' && isArchived)
    throw err('PHARMACY_REMOVED', 409, 'الصيدلية دي مؤرشفة أو انتهت تجربتها أصلًا.');

  const patches = { partner: null, commerce: null, pharmacyRecord: null, application: null };
  if (decision === 'suspend') {
    if (partner) patches.partner = {
      partnershipStatus: 'suspended', publicationStatus: 'hidden',
      visibilityStatus: 'temporarily_suspended',
      visibility: { ...(partner.visibility || {}), showOnWebsite: false, temporarilySuspended: true },
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    if (commerce) patches.commerce = {
      partnershipStatus: 'suspended', operatingStatus: 'closed', updatedAt: now, ...stamp,
    };
    if (pharmacyRecord) patches.pharmacyRecord = {
      status: 'suspended', updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    patches.application = { status: 'suspended', adminDecisionReasonAr: reason, updatedAtIso: new Date(now).toISOString() };
  } else if (decision === 'reactivate') {
    if (partner) patches.partner = {
      partnershipStatus: 'active',
      // Reactivation never manufactures verification or publication. A
      // listing that was draft/hidden before suspension stays unpublished
      // until the normal partner review publishes it.
      publicationStatus: ['published', 'scheduled'].includes(String(partner.publicationStatus || ''))
        ? partner.publicationStatus : 'hidden',
      visibilityStatus: ['published', 'scheduled'].includes(String(partner.publicationStatus || ''))
        ? 'visible' : 'hidden',
      visibility: {
        ...(partner.visibility || {}),
        showOnWebsite: ['published', 'scheduled'].includes(String(partner.publicationStatus || '')),
        temporarilySuspended: false,
      },
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    if (commerce) patches.commerce = {
      partnershipStatus: 'active', operatingStatus: 'closed', updatedAt: now, ...stamp,
    };
    if (pharmacyRecord) patches.pharmacyRecord = {
      status: 'approved', updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    patches.application = { status: 'approved', adminDecisionReasonAr: reason, updatedAtIso: new Date(now).toISOString() };
  } else {
    const archived = decision === 'archive';
    if (partner) patches.partner = {
      partnershipStatus: 'archived', publicationStatus: 'archived',
      visibilityStatus: 'hidden',
      visibility: { ...(partner.visibility || {}), showOnWebsite: false, temporarilySuspended: false },
      archivedAtIso: partner.archivedAtIso || new Date(now).toISOString(),
      revokedOwnerUid: partner.revokedOwnerUid || String(partner.ownerUid || pharmacyRecord?.ownerUid || ''),
      ownerUid: '',
      trialEndedAtIso: archived ? (partner.trialEndedAtIso || '') : (partner.trialEndedAtIso || new Date(now).toISOString()),
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    if (commerce) patches.commerce = {
      partnershipStatus: 'archived', operatingStatus: 'closed',
      paymentMethods: Object.fromEntries(
        Object.keys(isMap(commerce.paymentMethods) ? commerce.paymentMethods : {})
          .map((k) => [k, false]),
      ),
      archivedAt: Number(commerce.archivedAt || 0) || now,
      trialEndedAt: archived ? Number(commerce.trialEndedAt || 0) : (Number(commerce.trialEndedAt || 0) || now),
      updatedAt: now, ...stamp,
    };
    if (pharmacyRecord) patches.pharmacyRecord = {
      // Existing pharmacy/application enums use archived; lifecycleDecision
      // and trialEndedAt preserve the remove-trial distinction.
      status: 'archived', ownerUid: '',
      revokedOwnerUid: pharmacyRecord.revokedOwnerUid || String(pharmacyRecord.ownerUid || partner?.ownerUid || ''),
      trialEndedAtIso: archived ? (pharmacyRecord.trialEndedAtIso || '') : (pharmacyRecord.trialEndedAtIso || new Date(now).toISOString()),
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    patches.application = {
      status: 'archived', adminDecisionReasonAr: reason, updatedAtIso: new Date(now).toISOString(),
    };
  }

  return {
    pharmacyId, name, decision, reason, patches,
    revokeStaffAccess: decision === 'archive' || decision === 'remove_trial',
    audit: {
      action: decision === 'suspend' ? 'partner_suspended'
        : decision === 'reactivate' ? 'partner_activated'
        : decision === 'archive' ? 'partner_archived' : 'partner_deactivated',
      partnerId: pharmacyId, partnerName: name,
      adminUid: actorUid, adminRole: actorRole, timestamp: now, timestampIso: new Date(now).toISOString(),
      summaryAr: `${decision === 'suspend' ? 'إيقاف' : decision === 'reactivate' ? 'إعادة تفعيل' : decision === 'archive' ? 'أرشفة' : 'إنهاء تجربة وإزالة'} صيدلية (${name}): ${reason}`,
      summaryEn: `Pharmacy ${decision}: ${name}`,
      changeDetails: { decision, reason, activeOrderCount, activeRxCount },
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

async function authedContext(context, fetchFn) {
  const { request, env = {} } = context;
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId))
    throw err('ADMIN_CONTROL_NOT_CONFIGURED', 503, 'خدمة إدارة الصيدليات لسه مش مهيأة.');
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
    throw err('ADMIN_CONTROL_NOT_CONFIGURED', 503, 'خدمة إدارة الصيدليات لسه مش مهيأة.');
  enforceRateLimit(`admin-pharmacy-ip:${request.headers.get('CF-Connecting-IP') || 'unknown'}`, 120);
  const auth = request.headers.get('Authorization') || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
  const raw = await request.text();
  if (raw.length > 4096) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
  let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
  const claims = await verifyIdToken(idToken, projectId, fetchFn);
  if (!claims) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  const input = validatePharmacyControlBody(body);
  enforceRateLimit(
    `admin-pharmacy-${input.action}-uid:${claims.uid}`,
    input.action === 'summary' ? 12 : 30,
  );
  if (!String(env.FIREBASE_WEB_API_KEY || '').trim())
    throw err('ADMIN_CONTROL_NOT_CONFIGURED', 503, 'خدمة إدارة الصيدليات لسه مش مهيأة.');
  const revokedP = checkNotRevoked(idToken, claims, env, fetchFn);
  revokedP.catch(() => {});
  const accessTokenP = googleAccessToken(sa, fetchFn);
  accessTokenP.catch(() => {});
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const fsGet = async (path) => {
    const resp = await fetchFn(`${base}/${path}`, {
      headers: { Authorization: `Bearer ${await accessTokenP}` },
    });
    if (resp.status === 404) return null;
    if (!resp.ok) { console.error('admin pharmacy control get failed', resp.status); throw err('ADMIN_CONTROL_UNAVAILABLE', 503, 'خدمة إدارة الصيدليات مش متاحة دلوقتي.'); }
    return resp.json();
  };
  const runQuery = async (structuredQuery) => {
    const resp = await fetchFn(`${base}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await accessTokenP}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!resp.ok) { console.error('admin pharmacy control query failed', resp.status); throw err('ADMIN_CONTROL_UNAVAILABLE', 503, 'خدمة إدارة الصيدليات مش متاحة دلوقتي.'); }
    const rows = await resp.json();
    return (Array.isArray(rows) ? rows : [])
      .filter((r) => r.document)
      .map((r) => ({
        id: String(r.document.name || '').split('/').pop(),
        name: r.document.name,
        updateTime: r.document.updateTime,
        data: decodeFields(r.document.fields),
      }));
  };
  const commit = async (writes) => {
    await revokedP;
    return fetchFn(`${base}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await accessTokenP}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
    });
  };
  return { projectId, body, input, claims, revokedP, fsGet, runQuery, commit };
}

const select = (fields) => ({ fields: fields.map((fieldPath) => ({ fieldPath })) });
const from = (collectionId) => [{ collectionId }];
const fieldFilter = (fieldPath, op, value) => ({
  fieldFilter: { field: { fieldPath }, op, value },
});

async function requireAdmin(ctx) {
  const roleRaw = await ctx.fsGet(`roles/${encodeURIComponent(ctx.claims.uid)}`);
  const role = decodeFields(roleRaw?.fields);
  if (role.active === false || !ADMIN_ROLES.has(String(role.role || '')))
    throw err('FORBIDDEN', 403, 'متابعة وإدارة الصيدليات لصاحب المنصة والإدارة بس.');
  return role;
}

const summaryCache = new Map(); // project:days -> { at, value, promise }
const SUMMARY_CACHE_MS = 60000;
export function resetAdminPharmacySummaryCacheForTests() { summaryCache.clear(); }

async function loadSummary(ctx, days) {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const [partners, commerce, pharmacyRecords, recentOrders, activeOrders, activeRxThreads] = await Promise.all([
    ctx.runQuery({
      from: from('partners'), limit: 1001,
      select: select(['nameAr', 'nameEn', 'name', 'partnershipStatus', 'verificationStatus',
        'publicationStatus', 'visibilityStatus', 'updatedAtIso', 'canonicalPharmacyId']),
    }),
    ctx.runQuery({
      from: from('commercePharmacies'), limit: 1001,
      select: select(['name', 'city', 'partnershipStatus', 'verificationStatus',
        'operatingStatus', 'updatedAt', 'canonicalPharmacyId', 'sourceApplicationId']),
    }),
    ctx.runQuery({
      from: from('pharmacies'), limit: 1001,
      select: select(['nameAr', 'nameEn', 'name', 'city', 'area', 'status', 'partnershipStatus',
        'verificationStatus', 'updatedAtIso', 'updatedAt', 'canonicalPharmacyId']),
    }),
    ctx.runQuery({
      from: from('commerceOrders'), limit: 5001,
      // Masked aggregate projection only. Payment state/refund state are
      // included so unconfirmed transfers/refunds are not called revenue;
      // no identifier, patient, item, chat or Rx field is selected.
      select: select(['pharmacyId', 'status', 'total', 'collectedCash', 'createdAt',
        'deliveredAt', 'updatedAt', 'payment.method', 'payment.status',
        'payment.refund.state', 'payment.refund.amount', 'deliveryFailure.state']),
      where: fieldFilter('createdAt', 'GREATER_THAN_OR_EQUAL', { integerValue: String(since) }),
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    }),
    ctx.runQuery({
      from: from('commerceOrders'), limit: 5001,
      select: select(['pharmacyId', 'status', 'createdAt']),
      where: fieldFilter('status', 'IN', {
        arrayValue: { values: ACTIVE_ORDER_STATUSES.map((stringValue) => ({ stringValue })) },
      }),
    }),
    ctx.runQuery({
      from: from('commerceRxThreads'), limit: 5001,
      select: select(['pharmacyId', 'status']),
      where: fieldFilter('status', 'IN', {
        arrayValue: { values: ACTIVE_RX_STATUSES.map((stringValue) => ({ stringValue })) },
      }),
    }),
  ]);
  const truncation = {
    partners: partners.length > 1000,
    commercePharmacies: commerce.length > 1000,
    pharmacies: pharmacyRecords.length > 1000,
    recentOrders: recentOrders.length > 5000,
    activeOrders: activeOrders.length > 5000,
    activeRxThreads: activeRxThreads.length > 5000,
  };
  const metrics = aggregatePharmacyOrders(recentOrders.slice(0, 5000).map((r) => r.data));
  const activeCounts = new Map();
  for (const row of activeOrders.slice(0, 5000)) {
    const id = String(row.data.pharmacyId || '');
    if (id) activeCounts.set(id, (activeCounts.get(id) || 0) + 1);
  }
  for (const [id, count] of activeCounts) {
    const m = metrics.get(id) || emptyMetrics();
    m.activeOrders = count;
    metrics.set(id, m);
  }
  for (const row of activeRxThreads.slice(0, 5000)) {
    const id = String(row.data.pharmacyId || '');
    if (!id) continue;
    const m = metrics.get(id) || emptyMetrics();
    m.activeRxThreads += 1;
    metrics.set(id, m);
  }
  const pharmacies = mergePharmacyRegistry(
    partners.slice(0, 1000).map((r) => ({ id: r.id, ...r.data })),
    commerce.slice(0, 1000).map((r) => ({ id: r.id, ...r.data })),
    metrics,
    pharmacyRecords.slice(0, 1000).map((r) => ({ id: r.id, ...r.data })),
  );
  const registryIds = new Set(pharmacies.map((row) => row.pharmacyId));
  const orphanOrderPharmacyCount = [...metrics.keys()].filter((id) => !registryIds.has(id)).length;
  return {
    ok: true, days, generatedAt: Date.now(), pharmacies,
    totals: {
      pharmacies: pharmacies.length,
      activePharmacies: pharmacies.filter((row) => row.partnershipStatus === 'active').length,
      suspendedPharmacies: pharmacies.filter((row) => row.partnershipStatus === 'suspended').length,
      activeOrders: pharmacies.reduce((sum, row) => sum + row.metrics.activeOrders, 0),
      revenueEgp: round2(pharmacies.reduce((sum, row) => sum + row.metrics.revenueEgp, 0)),
    },
    revenueBasis: 'طلبات اتعملت في الفترة المختارة واتسلمت؛ التحويل غير المؤكد والمرتجع المستحق مش محسوبين إيرادًا.',
    privacy: 'أرقام تشغيل مجمعة فقط — من غير شات أو روشتات أو بيانات مرضى أو أصناف طلبات.',
    orphanOrderPharmacyCount,
    truncation,
    truncated: Object.values(truncation).some(Boolean),
  };
}

async function summary(ctx, days, refresh = false) {
  const key = `${ctx.projectId}:${days}`;
  const hit = summaryCache.get(key);
  if (!refresh && hit?.value && Date.now() - hit.at < SUMMARY_CACHE_MS) return hit.value;
  if (hit?.promise) return hit.promise;
  const promise = loadSummary(ctx, days).then((value) => {
    summaryCache.set(key, { at: Date.now(), value, promise: null });
    return value;
  }).catch((error) => {
    if (summaryCache.get(key)?.promise === promise) summaryCache.delete(key);
    throw error;
  });
  summaryCache.set(key, { at: hit?.at || 0, value: hit?.value || null, promise });
  return promise;
}

const docPathFromName = (name) => String(name || '').split('/documents/')[1] || '';
const rowFromRaw = (raw) => raw ? {
  id: String(raw.name || '').split('/').pop(),
  name: raw.name,
  updateTime: raw.updateTime,
  data: decodeFields(raw.fields),
} : null;

async function resolveRegistryRecord(ctx, collection, pharmacyId) {
  const direct = rowFromRaw(await ctx.fsGet(`${collection}/${encodeURIComponent(pharmacyId)}`));
  if (direct) return direct;
  const rows = await ctx.runQuery({
    from: from(collection), limit: 2,
    where: fieldFilter('canonicalPharmacyId', 'EQUAL', { stringValue: pharmacyId }),
  });
  return rows[0] || null;
}

async function setStatusOnce(ctx, input, actorRole) {
  const [partnerRow, commerceRow, pharmacyRow, activeRows, activeRxRows] = await Promise.all([
    resolveRegistryRecord(ctx, 'partners', input.pharmacyId),
    resolveRegistryRecord(ctx, 'commercePharmacies', input.pharmacyId),
    resolveRegistryRecord(ctx, 'pharmacies', input.pharmacyId),
    ctx.runQuery({
      from: from('commerceOrders'), limit: 1001,
      select: select(['pharmacyId', 'status']),
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            fieldFilter('pharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
            fieldFilter('status', 'IN', {
              arrayValue: { values: ACTIVE_ORDER_STATUSES.map((stringValue) => ({ stringValue })) },
            }),
          ],
        },
      },
    }),
    // Masked count only: no Rx text/image/patient field is selected.
    ctx.runQuery({
      from: from('commerceRxThreads'), limit: 1001,
      select: select(['pharmacyId', 'status']),
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            fieldFilter('pharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
            fieldFilter('status', 'IN', {
              arrayValue: { values: ACTIVE_RX_STATUSES.map((stringValue) => ({ stringValue })) },
            }),
          ],
        },
      },
    }),
  ]);
  const partner = partnerRow?.data || null;
  const commerce = commerceRow?.data || null;
  const pharmacyRecord = pharmacyRow?.data || null;
  const now = Date.now();
  const plan = planPharmacyControl({
    ...input, partner, commerce, pharmacyRecord,
    activeOrderCount: activeRows.length, activeRxCount: activeRxRows.length,
    actorUid: ctx.claims.uid, actorRole, now,
  });

  const docName = (path) => `projects/${ctx.projectId}/databases/(default)/documents/${path}`;
  const patchWrite = (row, patch) => ({
    update: { name: row.name, fields: encodeFields(patch) },
    updateMask: { fieldPaths: Object.keys(patch) },
    currentDocument: { updateTime: row.updateTime },
  });
  const writes = [];
  // Patch existing registry records only. Creating a missing partner or
  // commerce record here would fabricate a half-provisioned pharmacy.
  if (partnerRow && plan.patches.partner) writes.push(patchWrite(partnerRow, plan.patches.partner));
  if (commerceRow && plan.patches.commerce) writes.push(patchWrite(commerceRow, plan.patches.commerce));
  if (pharmacyRow && plan.patches.pharmacyRecord) writes.push(patchWrite(pharmacyRow, plan.patches.pharmacyRecord));

  const applicationIds = new Set([
    String(commerce?.sourceApplicationId || ''),
  ].filter(Boolean));
  const [applicationsByPharmacy, branches] = await Promise.all([
    ctx.runQuery({
      from: from('pharmacyApplications'), limit: 21,
      select: select(['approvedPharmacyId', 'status']),
      where: fieldFilter('approvedPharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
    }),
    ctx.runQuery({
      from: from('partnerBranches'), limit: 501,
      select: select(['partnerId', 'published', 'branchStatus']),
      where: fieldFilter('partnerId', 'EQUAL', { stringValue: input.pharmacyId }),
    }),
  ]);
  if (applicationsByPharmacy.length > 20 || branches.length > 500)
    throw err('TOO_MANY_RELATED_RECORDS', 409, 'عدد السجلات المرتبطة بالصيدلية كبير على عملية واحدة آمنة. أوقف الصيدلية وراجع السجلات على دفعات؛ مفيش إجراء جزئي اتنفذ.');
  const applicationRows = [...applicationsByPharmacy];
  for (const appId of applicationIds) {
    if (applicationRows.some((row) => row.id === appId)) continue;
    const row = rowFromRaw(await ctx.fsGet(`pharmacyApplications/${encodeURIComponent(appId)}`));
    if (row) applicationRows.push(row);
  }
  for (const app of applicationRows) {
    const status = String(app.data.status || '');
    const shouldPatch = input.decision === 'suspend'
      ? ['approved', 'under_verification'].includes(status)
      : input.decision === 'reactivate'
        ? status === 'suspended'
        : ['approved', 'suspended', 'under_verification', 'pending_review'].includes(status);
    if (shouldPatch) writes.push(patchWrite(app, plan.patches.application));
  }
  if (input.decision !== 'reactivate') {
    for (const branch of branches) {
      if (branch.data.published === false && branch.data.branchStatus === 'inactive') continue;
      writes.push(patchWrite(branch, {
        published: false, branchStatus: 'inactive', updatedAtIso: new Date(now).toISOString(),
      }));
    }
  }

  if (plan.revokeStaffAccess) {
    const [bindings, roleRows, employees] = await Promise.all([
      ctx.runQuery({
        from: from('commerceStaffRoles'), limit: 501,
        select: select(['pharmacyId', 'role', 'active', 'uid']),
        where: fieldFilter('pharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
      }),
      ctx.runQuery({
        from: from('roles'), limit: 501,
        select: select(['pharmacyId', 'role', 'active']),
        where: fieldFilter('pharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
      }),
      ctx.runQuery({
        from: from('pharmacyEmployees'), limit: 501,
        select: select(['pharmacyId', 'role', 'active', 'uid']),
        where: fieldFilter('pharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
      }),
    ]);
    if (bindings.length > 500 || roleRows.length > 500 || employees.length > 500)
      throw err('TOO_MANY_STAFF_BINDINGS', 409, 'عدد صلاحيات الفريق كبير على عملية واحدة آمنة. أوقف الصيدلية الأول وراجع الصلاحيات على دفعات؛ مفيش إجراء جزئي اتنفذ.');
    const rowsByName = new Map();
    for (const row of [...bindings, ...roleRows, ...employees]) {
      const role = String(row.data.role || '');
      const uid = docPathFromName(row.name).startsWith('roles/')
        ? row.id : String(row.data.uid || '');
      // Tenant staff only. Platform admins, chain owners and couriers are
      // never revoked by a single-pharmacy removal, and the actor cannot
      // revoke their own platform access through a stale pharmacy binding.
      if (!TENANT_STAFF_ROLES.has(role) || uid === ctx.claims.uid) continue;
      rowsByName.set(row.name, row);
    }
    const ownerUid = String(partner?.ownerUid || pharmacyRecord?.ownerUid || '');
    if (ownerUid && ownerUid !== ctx.claims.uid) {
      const ownerRoleRow = rowFromRaw(await ctx.fsGet(`roles/${encodeURIComponent(ownerUid)}`));
      const ownerRole = ownerRoleRow?.data || null;
      const boundPharmacyId = String(ownerRole?.pharmacyId || '');
      if (ownerRoleRow && TENANT_STAFF_ROLES.has(String(ownerRole?.role || ''))
          && (!boundPharmacyId || boundPharmacyId === input.pharmacyId))
        rowsByName.set(ownerRoleRow.name, ownerRoleRow);
    }
    for (const row of rowsByName.values()) {
      if (row.data.active === false) continue;
      writes.push(patchWrite(row, {
        active: false, revokedAt: now, revokedBy: ctx.claims.uid, revokeReason: input.reason,
      }));
    }
  }

  const auditId = `pharmacy-control-${now}-${Math.random().toString(36).slice(2, 10)}`;
  writes.push({
    update: {
      name: docName(`adminAuditLogs/${auditId}`),
      fields: encodeFields({ id: auditId, ...plan.audit }),
    },
    currentDocument: { exists: false },
  });

  if (writes.length > 450)
    throw err('TOO_MANY_STAFF_BINDINGS', 409, 'عدد السجلات المرتبطة كبير على عملية واحدة آمنة. أوقف الصيدلية الأول وراجعها على دفعات؛ مفيش إجراء جزئي اتنفذ.');
  const resp = await ctx.commit(writes);
  if (!resp.ok) {
    console.error('admin pharmacy control commit failed', resp.status);
    const conflict = [409, 412].includes(resp.status);
    const error = err(
      conflict ? 'ADMIN_CONTROL_CONFLICT' : 'ADMIN_CONTROL_UNAVAILABLE',
      conflict ? 409 : 503,
      conflict
        ? 'حالة الصيدلية اتغيرت أثناء التنفيذ. راجع الحالة وجرّب تاني؛ مفيش إجراء جزئي اتنفذ.'
        : 'خدمة إدارة الصيدليات مش متاحة دلوقتي؛ مفيش إجراء جزئي اتنفذ.',
    );
    error.retryableCommitConflict = conflict;
    throw error;
  }
  for (const key of [...summaryCache.keys()])
    if (key.startsWith(`${ctx.projectId}:`)) summaryCache.delete(key);
  return {
    ok: true, pharmacyId: input.pharmacyId, name: plan.name, decision: input.decision,
    activeOrderCount: activeRows.length, activeRxCount: activeRxRows.length,
    message: input.decision === 'suspend'
      ? 'اتوقفت الصيدلية واختفت من العرض وفروعها اتقفلت. الطلبات والروشتات الشغالة تكمل، وقد يصل طلب بدأ قبل الإيقاف خلال ثوانٍ قليلة (حتى 30 ثانية)؛ راجع الشغل المفتوح قبل الأرشفة.'
      : input.decision === 'reactivate'
        ? 'اتعاد تفعيل الصيدلية الموثقة، وحالة التشغيل والفروع فضلت مغلقة لحد ما صاحب الصيدلية يراجعها ويفتحها بنفسه. صلاحيات الموظفين الملغية ما بترجعش لوحدها.'
        : 'اتقفلت الصيدلية وفروعها واتلغت صلاحيات فريقها، مع حفظ الطلبات والسجلات المالية وسجل الإدارة.',
  };
}

async function setStatus(ctx, input, actorRole) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await setStatusOnce(ctx, input, actorRole);
    } catch (error) {
      lastError = error;
      if (!error?.retryableCommitConflict || attempt === 2) throw error;
    }
  }
  throw lastError;
}

export async function handleAdminPharmacyControl(context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(context, fetchFn);
    revokedP = ctx.revokedP;
    const input = ctx.input;
    const adminRole = await requireAdmin(ctx);
    const result = input.action === 'summary'
      ? await summary(ctx, input.days, input.refresh)
      : await setStatus(ctx, input, String(adminRole.role || 'owner'));
    await revokedP;
    return reply(result, 200, headers);
  } catch (e) {
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message))
      return reply({ ok: false, error: e.code, message: e.message }, e.status, headers);
    return reply({ ok: false, error: 'ADMIN_CONTROL_UNAVAILABLE', message: 'خدمة إدارة الصيدليات مش متاحة دلوقتي.' }, 503, headers);
  }
}

export const adminPharmacyControlOptions = ({ request, env }) =>
  new Response(null, { status: 204, headers: cors(request, env) });
