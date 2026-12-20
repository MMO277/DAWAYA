/**
 * Shared OTP core for /api/auth/request-otp and /api/auth/verify-otp.
 *
 * Fail-closed contract: BOTH endpoints require OTP_SIGNING_SECRET (>=32 chars),
 * the OTP_DB D1 binding, a configured email provider, and
 * FIREBASE_SERVICE_ACCOUNT_JSON. If any is missing the endpoints return 503
 * and never send email or mint/accept a token. There is deliberately NO
 * fallback signing secret and NO hardcoded provider secret.
 *
 * Provider preference: Brevo, then Resend, then the Google Apps Script
 * webhook — the webhook is only usable when GAS_EMAIL_SECRET is explicitly
 * set (its previous hardcoded fallback was removed).
 *
 * Distributed limits live in D1 (table otp_counters / otp_used_tokens) with
 * atomic upserts, so limits hold across all Pages isolates. Keys are
 * HMAC-SHA256 hashes of email/IP/jti — no raw email or IP is stored.
 */

export const OTP_PURPOSE = 'password-reset';
export const OTP_TTL_MS = 10 * 60 * 1000;

export const LIMITS = {
  requestIp: { limit: 8, windowSec: 600 },
  requestEmailHour: { limit: 5, windowSec: 3600 },
  requestGlobalHour: { limit: 300, windowSec: 3600 },
  emailCooldownSec: 45,
  verifyIp: { limit: 12, windowSec: 600 },
  tokenAttempts: 5,
};

const ALLOWED_ORIGINS = new Set([
  'https://dawaya.online',
  'https://www.dawaya.online',
  'https://dawaya.pages.dev',
  'https://mmo277.github.io',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://localhost:5173',
]);

export function isOriginAllowed(request) {
  const origin = request?.headers?.get('Origin') || '';
  return !origin || ALLOWED_ORIGINS.has(origin);
}

export function corsHeaders(request, methods = 'POST, OPTIONS') {
  const origin = request?.headers?.get('Origin') || '';
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://dawaya.online',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
}

export function json(headers, status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, ...extraHeaders } });
}

/**
 * Returns the full OTP config, or null when anything required is missing.
 * Callers must return 503 on null (fail closed, both endpoints).
 */
export function otpConfig(env = {}) {
  const signingSecret = String(env.OTP_SIGNING_SECRET || '').trim();
  const serviceAccountJson = String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  const db = env.OTP_DB && typeof env.OTP_DB.prepare === 'function' ? env.OTP_DB : null;

  const brevoKey = String(env.BREVO_API_KEY || '').trim();
  const resendKey = String(env.RESEND_API_KEY || '').trim();
  const gasUrl = String(env.GAS_EMAIL_WEBHOOK_URL || '').trim();
  const gasSecret = String(env.GAS_EMAIL_SECRET || '').trim();
  const fromEmail = String(env.OTP_FROM_EMAIL || '').trim();

  let provider = null;
  if (brevoKey && fromEmail) provider = { kind: 'brevo', key: brevoKey, fromEmail };
  else if (resendKey && fromEmail) provider = { kind: 'resend', key: resendKey, fromEmail };
  else if (gasUrl && gasSecret) provider = { kind: 'gas', url: gasUrl, secret: gasSecret, fromEmail };

  if (signingSecret.length < 32 || !serviceAccountJson || !db || !provider) return null;
  return { signingSecret, serviceAccountJson, db, provider };
}

/** Names (never values) of missing OTP config pieces, for 503 diagnostics. */
export function otpMissing(env = {}) {
  const missing = [];
  if (String(env.OTP_SIGNING_SECRET || '').trim().length < 32) missing.push('OTP_SIGNING_SECRET');
  if (!env.OTP_DB || typeof env.OTP_DB.prepare !== 'function') missing.push('OTP_DB');
  if (!String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()) missing.push('FIREBASE_SERVICE_ACCOUNT_JSON');
  const hasProvider =
    (String(env.BREVO_API_KEY || '').trim() && String(env.OTP_FROM_EMAIL || '').trim()) ||
    (String(env.RESEND_API_KEY || '').trim() && String(env.OTP_FROM_EMAIL || '').trim()) ||
    (String(env.GAS_EMAIL_WEBHOOK_URL || '').trim() && String(env.GAS_EMAIL_SECRET || '').trim());
  if (!hasProvider) missing.push('EMAIL_PROVIDER');
  return missing;
}

// ---------- crypto helpers ----------

export function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64UrlToBytes(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacKey(secret, usages) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, usages);
}

export async function hmacHex(secret, text) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret, ['sign']), new TextEncoder().encode(text));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Domain-separated hashed D1 key; raw email/IP/jti never reaches storage. */
export async function hashedKey(secret, scope, value) {
  return `${scope}:${await hmacHex(secret, `otp-key:${scope}:${value}`)}`;
}

export async function signChallenge(payload, secret) {
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret, ['sign']), new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyChallenge(token, secret) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const valid = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(secret, ['verify']),
      fromBase64UrlToBytes(parts[1]),
      new TextEncoder().encode(parts[0]),
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64UrlToBytes(parts[0])));
    if (!payload || typeof payload !== 'object') return null;
    // Tokens minted before jti/purpose existed are rejected on purpose.
    if (payload.purpose !== OTP_PURPOSE || !payload.jti || !payload.email || !payload.otpHash) return null;
    return payload;
  } catch {
    return null;
  }
}

export function generateOtp() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  // Rejection-free enough for 6 digits; modulo bias is negligible here and
  // attempts are capped at 5 per token in D1.
  return String(100000 + (arr[0] % 900000));
}

export function newJti() {
  return crypto.randomUUID();
}

// ---------- D1 counters ----------

const schemaReadyByDb = new WeakMap();
export function ensureSchema(db) {
  let schemaReady = schemaReadyByDb.get(db);
  if (!schemaReady) {
    schemaReady = (async () => {
      await db.batch([
        db.prepare('CREATE TABLE IF NOT EXISTS otp_counters (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL)'),
        db.prepare('CREATE INDEX IF NOT EXISTS idx_otp_counters_exp ON otp_counters(expires_at)'),
        db.prepare('CREATE TABLE IF NOT EXISTS otp_used_tokens (jti_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)'),
        db.prepare('CREATE INDEX IF NOT EXISTS idx_otp_used_exp ON otp_used_tokens(expires_at)'),
      ]);
    })().catch((err) => {
      schemaReadyByDb.delete(db);
      throw err;
    });
    schemaReadyByDb.set(db, schemaReady);
  }
  return schemaReady;
}

/** Delete expired rows. Called opportunistically; expiry also bounds growth. */
export async function cleanupExpired(db, nowSec = Math.floor(Date.now() / 1000)) {
  await db.batch([
    db.prepare('DELETE FROM otp_counters WHERE expires_at <= ?').bind(nowSec),
    db.prepare('DELETE FROM otp_used_tokens WHERE expires_at <= ?').bind(nowSec),
  ]);
}

export function maybeCleanup(context, db) {
  // ~5% of requests sweep expired rows in the background (no user latency).
  if (Math.random() < 0.05 && context?.waitUntil) {
    context.waitUntil(cleanupExpired(db).catch(() => {}));
  }
}

/**
 * Atomic fixed-window counter. Returns { ok, count, retryAfterSec }.
 * The upsert increments in one statement, so concurrent isolates cannot
 * both slip under the limit.
 */
export async function bumpWindowCounter(db, baseKey, { limit, windowSec }, nowSec = Math.floor(Date.now() / 1000)) {
  const bucket = Math.floor(nowSec / windowSec);
  const expiresAt = (bucket + 1) * windowSec;
  const row = await db
    .prepare(
      `INSERT INTO otp_counters (key, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(`${baseKey}:${bucket}`, expiresAt)
    .first();
  const count = Number(row?.count || 0);
  return { ok: count <= limit, count, retryAfterSec: Math.max(1, expiresAt - nowSec) };
}

/**
 * Atomic cooldown claim: succeeds only if no unexpired claim exists.
 * Returns { ok, retryAfterSec }.
 */
export async function claimCooldown(db, key, cooldownSec, nowSec = Math.floor(Date.now() / 1000)) {
  const expiresAt = nowSec + cooldownSec;
  const row = await db
    .prepare(
      `INSERT INTO otp_counters (key, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = 1, expires_at = excluded.expires_at
       WHERE otp_counters.expires_at <= ?
       RETURNING expires_at`,
    )
    .bind(key, expiresAt, nowSec)
    .first();
  if (row) return { ok: true, retryAfterSec: 0 };
  const existing = await db.prepare('SELECT expires_at FROM otp_counters WHERE key = ?').bind(key).first();
  return { ok: false, retryAfterSec: Math.max(1, Number(existing?.expires_at || expiresAt) - nowSec) };
}

/**
 * Atomically claim one verify attempt against a token (max LIMITS.tokenAttempts
 * across all isolates, correct or not — parallel guessing cannot exceed it).
 */
export async function claimTokenAttempt(db, jtiKey, tokenExpSec, nowSec = Math.floor(Date.now() / 1000)) {
  const row = await db
    .prepare(
      `INSERT INTO otp_counters (key, count, expires_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(jtiKey, Math.max(tokenExpSec, nowSec + 60))
    .first();
  const count = Number(row?.count || 0);
  return { ok: count <= LIMITS.tokenAttempts, count };
}

/** Insert-or-fail replay guard. Returns true only for the first claim. */
export async function claimUsedToken(db, jtiHash, tokenExpSec, nowSec = Math.floor(Date.now() / 1000)) {
  const row = await db
    .prepare('INSERT OR IGNORE INTO otp_used_tokens (jti_hash, expires_at) VALUES (?, ?) RETURNING jti_hash')
    .bind(jtiHash, Math.max(tokenExpSec, nowSec + 60))
    .first();
  return Boolean(row);
}
