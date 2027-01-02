/**
 * Standard Web Push (RFC 8030/8291/8292) — server core, no dependencies.
 *
 * This is the iPhone path: Safari 16.4+ exposes PushManager only to a
 * home-screen web app, and Apple delivers to the subscription endpoint
 * directly (FCM cannot reach it). Android keeps using FCM in _pushCore.js;
 * this module only knows how to validate a subscription, encrypt one
 * aes128gcm payload, sign VAPID, and POST it to an allowlisted push host.
 *
 * Security invariants:
 * - The endpoint is attacker-controlled input stored per user, so every
 *   send re-validates it against a push-service host allowlist (Apple,
 *   FCM, Mozilla, Windows), https only, no credentials, no non-443 port,
 *   and redirects are never followed (anti-SSRF).
 * - Subscription keys are shape-checked (65-byte uncompressed P-256 point,
 *   >=16-byte auth secret) and the point must import as a real P-256 key.
 * - The VAPID private key comes only from the Cloudflare secret
 *   WEB_PUSH_VAPID_PRIVATE_KEY; it is never logged or returned.
 */
import { resilientFetch } from './_resilienceCore.js';
const resilientDefaultFetch = (url, init) => resilientFetch(url, init, { timeoutMs: 8000 });


const MAX_ENDPOINT_CHARS = 2048;
const MAX_PAYLOAD_BYTES = 3500; // one aes128gcm record, safely under Apple's 4KB
const RECORD_SIZE = 4096;

/** Push-service hosts we will ever POST to. Suffix match is dot-boundaried. */
const ALLOWED_ENDPOINT_HOSTS = [
  'web.push.apple.com', // Apple (iPhone/iPad/macOS Safari)
  'push.apple.com',
  'fcm.googleapis.com', // Chrome / Chromium standard Web Push
  'android.googleapis.com',
  'updates.push.services.mozilla.com', // Firefox
  'push.services.mozilla.com',
  'notify.windows.com', // Edge / Windows (per-region subdomains)
];

const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export function base64UrlToBytes(value) {
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/=+$/, '');
  if (!clean || clean.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(clean)) return null;
  try {
    const bin = atob(clean.replace(/-/g, '+').replace(/_/g, '/')
      + '='.repeat((4 - (clean.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function bytesToBase64Url(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (const b of view) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concatBytes(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

/** True only for an https URL on a known push-service host. */
export function isAllowedPushEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT_CHARS) return false;
  let url;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  if (url.hash) return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_ENDPOINT_HOSTS.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`),
  );
}

/**
 * Validate a PushSubscription JSON ({ endpoint, keys: { p256dh, auth } }).
 * Returns the normalized subscription or null. Extra fields are rejected
 * by the caller-facing wrapper; here only the needed shape is checked so
 * stored entries can be re-validated before every send.
 */
export function validateWebPushSubscription(subscription) {
  if (!isMap(subscription) || !isMap(subscription.keys)) return null;
  const endpoint = typeof subscription.endpoint === 'string'
    ? subscription.endpoint.trim() : '';
  if (!isAllowedPushEndpoint(endpoint)) return null;
  const p256dh = typeof subscription.keys.p256dh === 'string'
    ? subscription.keys.p256dh.trim() : '';
  const auth = typeof subscription.keys.auth === 'string'
    ? subscription.keys.auth.trim() : '';
  const p256dhBytes = base64UrlToBytes(p256dh);
  const authBytes = base64UrlToBytes(auth);
  // Uncompressed P-256 point: 0x04 || X(32) || Y(32). Auth secret >= 16 bytes.
  if (!p256dhBytes || p256dhBytes.length !== 65 || p256dhBytes[0] !== 0x04) return null;
  if (!authBytes || authBytes.length < 16 || authBytes.length > 64) return null;
  return { endpoint, keys: { p256dh, auth } };
}

/** The p256dh point must be a real curve point, not just 65 shaped bytes. */
export async function isValidP256PublicKey(p256dh) {
  const bytes = base64UrlToBytes(p256dh);
  if (!bytes || bytes.length !== 65 || bytes[0] !== 0x04) return false;
  try {
    await crypto.subtle.importKey(
      'raw', bytes, { name: 'ECDH', namedCurve: 'P-256' }, false, [],
    );
    return true;
  } catch {
    return false;
  }
}

async function hkdf(ikm, salt, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8,
  );
  return new Uint8Array(bits);
}

async function importEphemeralPrivate(privateBytes, publicBytes) {
  return crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256',
    d: bytesToBase64Url(privateBytes),
    x: bytesToBase64Url(publicBytes.slice(1, 33)),
    y: bytesToBase64Url(publicBytes.slice(33, 65)),
  }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
}

/**
 * Encrypt one payload per RFC 8291 (aes128gcm, single record).
 * `salt` / `ephemeral` are injectable only so tests can reproduce the
 * RFC's published vector byte-for-byte; production always randomizes.
 */
export async function encryptWebPushPayload(subscription, payload, options = {}) {
  const valid = validateWebPushSubscription(subscription);
  if (!valid) throw new Error('invalid web push subscription');
  const plaintext = typeof payload === 'string'
    ? new TextEncoder().encode(payload)
    : new Uint8Array(payload);
  if (plaintext.length > MAX_PAYLOAD_BYTES) throw new Error('web push payload too large');

  const uaPublic = base64UrlToBytes(valid.keys.p256dh);
  const authSecret = base64UrlToBytes(valid.keys.auth);

  let asPrivate;
  let asPublic;
  if (options.ephemeral?.privateKey && options.ephemeral?.publicKey) {
    asPublic = base64UrlToBytes(options.ephemeral.publicKey);
    const asPrivateBytes = base64UrlToBytes(options.ephemeral.privateKey);
    if (!asPublic || asPublic.length !== 65 || !asPrivateBytes || asPrivateBytes.length !== 32)
      throw new Error('invalid ephemeral key');
    asPrivate = await importEphemeralPrivate(asPrivateBytes, asPublic);
  } else {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'],
    );
    asPrivate = pair.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  }
  const salt = options.salt
    ? base64UrlToBytes(options.salt)
    : crypto.getRandomValues(new Uint8Array(16));
  if (!salt || salt.length !== 16) throw new Error('invalid salt');

  const uaKey = await crypto.subtle.importKey(
    'raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [],
  );
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: uaKey }, asPrivate, 256,
  ));

  // RFC 8291 §3.3: combine ECDH secret with the auth secret.
  const keyInfo = concatBytes(
    new TextEncoder().encode('WebPush: info\0'), uaPublic, asPublic,
  );
  const ikm = await hkdf(ecdhSecret, authSecret, keyInfo, 32);
  // RFC 8188 aes128gcm key/nonce derivation from the salt.
  const cek = await hkdf(
    ikm, salt, new TextEncoder().encode('Content-Encoding: aes128gcm\0'), 16,
  );
  const nonce = await hkdf(
    ikm, salt, new TextEncoder().encode('Content-Encoding: nonce\0'), 12,
  );

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // 0x02 is the final-record padding delimiter (RFC 8188 §2).
  const record = concatBytes(plaintext, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, record,
  ));

  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE, false);
  header[20] = 65;
  header.set(asPublic, 21);
  return concatBytes(header, ciphertext);
}

/* ---------------- VAPID (RFC 8292) ---------------- */

function vapidConfig(env) {
  const publicKey = String(env?.WEB_PUSH_VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(env?.WEB_PUSH_VAPID_PRIVATE_KEY || '').trim();
  const subject = String(env?.WEB_PUSH_VAPID_SUBJECT || '').trim();
  const publicBytes = base64UrlToBytes(publicKey);
  if (!publicBytes || publicBytes.length !== 65 || publicBytes[0] !== 0x04) return null;
  if (!privateKey) return null;
  if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)) return null;
  return { publicKey, publicBytes, privateKey, subject };
}

export function webPushConfigured(env) {
  return Boolean(vapidConfig(env));
}

/**
 * Import the VAPID private key in whichever form the secret was stored:
 * raw 32-byte base64url `d` (the usual web-push form), a JWK JSON string,
 * or PKCS#8 (PEM or base64). The public key supplies x/y for the raw form.
 */
async function importVapidPrivateKey(config) {
  const { privateKey, publicBytes } = config;
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
  if (privateKey.startsWith('{')) {
    const jwk = JSON.parse(privateKey);
    return crypto.subtle.importKey('jwk', { ...jwk, kty: 'EC', crv: 'P-256' },
      algorithm, false, ['sign']);
  }
  if (privateKey.includes('BEGIN')) {
    const der = base64UrlToBytes(
      privateKey.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
        .replace(/\+/g, '-').replace(/\//g, '_'),
    );
    if (!der) throw new Error('invalid vapid key');
    return crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']);
  }
  const raw = base64UrlToBytes(privateKey);
  if (raw && raw.length === 32) {
    return crypto.subtle.importKey('jwk', {
      kty: 'EC', crv: 'P-256',
      d: bytesToBase64Url(raw),
      x: bytesToBase64Url(publicBytes.slice(1, 33)),
      y: bytesToBase64Url(publicBytes.slice(33, 65)),
    }, algorithm, false, ['sign']);
  }
  if (raw && raw.length > 32) {
    return crypto.subtle.importKey('pkcs8', raw, algorithm, false, ['sign']);
  }
  throw new Error('invalid vapid key');
}

/** Signed VAPID JWT for one push-service origin (aud), <=24h expiry. */
export async function createVapidJwt(env, endpoint, now = Date.now()) {
  const config = vapidConfig(env);
  if (!config || !isAllowedPushEndpoint(endpoint)) return null;
  const origin = new URL(endpoint).origin;
  const header = bytesToBase64Url(new TextEncoder().encode(
    JSON.stringify({ typ: 'JWT', alg: 'ES256' }),
  ));
  const claims = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({
    aud: origin,
    exp: Math.floor(now / 1000) + 12 * 60 * 60,
    sub: config.subject,
  })));
  const key = await importVapidPrivateKey(config);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, key,
    new TextEncoder().encode(`${header}.${claims}`),
  );
  return `${header}.${claims}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

/** 404/410 from a push service means the subscription is gone for good. */
export const isDeadWebPushStatus = (status) => status === 404 || status === 410;

const cleanTopic = (topic) => {
  const clean = String(topic || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  return clean || '';
};

/**
 * POST one encrypted notification to a subscription endpoint.
 * Returns { ok, status, dead } and never throws for HTTP failures;
 * throws only for invalid subscription / missing VAPID configuration,
 * which the caller treats as a skipped device.
 */
export async function sendWebPush({
  env, subscription, payload, ttl = 24 * 60 * 60, urgency = 'high',
  topic = '', fetchFn = resilientDefaultFetch, now = Date.now(),
}) {
  const valid = validateWebPushSubscription(subscription);
  if (!valid) throw new Error('invalid web push subscription');
  const config = vapidConfig(env);
  if (!config) throw new Error('web push not configured');
  const jwt = await createVapidJwt(env, valid.endpoint, now);
  const body = await encryptWebPushPayload(valid, payload);
  const headers = {
    Authorization: `vapid t=${jwt}, k=${config.publicKey}`,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(Math.max(0, Math.min(Number(ttl) || 0, 28 * 24 * 60 * 60))),
    Urgency: ['very-low', 'low', 'normal', 'high'].includes(urgency) ? urgency : 'high',
  };
  const clean = cleanTopic(topic);
  if (clean) headers.Topic = clean;
  const resp = await fetchFn(valid.endpoint, {
    method: 'POST',
    headers,
    body,
    // A push service must never bounce us somewhere else (anti-SSRF).
    redirect: 'manual',
  });
  return {
    ok: resp.status >= 200 && resp.status < 300,
    status: resp.status,
    dead: isDeadWebPushStatus(resp.status),
  };
}
