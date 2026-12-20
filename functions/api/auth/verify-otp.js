/**
 * Cloudflare Pages Function
 * Endpoint: POST /api/auth/verify-otp
 * Verifies the HMAC-SHA256 challengeToken (jti + purpose required) + 6-digit
 * OTP, mints a Google OAuth2 access token from FIREBASE_SERVICE_ACCOUNT_JSON
 * using WebCrypto RS256, and updates the user's Firebase Auth password via
 * Identity Toolkit Admin API.
 *
 * Fail-closed: same contract as request-otp (OTP_SIGNING_SECRET + OTP_DB +
 * provider + service account, else 503). Distributed D1 limits: IP 12/10min,
 * 5 attempts per token across all isolates, used-token replay guard.
 */
import {
  claimTokenAttempt, claimUsedToken, constantTimeEqual, corsHeaders,
  ensureSchema, hashedKey, hmacHex, isOriginAllowed, json, LIMITS,
  maybeCleanup, otpConfig, otpMissing, toBase64Url, verifyChallenge, bumpWindowCounter,
} from '../../_otpCore.js';

function pemToArrayBuffer(pem) {
  const cleaned = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, '');
  const bin = atob(cleaned);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function getGoogleAdminAccessToken(serviceAccount) {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claimB64 = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: serviceAccount.client_email,
        scope: 'https://www.googleapis.com/auth/identitytoolkit',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const signingInput = `${headerB64}.${claimB64}`;
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(signingInput));
  const assertion = `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`,
  });
  if (!tokenResp.ok) throw new Error('GOOGLE_OAUTH_FAILED');
  const data = await tokenResp.json();
  return data.access_token;
}

export async function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: corsHeaders(context.request) });
}

export async function onRequestPost(context) {
  const headers = corsHeaders(context.request);
  try {
    if (!isOriginAllowed(context.request)) {
      return json(headers, 403, { ok: false, error: 'ORIGIN_NOT_ALLOWED' });
    }
    const body = await context.request.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();
    const otp = String(body.otp || '').trim();
    const newPassword = String(body.newPassword || '');
    const challengeToken = String(body.challengeToken || '');

    if (!email || !/^\d{6}$/.test(otp) || newPassword.length < 6 || !challengeToken) {
      return json(headers, 400, { ok: false, error: 'INVALID_INPUT' });
    }

    const cfg = otpConfig(context.env || {});
    if (!cfg) return json(headers, 503, { ok: false, error: 'OTP_UNAVAILABLE', missing: otpMissing(context.env || {}) });

    await ensureSchema(cfg.db);
    maybeCleanup(context, cfg.db);

    const clientIp = context.request.headers.get('cf-connecting-ip') || 'unknown';
    const ipKey = await hashedKey(cfg.signingSecret, 'verify-ip', clientIp);
    const ipLimit = await bumpWindowCounter(cfg.db, ipKey, LIMITS.verifyIp);
    if (!ipLimit.ok) {
      return json(headers, 429, { ok: false, error: 'TOO_MANY_ATTEMPTS', retryAfterSec: ipLimit.retryAfterSec }, { 'Retry-After': String(ipLimit.retryAfterSec) });
    }

    const payload = await verifyChallenge(challengeToken, cfg.signingSecret);
    if (!payload || payload.email !== email) {
      return json(headers, 400, { ok: false, error: 'INVALID_OR_TAMPERED_TOKEN' });
    }
    if (Date.now() > Number(payload.exp || 0)) {
      return json(headers, 400, { ok: false, error: 'OTP_EXPIRED' });
    }
    const tokenExpSec = Math.floor(Number(payload.exp) / 1000);

    const attemptKey = await hashedKey(cfg.signingSecret, 'token-attempts', payload.jti);
    const attempt = await claimTokenAttempt(cfg.db, attemptKey, tokenExpSec);
    if (!attempt.ok) {
      return json(headers, 429, { ok: false, error: 'OTP_LOCKED_TOO_MANY_TRIES' });
    }

    const expectedHash = await hmacHex(cfg.signingSecret, `${email}:${otp}`);
    if (!constantTimeEqual(expectedHash, String(payload.otpHash || ''))) {
      return json(headers, 400, { ok: false, error: 'INVALID_OTP' });
    }

    // Replay guard: first claim wins, across all isolates. Claimed before
    // the password update so a token can never be spent twice.
    const usedKey = await hashedKey(cfg.signingSecret, 'used-token', payload.jti);
    const firstUse = await claimUsedToken(cfg.db, usedKey, tokenExpSec);
    if (!firstUse) {
      return json(headers, 400, { ok: false, error: 'OTP_ALREADY_USED' });
    }

    const serviceAccount = JSON.parse(cfg.serviceAccountJson);
    const accessToken = await getGoogleAdminAccessToken(serviceAccount);
    const projectId = serviceAccount.project_id;

    const lookupResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:lookup`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: [email] }),
      },
    );
    const lookupData = await lookupResp.json().catch(() => ({}));
    const userRecord = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
    if (!lookupResp.ok || !userRecord?.localId) {
      return json(headers, 404, { ok: false, error: 'USER_NOT_FOUND' });
    }

    const updateResp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:update`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ localId: userRecord.localId, password: newPassword }),
      },
    );
    if (!updateResp.ok) {
      return json(headers, 500, { ok: false, error: 'PASSWORD_UPDATE_FAILED' });
    }

    return json(headers, 200, { ok: true });
  } catch {
    return json(headers, 500, { ok: false, error: 'INTERNAL_ERROR' });
  }
}
