/**
 * Rate-limited anonymous writes (2026-12-26).
 *
 * surveyResponses, assessmentPairs and learningAnalytics used to accept
 * anonymous Firestore creates directly: schema-bounded, but rules
 * cannot count volume, so spam could exhaust the free Firestore write
 * quota. Those collections are now `allow create/update: if false` for
 * clients and this endpoint is the only write path:
 *
 *   POST /api/public-write  { kind: 'survey', name, age, phase, answers, lang }
 *   POST /api/public-write  { kind: 'assessment-start', topicId, preScore, preTotal, pairSecret }
 *   POST /api/public-write  { kind: 'assessment-complete', id, pairSecret, postScore, postTotal }
 *   POST /api/public-write  { kind: 'analytics', eventType, topicId }
 *
 * Per-IP hashed rate limits reuse the OTP D1 counter pattern
 * (otp_counters, HMAC-hashed keys — no raw IP is ever stored):
 * survey 5/hour/IP, assessment 20/hour/IP, analytics 120/hour/IP,
 * plus a global daily cap per kind that fails closed (analytics,
 * the highest-volume/lowest-value stream, is capped first relative
 * to its hourly allowance). Strict schema re-validation mirrors the
 * old rules schema; timestamps are server-set. Fail-closed config:
 * allow-listed Firebase project + matching service account + OTP_DB
 * D1 binding, else 503 and nothing is written.
 *
 * App Check is phase 2 (console provider setup with the owner); this
 * endpoint is the no-billing fail-safe that ships now.
 */
import {
  bumpWindowCounter, corsHeaders, ensureSchema, hashedKey, hmacHex,
  isOriginAllowed, json, maybeCleanup,
} from './_otpCore.js';
import { ALLOWED_PROJECTS, decodeFields, encodeFields, googleAccessToken } from './_orderFlowCore.js';

export const ANON_LIMITS = {
  survey: { perIp: { limit: 5, windowSec: 3600 }, globalDaily: { limit: 2000, windowSec: 86400 } },
  assessment: { perIp: { limit: 20, windowSec: 3600 }, globalDaily: { limit: 5000, windowSec: 86400 } },
  analytics: { perIp: { limit: 120, windowSec: 3600 }, globalDaily: { limit: 10000, windowSec: 86400 } },
};

const MAX_BODY = 16384;
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export class AnonWriteError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}
const err = (code, status, msg) => new AnonWriteError(code, status, msg);
const invalid = (msg) => err('INVALID_INPUT', 400, msg);

function strictBody(body, allowedKeys) {
  if (!isMap(body)) throw invalid('طلب غير صالح.');
  for (const k of Object.keys(body))
    if (!allowedKeys.includes(k)) throw invalid(`حقل غير مسموح في الطلب: ${k}`);
  return body;
}
const boundedString = (v, min, max, label) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw invalid(`${label} غير صالح.`);
  return s;
};
const boundedNumber = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw invalid(`${label} غير صالح.`);
  return n;
};

/** Strict validators: return { bucket, collection, fields } or throw. */
export function validateAnonWrite(body, now = Date.now()) {
  if (!isMap(body)) throw invalid('طلب غير صالح.');
  const kind = String(body.kind || '');
  const nowIso = new Date(now).toISOString();
  if (kind === 'survey') {
    strictBody(body, ['kind', 'name', 'age', 'phase', 'answers', 'lang']);
    const name = boundedString(body.name, 2, 80, 'الاسم');
    const age = Number(body.age);
    if (!Number.isInteger(age) || age < 1 || age > 120) throw invalid('العمر غير صالح.');
    const phase = boundedString(body.phase ?? '', 0, 40, 'المرحلة');
    if (!['ar', 'en'].includes(body.lang)) throw invalid('اللغة غير صالحة.');
    if (!isMap(body.answers) || Object.keys(body.answers).length > 100)
      throw invalid('الإجابات غير صالحة.');
    const answers = Object.fromEntries(
      Object.entries(body.answers).map(([k, v]) => {
        if (!/^[0-9]{1,3}$/.test(k)) throw invalid('الإجابات غير صالحة.');
        return [k, boundedNumber(v, 0, 100, 'إجابة')];
      }),
    );
    return {
      bucket: 'survey', collection: 'surveyResponses',
      fields: { createdMs: now, name, age, phase, answers, lang: body.lang },
      timestampFields: { createdAt: nowIso },
    };
  }
  if (kind === 'assessment-start') {
    strictBody(body, ['kind', 'topicId', 'preScore', 'preTotal', 'pairSecret']);
    const topicId = boundedString(body.topicId, 1, 80, 'الموضوع');
    const preTotal = boundedNumber(body.preTotal, 1, 1000, 'المجموع');
    const preScore = boundedNumber(body.preScore, 0, preTotal, 'النتيجة');
    const pairSecret = boundedString(body.pairSecret, 32, 80, 'سر الربط');
    if (!/^[A-Za-z0-9_-]+$/.test(pairSecret)) throw invalid('سر الربط غير صالح.');
    return {
      bucket: 'assessment', collection: 'assessmentPairs',
      fields: { topicId, createdMs: now, preScore, preTotal, status: 'started', pairSecret },
      timestampFields: { timestamp: nowIso },
    };
  }
  if (kind === 'assessment-complete') {
    strictBody(body, ['kind', 'id', 'pairSecret', 'postScore', 'postTotal']);
    const id = boundedString(body.id, 1, 200, 'رقم التقييم');
    if (id.includes('/')) throw invalid('رقم التقييم غير صالح.');
    const pairSecret = boundedString(body.pairSecret, 32, 80, 'سر الربط');
    const postTotal = boundedNumber(body.postTotal, 1, 1000, 'المجموع');
    const postScore = boundedNumber(body.postScore, 0, postTotal, 'النتيجة');
    return {
      bucket: 'assessment', collection: 'assessmentPairs', completeId: id,
      pairSecret, postScore, postTotal, now, nowIso,
    };
  }
  if (kind === 'analytics') {
    strictBody(body, ['kind', 'eventType', 'topicId']);
    if (!['lesson_start', 'lesson_complete', 'quiz_start', 'quiz_complete'].includes(body.eventType))
      throw invalid('نوع الحدث غير صالح.');
    const topicId = boundedString(body.topicId, 1, 80, 'الموضوع');
    return {
      bucket: 'analytics', collection: 'learningAnalytics',
      fields: { eventType: body.eventType, topicId, createdMs: now },
      timestampFields: { timestamp: nowIso },
    };
  }
  throw invalid('نوع طلب غير صالح.');
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Hash secret for D1 keys: the OTP signing secret when configured,
 * otherwise derived from the service-account key material (never
 * stored, never returned). Either way keys are HMAC hashes only.
 */
export async function anonHashSecret(env, sa) {
  const configured = String(env?.OTP_SIGNING_SECRET || '').trim();
  if (configured.length >= 32) return configured;
  return hmacHex(String(sa?.private_key || ''), 'dawaya-anon-write-key-v1');
}

export function anonWriteConfig(env = {}) {
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId)) return null;
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId) return null;
  const db = env.OTP_DB && typeof env.OTP_DB.prepare === 'function' ? env.OTP_DB : null;
  if (!db) return null;
  return { projectId, sa, db };
}

const tooMany = (headers, retryAfterSec) => json(
  headers, 429,
  { ok: false, error: 'TOO_MANY_REQUESTS', message: 'طلبات كتير في وقت قصير، استنى شوية وجرب تاني.', retryAfterSec },
  { 'Retry-After': String(retryAfterSec) },
);

export async function handleAnonWrite(context, fetchFn = fetch) {
  const { request, env = {} } = context;
  const headers = corsHeaders(request, 'POST, OPTIONS');
  try {
    if (!isOriginAllowed(request))
      return json(headers, 403, { ok: false, error: 'ORIGIN_NOT_ALLOWED' });
    const raw = await request.text();
    if (raw.length > MAX_BODY) throw invalid('طلب كبير زيادة عن اللزوم.');
    let body;
    try { body = JSON.parse(raw || '{}'); } catch { throw invalid('طلب غير صالح.'); }
    // Schema first: malformed spam never burns a counter or a write.
    const plan = validateAnonWrite(body);

    const cfg = anonWriteConfig(env);
    if (!cfg) return json(headers, 503, { ok: false, error: 'PUBLIC_WRITE_UNAVAILABLE' });

    await ensureSchema(cfg.db);
    maybeCleanup(context, cfg.db);
    const limits = ANON_LIMITS[plan.bucket];
    const clientIp = request.headers.get('cf-connecting-ip')
      || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    const secret = await anonHashSecret(env, cfg.sa);
    const ipKey = await hashedKey(secret, `anon-${cfg.projectId}-${plan.bucket}-ip`, clientIp);
    const ipLimit = await bumpWindowCounter(cfg.db, ipKey, limits.perIp);
    if (!ipLimit.ok) return tooMany(headers, ipLimit.retryAfterSec);
    const globalLimit = await bumpWindowCounter(
      cfg.db, `anon-${cfg.projectId}-${plan.bucket}-global`, limits.globalDaily);
    if (!globalLimit.ok) return tooMany(headers, globalLimit.retryAfterSec);

    const accessToken = await googleAccessToken(cfg.sa, fetchFn);
    const base = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents`;
    const authHeaders = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

    if (plan.completeId) {
      const docPath = `${base}/assessmentPairs/${encodeURIComponent(plan.completeId)}`;
      const getResp = await fetchFn(docPath, { headers: authHeaders });
      if (getResp.status === 404) throw err('NOT_FOUND', 404, 'التقييم مش موجود.');
      if (!getResp.ok) throw err('PUBLIC_WRITE_UNAVAILABLE', 503, 'الخدمة مش متاحة دلوقتي.');
      const existing = await getResp.json();
      const data = decodeFields(existing.fields);
      if (data.status !== 'started' || !constantTimeEqual(String(data.pairSecret || ''), plan.pairSecret))
        throw err('FORBIDDEN', 403, 'ما ينفعش تكمل التقييم ده.');
      const preScore = Number(data.preScore || 0);
      const patch = {
        postScore: plan.postScore,
        postTotal: plan.postTotal,
        scoreDelta: plan.postScore - preScore,
        improved: plan.postScore > preScore,
        completedMs: plan.now,
        status: 'completed',
      };
      const fields = encodeFields(patch);
      fields.updatedAt = { timestampValue: plan.nowIso };
      const commit = await fetchFn(`${base}:commit`, {
        method: 'POST', headers: authHeaders,
        body: JSON.stringify({
          writes: [{
            update: { name: existing.name, fields },
            updateMask: { fieldPaths: [...Object.keys(patch), 'updatedAt'] },
            currentDocument: { updateTime: existing.updateTime },
          }],
        }),
      });
      if (!commit.ok) throw err('PUBLIC_WRITE_UNAVAILABLE', 503, 'الخدمة مش متاحة دلوقتي.');
      return json(headers, 200, { ok: true, id: plan.completeId });
    }

    const fields = encodeFields(plan.fields);
    for (const [k, v] of Object.entries(plan.timestampFields || {}))
      fields[k] = { timestampValue: v };
    const create = await fetchFn(`${base}/${plan.collection}`, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ fields }),
    });
    if (!create.ok) throw err('PUBLIC_WRITE_UNAVAILABLE', 503, 'الخدمة مش متاحة دلوقتي.');
    const created = await create.json().catch(() => ({}));
    const id = String(created?.name || '').split('/').pop() || '';
    return json(headers, 200, { ok: true, ...(id ? { id } : {}) });
  } catch (e) {
    if (e instanceof AnonWriteError)
      return json(headers, e.status, { ok: false, error: e.code, message: e.message });
    return json(headers, 503, { ok: false, error: 'PUBLIC_WRITE_UNAVAILABLE' });
  }
}
