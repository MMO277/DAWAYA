/**
 * Registered-email gate for forgot-password (owner decision 2026-12-31:
 * tell the user plainly when the email is not registered).
 *
 * The check runs server-side against Firebase Auth (Identity Toolkit
 * Admin accounts:lookup) with the service account already held as a
 * Cloudflare secret — no secret ever reaches the browser. The service
 * account needs the Firebase Authentication Viewer role
 * (roles/firebaseauth.viewer) for the lookup; without it this fails
 * closed with 503 and NO reset email is sent.
 *
 * Enumeration abuse is bounded by distributed D1 counters (hashed
 * IP/email keys, same pattern as OTP): IP 5/10min, email 3/hour,
 * global 200/hour. Raw email/IP are never stored.
 */
import {
  bumpWindowCounter, corsHeaders, ensureSchema, hashedKey, hmacHex,
  isOriginAllowed, json, maybeCleanup, toBase64Url,
} from './_otpCore.js';
import { ALLOWED_PROJECTS } from './_orderFlowCore.js';

export const RESET_LIMITS = {
  ip: { limit: 5, windowSec: 600 },
  emailHour: { limit: 3, windowSec: 3600 },
  globalHour: { limit: 200, windowSec: 3600 },
};

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function passwordResetConfig(env = {}, { requireWebKey = false } = {}) {
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId)) return null;
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId) return null;
  const db = env.OTP_DB && typeof env.OTP_DB.prepare === 'function' ? env.OTP_DB : null;
  if (!db) return null;
  const webApiKey = String(env.FIREBASE_WEB_API_KEY || '').trim();
  if (requireWebKey && !webApiKey) return null;
  return { projectId, sa, db, webApiKey };
}

async function hashSecret(env, sa) {
  const configured = String(env?.OTP_SIGNING_SECRET || '').trim();
  if (configured.length >= 32) return configured;
  return hmacHex(String(sa?.private_key || ''), 'dawaya-password-reset-key-v1');
}

function pemBytes(pem) {
  const bin = atob(String(pem || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

const tokenCache = new Map();
async function adminAccessToken(sa, fetchFn) {
  const nowSec = Math.floor(Date.now() / 1000);
  const cacheKey = `${sa.project_id}:${sa.client_email}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.expiresAt - 60 > nowSec) return hit.token;
  const head = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = toBase64Url(new TextEncoder().encode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/identitytoolkit',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec, exp: nowSec + 3600,
  })));
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key,
    new TextEncoder().encode(`${head}.${claim}`));
  const resp = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(`${head}.${claim}.${toBase64Url(new Uint8Array(sig))}`)}`,
  });
  if (!resp.ok) throw new Error('GOOGLE_OAUTH_FAILED');
  const data = await resp.json();
  if (!data?.access_token) throw new Error('GOOGLE_OAUTH_FAILED');
  if (tokenCache.size >= 4) tokenCache.clear();
  tokenCache.set(cacheKey, { token: data.access_token, expiresAt: nowSec + Number(data.expires_in || 3600) });
  return data.access_token;
}

/**
 * { registered, hasPassword } for an email, from Firebase Auth itself.
 * Throws on any upstream failure so callers fail closed (no email sent).
 */
export async function lookupRegisteredEmail(cfg, email, fetchFn = fetch) {
  const accessToken = await adminAccessToken(cfg.sa, fetchFn);
  const resp = await fetchFn(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/accounts:lookup`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: [email] }),
    },
  );
  if (!resp.ok) throw new Error(`AUTH_LOOKUP_FAILED_${resp.status}`);
  const data = await resp.json().catch(() => ({}));
  const user = Array.isArray(data?.users) ? data.users[0] : null;
  if (!user?.localId) return { registered: false, hasPassword: false };
  const providers = Array.isArray(user.providerUserInfo) ? user.providerUserInfo : [];
  return {
    registered: true,
    hasPassword: providers.some((p) => p?.providerId === 'password'),
    disabled: user.disabled === true,
  };
}

const tooMany = (headers, retryAfterSec) => json(
  headers, 429,
  { ok: false, error: 'TOO_MANY_REQUESTS', retryAfterSec },
  { 'Retry-After': String(retryAfterSec) },
);

export const notRegistered = (headers) => json(headers, 404, {
  ok: false,
  error: 'EMAIL_NOT_REGISTERED',
  message: 'الإيميل ده مش مسجل عندنا في دوايا. اتأكد من الإيميل أو اعمل حساب جديد.',
});

export const googleOnly = (headers) => json(headers, 409, {
  ok: false,
  error: 'GOOGLE_ONLY_ACCOUNT',
  message: 'الإيميل ده مسجل عندنا بحساب Google من غير كلمة مرور. سجل دخول بجوجل على طول.',
});

/**
 * POST /api/auth/password-reset { email }
 * Sends the Firebase reset link ONLY when the email is registered with
 * a password. Unregistered -> 404 EMAIL_NOT_REGISTERED (owner's choice).
 */
export async function handlePasswordReset(context, fetchFn = fetch) {
  const { request, env = {} } = context;
  const headers = corsHeaders(request, 'POST, OPTIONS');
  try {
    if (!isOriginAllowed(request))
      return json(headers, 403, { ok: false, error: 'ORIGIN_NOT_ALLOWED' });
    const raw = await request.text();
    if (raw.length > 4096)
      return json(headers, 400, { ok: false, error: 'INVALID_INPUT' });
    let body;
    try { body = JSON.parse(raw || '{}'); } catch { body = {}; }
    const email = String(body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254)
      return json(headers, 400, { ok: false, error: 'INVALID_EMAIL' });

    const cfg = passwordResetConfig(env, { requireWebKey: true });
    if (!cfg) return json(headers, 503, { ok: false, error: 'PASSWORD_RESET_UNAVAILABLE' });

    await ensureSchema(cfg.db);
    maybeCleanup(context, cfg.db);
    const clientIp = request.headers.get('cf-connecting-ip')
      || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    const secret = await hashSecret(env, cfg.sa);
    const [ipKey, emailKey] = await Promise.all([
      hashedKey(secret, `reset-${cfg.projectId}-ip`, clientIp),
      hashedKey(secret, `reset-${cfg.projectId}-email`, email),
    ]);
    const ipLimit = await bumpWindowCounter(cfg.db, ipKey, RESET_LIMITS.ip);
    if (!ipLimit.ok) return tooMany(headers, ipLimit.retryAfterSec);
    const emailLimit = await bumpWindowCounter(cfg.db, emailKey, RESET_LIMITS.emailHour);
    if (!emailLimit.ok) return tooMany(headers, emailLimit.retryAfterSec);
    const globalLimit = await bumpWindowCounter(
      cfg.db, `reset-${cfg.projectId}-global`, RESET_LIMITS.globalHour);
    if (!globalLimit.ok) return tooMany(headers, globalLimit.retryAfterSec);

    const found = await lookupRegisteredEmail(cfg, email, fetchFn);
    if (!found.registered) return notRegistered(headers);
    if (!found.hasPassword) return googleOnly(headers);
    if (found.disabled)
      return json(headers, 403, { ok: false, error: 'ACCOUNT_DISABLED' });

    const sendResp = await fetchFn(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(cfg.webApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
      },
    );
    if (!sendResp.ok) {
      console.error('[DAWAYA RESET] sendOobCode failed', sendResp.status);
      return json(headers, 502, { ok: false, error: 'RESET_EMAIL_FAILED' });
    }
    return json(headers, 200, { ok: true, mode: 'link' });
  } catch (e) {
    console.error('[DAWAYA RESET] unavailable', String(e?.message || e).slice(0, 120));
    return json(headers, 503, { ok: false, error: 'PASSWORD_RESET_UNAVAILABLE' });
  }
}

export const passwordResetOptions = ({ request }) => new Response(null, {
  status: 204, headers: corsHeaders(request, 'POST, OPTIONS'),
});
