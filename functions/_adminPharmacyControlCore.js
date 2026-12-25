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
const TERMINAL_ORDER_STATUSES = new Set([
  'delivered', 'partial_return', 'returned', 'cancelled', 'rejected',
  'customer_declined', 'expired', 'failed_delivery',
]);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function validatePharmacyControlBody(body) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  const allowed = ['action', 'days', 'pharmacyId', 'decision', 'reason', 'confirmName'];
  for (const k of Object.keys(body))
    if (!allowed.includes(k)) throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);

  if (body.action === 'summary') {
    const days = body.days === undefined ? 30 : Number(body.days);
    if (!Number.isInteger(days) || days < 1 || days > 90)
      throw err('INVALID_INPUT', 400, 'فترة المتابعة لازم تكون من يوم لـ90 يوم.');
    return { action: 'summary', days };
  }
  if (body.action !== 'set_status')
    throw err('INVALID_INPUT', 400, 'إجراء إدارة الصيدلية غير صالح.');

  const pharmacyId = String(body.pharmacyId || '').trim();
  if (!pharmacyId || pharmacyId.length > 200 || pharmacyId.includes('/'))
    throw err('INVALID_INPUT', 400, 'كود الصيدلية غير صالح.');
  if (!PHARMACY_CONTROL_DECISIONS.includes(body.decision))
    throw err('INVALID_INPUT', 400, 'قرار حالة الصيدلية غير صالح.');
  const reason = String(body.reason || '').trim().replace(/\s+/g, ' ').slice(0, 300);
  if (reason.length < 3)
    throw err('INVALID_INPUT', 400, 'اكتب سبب واضح للإجراء عشان يتسجل في سجل الإدارة.');
  return {
    action: 'set_status', pharmacyId, decision: body.decision, reason,
    confirmName: String(body.confirmName || '').trim().slice(0, 200),
  };
}

function emptyMetrics() {
  return {
    orders: 0, activeOrders: 0, deliveredOrders: 0, partialReturnOrders: 0,
    cancelledOrders: 0, rejectedOrders: 0, returnedOrders: 0,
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
    if (status === 'failed_delivery') m.failedDeliveryOrders += 1;
    if (status === 'delivered' || status === 'partial_return') {
      const amount = Number(raw.collectedCash ?? raw.total ?? 0);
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
    r.name = String(p.nameAr || p.name || p.nameEn || r.name);
    r.partnershipStatus = String(p.partnershipStatus || r.partnershipStatus);
    r.verificationStatus = String(p.verificationStatus || r.verificationStatus);
    r.publicationStatus = String(p.publicationStatus || r.publicationStatus);
    r.visibilityStatus = String(p.visibilityStatus || r.visibilityStatus);
    r.updatedAt = Math.max(r.updatedAt, Date.parse(p.updatedAtIso || '') || 0);
  }
  for (const c of Array.isArray(commercePharmacies) ? commercePharmacies : []) {
    const id = String(c?.id || '');
    if (!id) continue;
    const r = ensure(id);
    r.hasCommerceRecord = true;
    r.name = r.name || String(c.name || '');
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
    const id = String(rec?.id || '');
    if (!id) continue;
    const r = ensure(id);
    r.hasPharmacyRecord = true;
    r.name = r.name || String(rec.nameAr || rec.name || rec.nameEn || '');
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
  for (const [id, metrics] of metricsById || []) ensure(id).metrics = metrics;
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
  activeOrderCount = 0, actorUid, actorRole = 'owner', now,
}) {
  if (!partner && !commerce && !pharmacyRecord)
    throw err('PHARMACY_NOT_FOUND', 404, 'الصيدلية دي مش موجودة في سجل دوايا.');
  const name = String(partner?.nameAr || partner?.name || commerce?.name || pharmacyRecord?.nameAr || pharmacyRecord?.name || pharmacyRecord?.nameEn || pharmacyId);
  const verified = partner?.verificationStatus === 'verified'
    || commerce?.verificationStatus === 'verified'
    || pharmacyRecord?.verificationStatus === 'verified'
    || pharmacyRecord?.status === 'approved';
  const stamp = {
    lifecycleDecision: decision, lifecycleReason: reason,
    lifecycleBy: actorUid, lifecycleAt: now,
  };

  if ((decision === 'archive' || decision === 'remove_trial') && activeOrderCount > 0)
    throw err(
      'ACTIVE_ORDERS_EXIST', 409,
      `لسه فيه ${activeOrderCount} طلب شغال عند الصيدلية. أوقف استقبال طلبات جديدة الأول، وبعد ما الطلبات الشغالة تخلص أو تتلغي وتتسوى تقدر تنهي التجربة أو تأرشفها.`,
    );
  if ((decision === 'archive' || decision === 'remove_trial') && confirmName !== name)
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

  const patches = {};
  if (decision === 'suspend') {
    patches.partner = {
      partnershipStatus: 'suspended', publicationStatus: 'hidden',
      visibilityStatus: 'temporarily_suspended',
      visibility: { ...(partner?.visibility || {}), showOnWebsite: false, temporarilySuspended: true },
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    patches.commerce = {
      partnershipStatus: 'suspended', operatingStatus: 'closed', updatedAt: now, ...stamp,
    };
    patches.pharmacyRecord = { status: 'suspended', updatedAtIso: new Date(now).toISOString(), ...stamp };
    patches.application = { status: 'suspended', adminDecisionReasonAr: reason, updatedAtIso: new Date(now).toISOString() };
  } else if (decision === 'reactivate') {
    patches.partner = {
      partnershipStatus: 'active', verificationStatus: 'verified',
      publicationStatus: 'published', visibilityStatus: 'visible',
      visibility: { ...(partner?.visibility || {}), showOnWebsite: true, temporarilySuspended: false },
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    patches.commerce = {
      partnershipStatus: 'active', verificationStatus: 'verified',
      operatingStatus: 'closed', updatedAt: now, ...stamp,
    };
    patches.pharmacyRecord = { status: 'approved', updatedAtIso: new Date(now).toISOString(), ...stamp };
    patches.application = { status: 'approved', adminDecisionReasonAr: reason, updatedAtIso: new Date(now).toISOString() };
  } else {
    const archived = decision === 'archive';
    patches.partner = {
      partnershipStatus: 'archived', publicationStatus: 'archived',
      visibilityStatus: 'hidden',
      visibility: { ...(partner?.visibility || {}), showOnWebsite: false, temporarilySuspended: false },
      archivedAtIso: new Date(now).toISOString(),
      revokedOwnerUid: String(partner?.ownerUid || pharmacyRecord?.ownerUid || ''), ownerUid: '',
      trialEndedAtIso: archived ? (partner?.trialEndedAtIso || '') : new Date(now).toISOString(),
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    patches.commerce = {
      partnershipStatus: 'archived', operatingStatus: 'closed',
      paymentMethods: Object.fromEntries(
        Object.keys(isMap(commerce?.paymentMethods) ? commerce.paymentMethods : {})
          .map((k) => [k, false]),
      ),
      archivedAt: now, trialEndedAt: archived ? Number(commerce?.trialEndedAt || 0) : now,
      updatedAt: now, ...stamp,
    };
    patches.pharmacyRecord = {
      status: archived ? 'archived' : 'trial_ended', ownerUid: '',
      updatedAtIso: new Date(now).toISOString(), ...stamp,
    };
    patches.application = {
      status: archived ? 'archived' : 'trial_ended',
      adminDecisionReasonAr: reason, updatedAtIso: new Date(now).toISOString(),
    };
  }

  return {
    pharmacyId, name, decision, reason, patches,
    revokeStaffAccess: decision === 'archive' || decision === 'remove_trial',
    audit: {
      action: `pharmacy_${decision}`, partnerId: pharmacyId, partnerName: name,
      adminUid: actorUid, adminRole: actorRole, timestampIso: new Date(now).toISOString(),
      summaryAr: `${decision === 'suspend' ? 'إيقاف' : decision === 'reactivate' ? 'إعادة تفعيل' : decision === 'archive' ? 'أرشفة' : 'إنهاء تجربة وإزالة'} صيدلية (${name}): ${reason}`,
      summaryEn: `Pharmacy ${decision}: ${name}`,
      changeDetails: { decision, reason, activeOrderCount },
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
  enforceRateLimit(`admin-pharmacy-ip:${request.headers.get('CF-Connecting-IP') || 'unknown'}`, 300);
  const auth = request.headers.get('Authorization') || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
  const raw = await request.text();
  if (raw.length > 8192) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
  let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
  const claims = await verifyIdToken(idToken, projectId, fetchFn);
  if (!claims) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  enforceRateLimit(`admin-pharmacy-uid:${claims.uid}`, 60);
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
    if (!resp.ok) throw err('ADMIN_CONTROL_UNAVAILABLE', 503, 'خدمة إدارة الصيدليات مش متاحة دلوقتي.');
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
    if (!resp.ok) throw err('ADMIN_CONTROL_UNAVAILABLE', 503, 'خدمة إدارة الصيدليات مش متاحة دلوقتي.');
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
  return { projectId, body, claims, revokedP, fsGet, runQuery, commit };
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

async function summary(ctx, days) {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const [partners, commerce, pharmacyRecords, recentOrders, activeOrders] = await Promise.all([
    ctx.runQuery({
      from: from('partners'), limit: 1000,
      select: select(['nameAr', 'nameEn', 'name', 'partnershipStatus', 'verificationStatus',
        'publicationStatus', 'visibilityStatus', 'updatedAtIso']),
    }),
    ctx.runQuery({
      from: from('commercePharmacies'), limit: 1000,
      select: select(['name', 'city', 'partnershipStatus', 'verificationStatus',
        'operatingStatus', 'updatedAt']),
    }),
    ctx.runQuery({
      from: from('pharmacies'), limit: 1000,
      select: select(['nameAr', 'nameEn', 'name', 'city', 'area', 'status', 'partnershipStatus', 'verificationStatus', 'updatedAtIso', 'updatedAt']),
    }),
    ctx.runQuery({
      from: from('commerceOrders'), limit: 5000,
      select: select(['pharmacyId', 'status', 'total', 'collectedCash', 'createdAt', 'deliveredAt', 'updatedAt']),
      where: fieldFilter('createdAt', 'GREATER_THAN_OR_EQUAL', { integerValue: String(since) }),
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    }),
    ctx.runQuery({
      from: from('commerceOrders'), limit: 5000,
      select: select(['pharmacyId', 'status', 'createdAt']),
      where: fieldFilter('status', 'IN', {
        arrayValue: { values: ACTIVE_ORDER_STATUSES.map((stringValue) => ({ stringValue })) },
      }),
    }),
  ]);
  const metrics = aggregatePharmacyOrders(recentOrders.map((r) => r.data));
  // Active count must include old active orders outside the revenue window.
  const activeCounts = new Map();
  for (const row of activeOrders) {
    const id = String(row.data.pharmacyId || '');
    if (id) activeCounts.set(id, (activeCounts.get(id) || 0) + 1);
  }
  for (const [id, count] of activeCounts) {
    const m = metrics.get(id) || emptyMetrics();
    m.activeOrders = count;
    metrics.set(id, m);
  }
  const pharmacies = mergePharmacyRegistry(
    partners.map((r) => ({ id: r.id, ...r.data })),
    commerce.map((r) => ({ id: r.id, ...r.data })),
    metrics,
    pharmacyRecords.map((r) => ({ id: r.id, ...r.data })),
  );
  return {
    ok: true, days, generatedAt: Date.now(), pharmacies,
    totals: {
      pharmacies: pharmacies.length,
      activePharmacies: pharmacies.filter((p) => p.partnershipStatus === 'active').length,
      suspendedPharmacies: pharmacies.filter((p) => p.partnershipStatus === 'suspended').length,
      activeOrders: pharmacies.reduce((s, p) => s + p.metrics.activeOrders, 0),
      revenueEgp: round2(pharmacies.reduce((s, p) => s + p.metrics.revenueEgp, 0)),
    },
    privacy: 'أرقام تشغيل مجمعة فقط — من غير شات أو روشتات أو بيانات مرضى أو أصناف طلبات.',
    truncated: recentOrders.length >= 5000 || activeOrders.length >= 5000,
  };
}

async function setStatus(ctx, input, actorRole) {
  const id = encodeURIComponent(input.pharmacyId);
  const [partnerRaw, commerceRaw, pharmacyRaw, activeRows] = await Promise.all([
    ctx.fsGet(`partners/${id}`),
    ctx.fsGet(`commercePharmacies/${id}`),
    ctx.fsGet(`pharmacies/${id}`),
    ctx.runQuery({
      from: from('commerceOrders'), limit: 1000,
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
  ]);
  const partner = partnerRaw ? decodeFields(partnerRaw.fields) : null;
  const commerce = commerceRaw ? decodeFields(commerceRaw.fields) : null;
  const pharmacyRecord = pharmacyRaw ? decodeFields(pharmacyRaw.fields) : null;
  const now = Date.now();
  const plan = planPharmacyControl({
    ...input, partner, commerce, pharmacyRecord, activeOrderCount: activeRows.length,
    actorUid: ctx.claims.uid, actorRole, now,
  });

  const docName = (path) => `projects/${ctx.projectId}/databases/(default)/documents/${path}`;
  const patchWrite = (path, raw, patch) => ({
    update: { name: raw?.name || docName(path), fields: encodeFields(patch) },
    updateMask: { fieldPaths: Object.keys(patch) },
    ...(raw ? { currentDocument: { updateTime: raw.updateTime } } : { currentDocument: { exists: false } }),
  });
  const writes = [
    patchWrite(`partners/${id}`, partnerRaw, {
      ...(partnerRaw ? {} : { nameAr: plan.name, nameEn: plan.name, name: plan.name }),
      ...plan.patches.partner, id: input.pharmacyId,
    }),
    patchWrite(`commercePharmacies/${id}`, commerceRaw, {
      ...(commerceRaw ? {} : { name: plan.name }),
      ...plan.patches.commerce, id: input.pharmacyId,
    }),
  ];
  writes.push(patchWrite(`pharmacies/${id}`, pharmacyRaw, {
    ...(pharmacyRaw ? {} : { name: plan.name, nameAr: plan.name }),
    ...plan.patches.pharmacyRecord, id: input.pharmacyId,
  }));

  // The application that provisioned this pharmacy, when it can be found
  // by its approvedPharmacyId. Only its lifecycle status is touched.
  const applications = await ctx.runQuery({
    from: from('pharmacyApplications'), limit: 20,
    select: select(['approvedPharmacyId', 'status']),
    where: fieldFilter('approvedPharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
  });
  for (const app of applications)
    writes.push(patchWrite(`pharmacyApplications/${encodeURIComponent(app.id)}`,
      { name: app.name, updateTime: app.updateTime }, plan.patches.application));

  if (plan.revokeStaffAccess) {
    const [bindings, roleRows] = await Promise.all([
      ctx.runQuery({
        from: from('commerceStaffRoles'), limit: 500,
        select: select(['pharmacyId', 'role', 'active']),
        where: fieldFilter('pharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
      }),
      ctx.runQuery({
        from: from('roles'), limit: 500,
        select: select(['pharmacyId', 'role', 'active']),
        where: fieldFilter('pharmacyId', 'EQUAL', { stringValue: input.pharmacyId }),
      }),
    ]);
    const rowsByName = new Map([...bindings, ...roleRows].map((row) => [row.name, row]));
    // The owner's roles/{uid} record may predate pharmacyId stamping.
    // Revoke it only when it is a pharmacy role for this owner and is
    // not bound to a different pharmacy; never touch platform admins.
    const ownerUid = String(partner?.ownerUid || pharmacyRecord?.ownerUid || '');
    if (ownerUid && ownerUid !== ctx.claims.uid) {
      const ownerRoleRaw = await ctx.fsGet(`roles/${encodeURIComponent(ownerUid)}`);
      const ownerRole = ownerRoleRaw ? decodeFields(ownerRoleRaw.fields) : null;
      const boundPharmacyId = String(ownerRole?.pharmacyId || '');
      if (ownerRoleRaw && ownerRole?.active !== false
          && ['pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'pharmacy_employee'].includes(String(ownerRole?.role || ''))
          && (!boundPharmacyId || boundPharmacyId === input.pharmacyId)) {
        rowsByName.set(ownerRoleRaw.name, {
          name: ownerRoleRaw.name, updateTime: ownerRoleRaw.updateTime, data: ownerRole,
        });
      }
    }
    for (const row of rowsByName.values()) {
      if (row.data.active === false) continue;
      writes.push(patchWrite(row.name.split('/documents/')[1],
        { name: row.name, updateTime: row.updateTime },
        { active: false, revokedAt: now, revokedBy: ctx.claims.uid, revokeReason: input.reason }));
    }
  }

  const auditId = `pharmacy-control-${now}-${Math.random().toString(36).slice(2, 10)}`;
  writes.push({
    update: {
      name: docName(`adminAuditLogs/${auditId}`),
      fields: encodeFields(plan.audit),
    },
    currentDocument: { exists: false },
  });

  if (writes.length > 450)
    throw err('TOO_MANY_STAFF_BINDINGS', 409, 'عدد صلاحيات الفريق كبير على عملية واحدة آمنة. أوقف الصيدلية الأول وراجع الصلاحيات على دفعات.');
  const resp = await ctx.commit(writes);
  if (!resp.ok)
    throw err('ADMIN_CONTROL_CONFLICT', 409, 'حالة الصيدلية اتغيرت أثناء التنفيذ أو الخدمة مش متاحة. راجع الحالة وجرّب تاني؛ مفيش إجراء جزئي اتنفذ.');
  return {
    ok: true, pharmacyId: input.pharmacyId, name: plan.name, decision: input.decision,
    activeOrderCount: activeRows.length,
    message: input.decision === 'suspend'
      ? 'اتوقفت الصيدلية عن استقبال طلبات جديدة واختفت من العرض، والطلبات الشغالة تكمل للنهاية.'
      : input.decision === 'reactivate'
        ? 'اتعاد تفعيل الصيدلية، وحالة التشغيل فضلت مغلقة لحد ما صاحب الصيدلية يفتحها بنفسه. صلاحيات الموظفين الملغية ما بترجعش لوحدها.'
        : 'اتقفلت الصيدلية واتلغت صلاحيات فريقها، مع حفظ الطلبات والسجلات المالية وسجل الإدارة.',
  };
}

export async function handleAdminPharmacyControl(context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(context, fetchFn);
    revokedP = ctx.revokedP;
    const input = validatePharmacyControlBody(ctx.body);
    const adminRole = await requireAdmin(ctx);
    const result = input.action === 'summary'
      ? await summary(ctx, input.days)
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
