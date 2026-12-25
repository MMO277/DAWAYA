/**
 * Manual trust review + patient trust status (fake-order policy).
 *
 *   POST /api/admin/trust-review { patientUid, decision, orderId?, note? }
 *   POST /api/orders/trust-status {} (own patient)
 *
 * Suspension, restriction and prepay beyond the automatic points
 * levels happen ONLY here, by a platform admin/owner, after review —
 * never automatically and never from chat or prescription content
 * (this handler reads only the server-only trust record and the
 * structured review task; it never reads commerceOrders chat,
 * commerceRxThreads, or contact details).
 *
 * Decisions:
 *   uphold_dispute  disputed points for orderId count again
 *   clear_dispute   disputed points for orderId are removed
 *   clear_points    all counted/disputed points cleared, manual lifted
 *   restrict        manual restricted level for 30 days
 *   prepay          manual prepay level for 90 days
 *   suspend         manual suspension until reinstated (after review)
 *   reinstate       manual level lifted (points still apply)
 */
import {
  OrderFlowError, verifyIdToken, checkNotRevoked, googleAccessToken,
  decodeFields, encodeFields, enforceRateLimit, isAllowedOrigin,
  ALLOWED_PROJECTS,
} from './_orderFlowCore.js';
import { emptyTrust, effectiveTrust, MAX_ACTIVE_BY_LEVEL } from './_fakeOrderPolicy.js';

const err = (code, status, msg) => new OrderFlowError(code, status, msg);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const ADMIN_ROLES = new Set(['admin', 'super_admin', 'owner']);
const DAY = 24 * 60 * 60 * 1000;

export const TRUST_DECISIONS = [
  'uphold_dispute', 'clear_dispute', 'clear_points',
  'restrict', 'prepay', 'suspend', 'reinstate',
];

export function validateTrustReviewBody(body) {
  if (!isMap(body)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
  for (const k of Object.keys(body))
    if (!['patientUid', 'decision', 'orderId', 'note'].includes(k))
      throw err('INVALID_INPUT', 400, `حقل غير مسموح في الطلب: ${k}`);
  const patientUid = String(body.patientUid || '').trim();
  if (!patientUid || patientUid.length > 200 || patientUid.includes('/'))
    throw err('INVALID_INPUT', 400, 'كود العميل غير صالح.');
  if (!TRUST_DECISIONS.includes(body.decision))
    throw err('INVALID_INPUT', 400, 'قرار مراجعة غير صالح.');
  const orderId = String(body.orderId || '').trim();
  if (orderId && (orderId.length > 200 || orderId.includes('/')))
    throw err('INVALID_INPUT', 400, 'رقم طلب غير صالح.');
  if (['uphold_dispute', 'clear_dispute'].includes(body.decision) && !orderId)
    throw err('INVALID_INPUT', 400, 'قرار الاعتراض لازم يحدد رقم الطلب.');
  return {
    patientUid, decision: body.decision, orderId,
    note: String(body.note || '').trim().slice(0, 300),
  };
}

/** Pure review planner: trust doc in, trust doc out. */
export function planTrustReview({ trust, patientUid, decision, orderId, note, reviewerUid, now }) {
  const doc = trust ? { ...trust } : emptyTrust(patientUid, now);
  const events = (Array.isArray(doc.events) ? doc.events : []).map((e) => ({ ...e }));
  const setDisputeState = (state) => {
    let touched = 0;
    for (const e of events)
      if (String(e.orderId || '') === orderId && e.state === 'disputed') {
        e.state = state; touched += 1;
      }
    if (!touched)
      throw err('NO_DISPUTED_POINTS', 409, 'مفيش نقاط معترض عليها للطلب ده.');
  };
  switch (decision) {
    case 'uphold_dispute': setDisputeState('counted'); break;
    case 'clear_dispute': setDisputeState('cleared'); break;
    case 'clear_points':
      for (const e of events) if (e.state === 'counted' || e.state === 'disputed') e.state = 'cleared';
      delete doc.manual;
      break;
    case 'restrict':
      doc.manual = { level: 'restricted', until: now + 30 * DAY, by: reviewerUid, at: now, note };
      break;
    case 'prepay':
      doc.manual = { level: 'prepay', until: now + 90 * DAY, by: reviewerUid, at: now, note };
      break;
    case 'suspend':
      doc.manual = { level: 'suspended', until: 0, by: reviewerUid, at: now, note };
      break;
    case 'reinstate':
      delete doc.manual;
      break;
    default:
      throw err('INVALID_INPUT', 400, 'قرار مراجعة غير صالح.');
  }
  doc.events = events;
  doc.lastReview = { decision, orderId: orderId || '', by: reviewerUid, at: now, note };
  doc.updatedAt = now;
  const eff = effectiveTrust(doc, now);
  doc.points = eff.points;
  doc.level = eff.level;
  return { trustDoc: doc, level: eff.level, points: eff.points };
}

export function trustStatusFor(trust, now) {
  const eff = effectiveTrust(trust, now);
  const maxActive = Math.min(
    MAX_ACTIVE_BY_LEVEL[eff.level] ?? 5, eff.phoneVerified ? 99 : 3);
  const notice = {
    warning: 'تنبيه: عندك طلبات سابقة ما اتسلمتش. تكرارها هيقيّد طلباتك أو يخلي الدفع مقدمًا.',
    restricted: 'طلباتك مقيدة مؤقتًا: طلب واحد شغال في المرة، وأدوية الروشتة دفعها مقدم.',
    prepay: 'الدفع المقدم بالتحويل مطلوب مؤقتًا بدل الكاش عند الاستلام.',
    manual_review: 'طلبات جديدة متوقفة لحد ما مراجعة الطلبات السابقة تخلص.',
    suspended: 'حسابك موقوف عن الطلبات بعد مراجعة. كلّم دعم دوايا لو شايف إن ده غلط.',
  }[eff.level] || '';
  return {
    level: eff.level, points: eff.points, phoneVerified: eff.phoneVerified,
    maxActiveOrders: maxActive,
    activeOrders: Array.isArray(trust?.activeOrderIds) ? trust.activeOrderIds.length : 0,
    prepayRequired: eff.prepayRequired, notice,
  };
}

/* ---------- HTTP handlers ---------- */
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
    throw err('TRUST_NOT_CONFIGURED', 503, 'خدمة الطلبات لسه مش مهيأة.');
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
    throw err('TRUST_NOT_CONFIGURED', 503, 'خدمة الطلبات لسه مش مهيأة.');
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  enforceRateLimit(`trust-ip:${clientIp}`, 300);
  const auth = request.headers.get('Authorization') || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
  const raw = await request.text();
  if (raw.length > 4096) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
  let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
  const claims = await verifyIdToken(idToken, projectId, fetchFn);
  if (!claims) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  enforceRateLimit(`trust-uid:${claims.uid}`, 30);
  const revokedP = checkNotRevoked(idToken, claims, env, fetchFn);
  revokedP.catch(() => {});
  const accessTokenP = googleAccessToken(sa, fetchFn);
  accessTokenP.catch(() => {});
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const fsGet = async (path) => {
    const accessToken = await accessTokenP;
    const resp = await fetchFn(`${base}/${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (resp.status === 404) return null;
    if (!resp.ok) throw err('TRUST_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي.');
    return resp.json();
  };
  const commit = async (writes) => {
    await revokedP;
    const accessToken = await accessTokenP;
    return fetchFn(`${base}:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes }),
    });
  };
  return { projectId, body, claims, revokedP, fsGet, commit };
}

export async function handleTrustReview(context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(context, fetchFn);
    revokedP = ctx.revokedP;
    const input = validateTrustReviewBody(ctx.body);
    const roleDoc = await ctx.fsGet(`roles/${encodeURIComponent(ctx.claims.uid)}`);
    const role = decodeFields(roleDoc?.fields);
    if (role.active === false || !ADMIN_ROLES.has(String(role.role || '')))
      throw err('FORBIDDEN', 403, 'مراجعة الثقة للإدارة بس.');
    for (let attempt = 0; attempt < 3; attempt++) {
      const trustRaw = await ctx.fsGet(
        `commercePatientTrust/${encodeURIComponent(input.patientUid)}`);
      const reviewRaw = input.orderId
        ? await ctx.fsGet(`commerceTrustReviews/${encodeURIComponent(input.orderId)}`) : null;
      const now = Date.now();
      const plan = planTrustReview({
        trust: trustRaw ? decodeFields(trustRaw.fields) : null,
        ...input, reviewerUid: ctx.claims.uid, now,
      });
      const docName = (path) =>
        `projects/${ctx.projectId}/databases/(default)/documents/${path}`;
      const writes = [{
        update: {
          name: docName(`commercePatientTrust/${encodeURIComponent(input.patientUid)}`),
          fields: encodeFields(plan.trustDoc),
        },
        updateMask: { fieldPaths: Object.keys(plan.trustDoc) },
        ...(trustRaw
          ? { currentDocument: { updateTime: trustRaw.updateTime } }
          : { currentDocument: { exists: false } }),
      }];
      if (reviewRaw) {
        const review = decodeFields(reviewRaw.fields);
        // A review task belongs to exactly this patient; never close
        // another patient's task by guessing an order id.
        if (String(review.patientUid || '') === input.patientUid) {
          writes.push({
            update: {
              name: reviewRaw.name,
              fields: encodeFields({
                state: 'resolved', resolution: input.decision,
                resolvedBy: ctx.claims.uid, resolvedAt: now, updatedAt: now,
              }),
            },
            updateMask: { fieldPaths: ['state', 'resolution', 'resolvedBy', 'resolvedAt', 'updatedAt'] },
            currentDocument: { updateTime: reviewRaw.updateTime },
          });
        }
      }
      const resp = await ctx.commit(writes);
      if (resp.ok)
        return reply({
          ok: true, level: plan.level, points: plan.points,
          message: 'تم تسجيل قرار المراجعة.',
        }, 200, headers);
      if (resp.status !== 409 && resp.status !== 400)
        throw err('TRUST_UNAVAILABLE', 503, 'خدمة الطلبات مش متاحة دلوقتي، ومفيش حاجة اتغيرت.');
    }
    throw err('CONFLICT', 409, 'سجل الثقة اتغير أثناء المراجعة، جرّب تاني.');
  } catch (e) {
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message))
      return reply({ ok: false, error: e.code, message: e.message }, e.status, headers);
    return reply({ ok: false, error: 'TRUST_UNAVAILABLE', message: 'خدمة الطلبات مش متاحة دلوقتي.' }, 503, headers);
  }
}

export async function handleTrustStatus(context, fetchFn = fetch) {
  const headers = cors(context.request, context.env || {});
  let revokedP = null;
  try {
    const ctx = await authedContext(context, fetchFn);
    revokedP = ctx.revokedP;
    if (!isMap(ctx.body) || Object.keys(ctx.body).length)
      throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
    const trustRaw = await ctx.fsGet(
      `commercePatientTrust/${encodeURIComponent(ctx.claims.uid)}`);
    await revokedP;
    const trust = trustRaw ? decodeFields(trustRaw.fields) : null;
    return reply({ ok: true, ...trustStatusFor(trust, Date.now()) }, 200, headers);
  } catch (e) {
    if (revokedP) { try { await revokedP; } catch (revErr) { e = revErr; } }
    if (e instanceof OrderFlowError || (e?.code && e?.status && e?.message))
      return reply({ ok: false, error: e.code, message: e.message }, e.status, headers);
    return reply({ ok: false, error: 'TRUST_UNAVAILABLE', message: 'خدمة الطلبات مش متاحة دلوقتي.' }, 503, headers);
  }
}

export const trustOptions = ({ request, env }) =>
  new Response(null, { status: 204, headers: cors(request, env) });
