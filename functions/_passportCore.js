/**
 * Trusted Smart Passport PIN endpoints (Cloudflare Pages Functions).
 *
 *   POST /api/passport/:uid/view     { pin }  (anyone holding the QR/link)
 *   POST /api/passport/:uid/set-pin  { pin }  (the patient, ID token, uid match)
 *
 * Batch A fix: the shared health profile used to be publicly readable from
 * Firestore while sharing was enabled, with the PIN stored in plaintext in
 * the same document and checked only in the browser. Now:
 *  - firestore.rules makes passportShares owner-only;
 *  - the PIN lives only as a salted PBKDF2 hash in passportPinSecrets
 *    (no client read/write at all);
 *  - this endpoint verifies the PIN server-side, enforces a persistent
 *    lockout (5 failures -> 15 minutes) plus per-IP rate limiting, and
 *    only then returns the shared profile;
 *  - a legacy plaintext pin in passportShares is migrated to the hash and
 *    deleted from the share document on first successful view / set-pin.
 *
 * Same trust model as the order-flow endpoints: fail-closed project
 * allow-list, service account must match the project, strict body shape.
 */
import {
  ALLOWED_PROJECTS, isAllowedOrigin, verifyIdToken, googleAccessToken,
  decodeFields, encodeFields,
} from './_orderFlowCore.js';

const MAX_BODY = 2048;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;
const rateBuckets = new Map();

class PassportError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}
const err = (code, status, msg) => new PassportError(code, status, msg);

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
export const passportOptions = ({ request, env }) =>
  new Response(null, { status: 204, headers: cors(request, env) });
export const resetPassportRateLimitsForTests = () => rateBuckets.clear();

function enforceRateLimit(key, limit) {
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
  if (b.count > limit) throw err('RATE_LIMITED', 429, 'محاولات كتير في وقت قصير، استنى شوية وجرب تاني.');
}

const b64 = (bytes) => {
  let bin = ''; for (const x of bytes) bin += String.fromCharCode(x);
  return btoa(bin);
};
const unb64 = (str) => Uint8Array.from(atob(String(str || '')), (c) => c.charCodeAt(0));

export async function hashPin(pin, saltB64) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: PBKDF2_ITERATIONS },
    key, 256);
  return b64(new Uint8Array(bits));
}

export async function makePinSecret(pin, now = Date.now()) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  return {
    salt, hash: await hashPin(pin, salt), iterations: PBKDF2_ITERATIONS,
    failedCount: 0, lockedUntil: 0, updatedAt: now,
  };
}

function timingSafeEqual(a, b) {
  const x = String(a || ''), y = String(b || '');
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

export async function pinMatchesSecret(pin, secret) {
  if (!secret?.salt || !secret?.hash) return false;
  return timingSafeEqual(await hashPin(pin, secret.salt), secret.hash);
}

function validPin(pin) {
  return typeof pin === 'string' && /^[0-9]{4,8}$/.test(pin.trim());
}

export async function handlePassport(kind, context, fetchFn = fetch) {
  const { request, env = {}, params = {} } = context;
  const headers = cors(request, env);
  try {
    if (!['view', 'set-pin'].includes(kind)) throw err('INVALID_INPUT', 400, 'طلب غير صالح.');
    const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
    if (!ALLOWED_PROJECTS.has(projectId))
      throw err('PASSPORT_NOT_CONFIGURED', 503, 'خدمة البطاقة الصحية لسه مش مهيأة.');
    let sa;
    try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
    if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
      throw err('PASSPORT_NOT_CONFIGURED', 503, 'خدمة البطاقة الصحية لسه مش مهيأة.');
    const uid = String(params.uid || '').trim();
    if (!uid || uid.length > 128 || uid.includes('/') || uid.startsWith('DWY-'))
      throw err('INVALID_INPUT', 400, 'رابط بطاقة غير صالح.');
    const clientIp = request.headers.get('CF-Connecting-IP')
      || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'unknown';
    enforceRateLimit(`passport-ip:${clientIp}`, 30);
    enforceRateLimit(`passport-uid:${uid}`, 20);

    const raw = await request.text();
    if (raw.length > MAX_BODY) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
    let body; try { body = JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some((k) => k !== 'pin') || !validPin(body.pin))
      throw err('INVALID_INPUT', 400, 'أدخل رمز PIN من 4 إلى 8 أرقام.');
    const pin = body.pin.trim();
    const now = Date.now();

    if (kind === 'set-pin') {
      const auth = request.headers.get('Authorization') || '';
      const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
      const claims = await verifyIdToken(idToken, projectId, fetchFn);
      if (!claims || claims.uid !== uid)
        throw err('FORBIDDEN', 403, 'تقدر تعيّن PIN لبطاقتك انت بس.');
    }

    const accessToken = await googleAccessToken(sa, fetchFn);
    const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    const docName = (path) => `projects/${projectId}/databases/(default)/documents/${path}`;
    const fsGet = async (path) => {
      const resp = await fetchFn(`${base}/${path}`, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (resp.status === 404) return null;
      if (!resp.ok) throw err('PASSPORT_UNAVAILABLE', 503, 'خدمة البطاقة الصحية مش متاحة دلوقتي.');
      return resp.json();
    };
    const commit = async (writes) => {
      const resp = await fetchFn(`${base}:commit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes }),
      });
      if (!resp.ok) throw err('PASSPORT_UNAVAILABLE', 503, 'خدمة البطاقة الصحية مش متاحة دلوقتي.');
      return resp.json();
    };
    const patchWrite = (path, fields, precondition) => ({
      update: { name: docName(path), fields: encodeFields(fields) },
      updateMask: { fieldPaths: Object.keys(fields) },
      ...(precondition ? { currentDocument: precondition } : {}),
    });
    // Deleting a field via REST: include it in the mask, omit it from fields.
    const deleteFieldWrite = (path, field, precondition) => ({
      update: { name: docName(path), fields: {} },
      updateMask: { fieldPaths: [field] },
      ...(precondition ? { currentDocument: precondition } : {}),
    });

    if (kind === 'set-pin') {
      const secret = await makePinSecret(pin, now);
      const shareDoc = await fsGet(`passportShares/${encodeURIComponent(uid)}`);
      const writes = [patchWrite(`passportPinSecrets/${encodeURIComponent(uid)}`, secret)];
      if (shareDoc && 'pin' in decodeFields(shareDoc.fields))
        writes.push(deleteFieldWrite(
          `passportShares/${encodeURIComponent(uid)}`, 'pin', { updateTime: shareDoc.updateTime }));
      await commit(writes);
      return reply({ ok: true }, 200, headers);
    }

    // view
    const [shareDoc, secretDoc] = await Promise.all([
      fsGet(`passportShares/${encodeURIComponent(uid)}`),
      fsGet(`passportPinSecrets/${encodeURIComponent(uid)}`),
    ]);
    const share = shareDoc ? decodeFields(shareDoc.fields) : null;
    if (!share || share.revoked === true || !(Number(share.expiresAt) > now))
      throw err('PASSPORT_INACTIVE', 403, 'البطاقة غير مفعّلة للمشاركة حالياً أو انتهت مدتها.');
    const secret = secretDoc ? decodeFields(secretDoc.fields) : null;
    if (secret && Number(secret.lockedUntil || 0) > now)
      throw err('PASSPORT_LOCKED', 429, 'محاولات PIN غلط كتير. استنى 15 دقيقة وجرب تاني.');

    let matched = false;
    let legacyPin = '';
    if (secret?.hash) matched = await pinMatchesSecret(pin, secret);
    else if (typeof share.pin === 'string' && share.pin) {
      legacyPin = share.pin;
      matched = timingSafeEqual(pin, legacyPin.trim());
    }

    if (!matched) {
      // Persistent failure counter (survives isolate restarts / IP rotation).
      const failedCount = Number(secret?.failedCount || 0) + 1;
      const patch = {
        failedCount,
        lockedUntil: failedCount >= MAX_FAILURES ? now + LOCKOUT_MS : 0,
        updatedAt: now,
      };
      try {
        await commit([patchWrite(
          `passportPinSecrets/${encodeURIComponent(uid)}`, patch,
          secretDoc ? { updateTime: secretDoc.updateTime } : { exists: false })]);
      } catch { /* a lost counter increment never reveals the profile */ }
      throw err('PIN_INCORRECT', 401, 'رمز الـ PIN غير صحيح.');
    }

    const writes = [];
    if (legacyPin) {
      // Migrate plaintext PIN -> salted hash and erase it from the share doc.
      writes.push(patchWrite(
        `passportPinSecrets/${encodeURIComponent(uid)}`, await makePinSecret(pin, now)));
      writes.push(deleteFieldWrite(
        `passportShares/${encodeURIComponent(uid)}`, 'pin', { updateTime: shareDoc.updateTime }));
    } else if (secret && (Number(secret.failedCount || 0) > 0 || Number(secret.lockedUntil || 0) > 0)) {
      writes.push(patchWrite(
        `passportPinSecrets/${encodeURIComponent(uid)}`,
        { failedCount: 0, lockedUntil: 0, updatedAt: now },
        { updateTime: secretDoc.updateTime }));
    }
    const logId = `log-${now}-${Math.random().toString(36).slice(2, 10)}`;
    writes.push({
      update: {
        name: docName(`passportShares/${encodeURIComponent(uid)}/accessLogs/${logId}`),
        fields: encodeFields({ accessedAt: now, note: 'passport_viewed' }),
      },
      currentDocument: { exists: false },
    });
    try { await commit(writes); } catch { /* profile reveal already authorized */ }

    return reply({
      ok: true,
      share: {
        expiresAt: Number(share.expiresAt),
        createdAt: Number(share.createdAt || 0),
        photoUrl: typeof share.photoUrl === 'string' ? share.photoUrl : '',
        authDisplayName: typeof share.authDisplayName === 'string' ? share.authDisplayName : '',
        sharedProfile: share.sharedProfile || null,
        sharedSchedules: Array.isArray(share.sharedSchedules) ? share.sharedSchedules : [],
        sharedPrescriptions: Array.isArray(share.sharedPrescriptions) ? share.sharedPrescriptions : [],
      },
    }, 200, headers);
  } catch (e) {
    if (e instanceof PassportError)
      return reply({ ok: false, code: e.code, message: e.message }, e.status, headers);
    return reply({ ok: false, code: 'PASSPORT_UNAVAILABLE', message: 'خدمة البطاقة الصحية مش متاحة دلوقتي.' }, 503, headers);
  }
}

export const makePassportHandlers = (kind) => ({
  onRequestPost: (context) => handlePassport(kind, context),
  onRequestOptions: passportOptions,
});
