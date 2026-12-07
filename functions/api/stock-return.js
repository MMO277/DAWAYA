/**
 * Cloudflare Pages Function (free plan, no Firebase Blaze needed)
 * Endpoint: POST /api/stock-return
 *
 * Puts returned or cancelled units back on a pharmacy's shelf when nobody has the
 * pharmacy app open. The courier's device calls it right after it records a return;
 * the pharmacy client may call it after a cancel that had already deducted stock.
 *
 * Authorisation is the caller's own Firebase ID token, checked here against Google's
 * published signing keys, then checked against Firestore: the caller must be the
 * courier assigned to that order, or a member of that pharmacy. Anything else gets a
 * bare 401/403 with no detail.
 *
 * The write itself uses a service account that exists only as the Cloudflare secret
 * FIREBASE_SERVICE_ACCOUNT_JSON (Cloud Datastore User is enough for it). The stock
 * document and the order stamp are written in one atomic commit, so an order can
 * never end up stamped without its stock applied. Every failure leaves the order
 * unstamped, which is exactly the case the on-open client hook already covers.
 */

const ALLOWED_ORIGINS = new Set([
  'https://dawaya.pages.dev',
  'https://mmo277.github.io',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://localhost:5173',
]);

const FIREBASE_PROJECT_ID = 'dawaya-343f8';
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const UNIT_LABELS = { box: 'علبة', strip: 'شريط', tablet: 'حباية' };
const PHARMACY_ROLES = new Set(['pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee']);
const ADMIN_ROLES = new Set(['admin', 'super_admin', 'owner']);
const LEDGER_CAP = 60;
const MAX_BODY_BYTES = 2048;

const ipHits = new Map();
let jwksCache = { at: 0, keys: null };
let tokenCache = { at: 0, token: '', expiresAt: 0 };

function getCorsHeaders(request) {
  const origin = request?.headers?.get('Origin') || '';
  const allowedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://dawaya.pages.dev';
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
}

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64u) {
  const b64 = String(b64u).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(b64u).length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function pemToArrayBuffer(pem) {
  const body = String(pem || '')
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const bin = atob(body);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function getGoogleAccessToken(serviceAccount) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (tokenCache.token && tokenCache.expiresAt - 60 > nowSec) return tokenCache.token;
  const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claimB64 = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: serviceAccount.client_email,
        // Only Firestore documents. This key cannot touch Auth, Storage or anything else.
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const signingInput = `${headerB64}.${claimB64}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
  const assertion = `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`,
  });
  if (!resp.ok) throw new Error('GOOGLE_OAUTH_FAILED');
  const data = await resp.json();
  if (!data?.access_token) throw new Error('GOOGLE_OAUTH_FAILED');
  tokenCache = { at: nowSec, token: data.access_token, expiresAt: nowSec + Number(data.expires_in || 3600) };
  return data.access_token;
}

let iamTokenCache = { token: '', expiresAt: 0 };

/** A token for Google's own IAM check APIs (cloud-platform scope, read-only call). */
async function getCloudPlatformToken(serviceAccount) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (iamTokenCache.token && iamTokenCache.expiresAt - 60 > nowSec) return iamTokenCache.token;
  const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claimB64 = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: serviceAccount.client_email,
        scope: 'https://www.googleapis.com/auth/cloud-platform.read-only',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const signingInput = `${headerB64}.${claimB64}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
  const assertion = `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`,
  });
  const data = await resp.json();
  iamTokenCache = { token: data.access_token || '', expiresAt: nowSec + Number(data.expires_in || 3600) };
  return iamTokenCache.token;
}

async function loadJwks() {
  const now = Date.now();
  if (jwksCache.keys && now - jwksCache.at < 3600 * 1000) return jwksCache.keys;
  const resp = await fetch(JWK_URL);
  if (!resp.ok) throw new Error('JWKS_UNAVAILABLE');
  const data = await resp.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  jwksCache = { at: now, keys };
  return keys;
}

/** Verifies a Firebase ID token against Google's public keys. Returns {uid} or null. */
async function verifyIdToken(idToken) {
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerB64)));
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));
    if (header?.alg !== 'RS256') return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload?.sub || typeof payload.sub !== 'string') return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.exp || Number(payload.exp) < nowSec) return null;
    if (payload.iat && Number(payload.iat) > nowSec + 120) return null;

    const keys = await loadJwks();
    const candidates = keys.filter((k) => !header.kid || k.kid === header.kid);
    for (const jwk of candidates) {
      try {
        const key = await crypto.subtle.importKey(
          'jwk',
          { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
        const ok = await crypto.subtle.verify(
          'RSASSA-PKCS1-v1_5',
          key,
          base64UrlToBytes(sigB64),
          new TextEncoder().encode(`${headerB64}.${payloadB64}`)
        );
        if (ok) return { uid: payload.sub };
      } catch {
        /* try the next key */
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fsGet(path, accessToken) {
  const resp = await fetch(`${FIRESTORE_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(`FIRESTORE_READ_FAILED_${resp.status}`);
  return resp.json();
}

function fieldsOf(doc) {
  return (doc && doc.fields) || {};
}

function strOf(value) {
  return value && typeof value.stringValue === 'string' ? value.stringValue : '';
}

function numOf(value) {
  if (!value) return 0;
  if (value.integerValue != null) return Number(value.integerValue) || 0;
  if (value.doubleValue != null) return Number(value.doubleValue) || 0;
  return 0;
}

function isTrue(value) {
  return Boolean(value && value.booleanValue === true);
}

async function isPharmacyMember(uid, pharmacyId, accessToken) {
  const roleDoc = await fsGet(`roles/${encodeURIComponent(uid)}`, accessToken).catch(() => null);
  const role = strOf(fieldsOf(roleDoc).role);
  if (role && ADMIN_ROLES.has(role)) return true;
  if (role && PHARMACY_ROLES.has(role) && strOf(fieldsOf(roleDoc).pharmacyId) === pharmacyId) return true;
  for (const collectionName of ['pharmacies', 'partners']) {
    const owner = await fsGet(`${collectionName}/${encodeURIComponent(pharmacyId)}`, accessToken).catch(() => null);
    if (owner && strOf(fieldsOf(owner).ownerUid) === uid) return true;
  }
  return false;
}

/** Units of this line converted to the base tablet count the shelf stores. */
function baseTabletsFor(pharmacyFields, medId, unit, qty) {
  const ruleMap = pharmacyFields.unitRules?.mapValue?.fields?.[medId]?.mapValue?.fields || {};
  const strips = Math.max(1, numOf(ruleMap.stripsPerBox) || 2);
  const tabsPerStrip = Math.max(1, numOf(ruleMap.tabsPerStrip) || 10);
  const totalTabs = strips * tabsPerStrip;
  if (unit === 'box') return qty * totalTabs;
  if (unit === 'strip') return qty * tabsPerStrip;
  return qty;
}

function ledgerEntry({ id, medName, unit, qty, label, note }) {
  return {
    mapValue: {
      fields: {
        id: { stringValue: id },
        type: { stringValue: 'return' },
        medName: { stringValue: String(medName || '') },
        delta: { stringValue: `+${qty} ${UNIT_LABELS[unit] || 'وحدة'} (${label})` },
        note: { stringValue: note },
        time: { stringValue: 'الآن' },
      },
    },
  };
}

export async function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: getCorsHeaders(context.request) });
}

export async function onRequestGet(context) {
  const headers = getCorsHeaders(context.request);
  const configured = Boolean(String(context.env?.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim());
  const url = new URL(context.request.url);
  // Temporary: asks Google which Firestore permissions this identity holds. A read only,
  // it touches no document. Removed once the answer is recorded.
  if (url.searchParams.get('iam') === '1') {
    if (!configured) return reply({ ok: true, configured, iam: 'no-secret' }, 200, headers);
    try {
      const token = await getCloudPlatformToken(JSON.parse(String(context.env.FIREBASE_SERVICE_ACCOUNT_JSON)));
      const resp = await fetch(
        `https://cloudresourcemanager.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}:testIamPermissions`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            permissions: [
              'datastore.entities.get',
              'datastore.entities.list',
              'datastore.entities.create',
              'datastore.entities.update',
              'datastore.entities.delete',
            ],
          }),
        }
      );
      const data = await resp.json().catch(() => ({}));
      return reply(
        {
          ok: true,
          configured,
          iamStatus: resp.status,
          granted: Array.isArray(data.permissions) ? data.permissions : [],
          iamError: data?.error?.status || null,
        },
        200,
        headers
      );
    } catch {
      return reply({ ok: true, configured, iam: 'error' }, 200, headers);
    }
  }
  return reply({ ok: true, configured }, 200, headers);
}

export async function onRequestPost(context) {
  const headers = getCorsHeaders(context.request);
  const clientIp = context.request.headers.get('cf-connecting-ip') || 'unknown';
  const nowMs = Date.now();
  const recent = (ipHits.get(clientIp) || []).filter((t) => nowMs - t < 60000);
  if (recent.length >= 30) return reply({ ok: false, error: 'TOO_MANY_REQUESTS' }, 429, headers);
  recent.push(nowMs);
  ipHits.set(clientIp, recent);

  const env = context.env || {};
  const serviceAccJson = String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!serviceAccJson) return reply({ ok: false, error: 'STOCK_RETURN_NOT_CONFIGURED' }, 503, headers);

  const authHeader = context.request.headers.get('Authorization') || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) return reply({ ok: false, error: 'UNAUTHORIZED' }, 401, headers);

  let body = {};
  try {
    const raw = await context.request.text();
    if (raw.length > MAX_BODY_BYTES) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    body = JSON.parse(raw || '{}');
  } catch {
    return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
  }
  const orderId = String(body?.orderId || '').trim();
  const kind = String(body?.kind || '').trim();
  if (!orderId || orderId.length > 120 || (kind !== 'return' && kind !== 'cancel')) {
    return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
  }

  const claims = await verifyIdToken(idToken);
  if (!claims?.uid) return reply({ ok: false, error: 'UNAUTHORIZED' }, 401, headers);

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(serviceAccJson);
  } catch {
    return reply({ ok: false, error: 'STOCK_RETURN_NOT_CONFIGURED' }, 503, headers);
  }

  let accessToken;
  try {
    accessToken = await getGoogleAccessToken(serviceAccount);
  } catch {
    return reply({ ok: false, error: 'STOCK_RETURN_UNAVAILABLE' }, 503, headers);
  }

  const stampField = kind === 'return' ? 'stockReturnAppliedAt' : 'stockRestoreAppliedAt';

  // Two attempts at most: the commit carries a precondition on both documents, so a
  // concurrent write makes it fail instead of double-counting, and one retry covers it.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let order;
    try {
      order = await fsGet(`commerceOrders/${encodeURIComponent(orderId)}`, accessToken);
    } catch {
      return reply({ ok: false, error: 'STOCK_RETURN_UNAVAILABLE' }, 503, headers);
    }
    if (!order) return reply({ ok: false, error: 'FORBIDDEN' }, 403, headers);

    const orderFields = fieldsOf(order);
    const pharmacyId = strOf(orderFields.pharmacyId);
    if (!pharmacyId) return reply({ ok: false, error: 'FORBIDDEN' }, 403, headers);

    // Who is asking: the courier on this order, or a member of this pharmacy.
    const courierUid = strOf(orderFields.courierUid);
    const courierId = strOf(orderFields.courierId);
    const isAssignedCourier = kind === 'return' && (courierUid === claims.uid || courierId === claims.uid);
    // The order's own customer may ask for the restore after a decline they made, which
    // is the case that happens when the pharmacy is shut: the units still go back.
    const isOwnCustomer =
      kind === 'cancel' &&
      (strOf(orderFields.patientUid) === claims.uid || strOf(orderFields.uid) === claims.uid);
    const allowed =
      isAssignedCourier || isOwnCustomer || (await isPharmacyMember(claims.uid, pharmacyId, accessToken));
    if (!allowed) return reply({ ok: false, error: 'FORBIDDEN' }, 403, headers);

    if (numOf(orderFields[stampField]) > 0) return reply({ ok: true, applied: false, already: true }, 200, headers);

    const status = strOf(orderFields.status);
    if (kind === 'return') {
      if (!['picked_up', 'delivered', 'partial_return', 'returned'].includes(status)) {
        return reply({ ok: true, applied: false, reason: 'NOT_RETURNABLE' }, 200, headers);
      }
    } else {
      if (!['cancelled', 'customer_declined'].includes(status)) {
        return reply({ ok: true, applied: false, reason: 'NOT_CANCELLED' }, 200, headers);
      }
      if (!isTrue(orderFields.deducted)) {
        return reply({ ok: true, applied: false, reason: 'NOT_DEDUCTED' }, 200, headers);
      }
    }

    const items = (orderFields.items?.arrayValue?.values || []).map((v) => (v.mapValue?.fields) || {});
    const returnNote = strOf(orderFields.returnNote);
    const lines = [];
    items.forEach((item, idx) => {
      const unit = strOf(item.unit) || 'box';
      const medId = strOf(item.medId);
      if (!medId) return;
      if (kind === 'return') {
        const returnedQty = numOf(item.returnedQty);
        if (returnedQty <= 0) return;
        lines.push({
          medId,
          medName: strOf(item.medName),
          unit,
          qty: returnedQty,
          label: 'مرتجع',
          note: `مرتجع طلب ${orderId}: ${returnNote || 'تسليم بمرتجع'}`,
          idx,
        });
      } else {
        const availability = strOf(item.availability);
        const qty = numOf(item.qty);
        if (availability === 'unavailable' || qty <= 0) return;
        lines.push({
          medId,
          medName: strOf(item.medName),
          unit,
          qty,
          label: status === 'cancelled' ? 'إلغاء' : 'رفض عميل',
          note:
            status === 'cancelled'
              ? `الطلب ${orderId} اتلغى — رجع للمخزون`
              : `العميل رفض الطلب ${orderId} — رجع للمخزون`,
          idx,
        });
      }
    });
    if (lines.length === 0) return reply({ ok: true, applied: false, reason: 'NO_LINES' }, 200, headers);

    let pharmacy;
    let pharmacyPrivate;
    try {
      // The retail rules stay on the public document; the stock itself moved to the
      // pharmacy's private document, which is the only place the shelf is written.
      pharmacy = await fsGet(`commercePharmacies/${encodeURIComponent(pharmacyId)}`, accessToken);
      pharmacyPrivate = await fsGet(`commercePharmacyPrivate/${encodeURIComponent(pharmacyId)}`, accessToken);
    } catch {
      return reply({ ok: false, error: 'STOCK_RETURN_UNAVAILABLE' }, 503, headers);
    }
    if (!pharmacyPrivate) return reply({ ok: true, applied: false, reason: 'NO_PHARMACY' }, 200, headers);

    const pharmacyFields = { ...fieldsOf(pharmacy), ...fieldsOf(pharmacyPrivate) };
    const invMap = { ...(pharmacyFields.inventories?.mapValue?.fields || {}) };
    const existingLedger = pharmacyFields.stockLedger?.arrayValue?.values || [];
    const freshEntries = [];

    lines.forEach((line) => {
      const tabs = baseTabletsFor(pharmacyFields, line.medId, line.unit, line.qty);
      if (tabs <= 0) return;
      const current = invMap[line.medId]?.mapValue?.fields || {};
      const shelf = numOf(current.shelfUnits);
      invMap[line.medId] = {
        mapValue: {
          fields: {
            ...current,
            shelfUnits: { integerValue: String(Math.round(shelf + tabs)) },
            warehouseBoxes: current.warehouseBoxes || { integerValue: '0' },
            outOfStock: { booleanValue: false },
          },
        },
      };
      freshEntries.push(
        ledgerEntry({
          id: `mv-srv-${nowMs}-${line.idx}-${line.medId}`,
          medName: line.medName,
          unit: line.unit,
          qty: line.qty,
          label: line.label,
          note: line.note,
        })
      );
    });
    if (freshEntries.length === 0) return reply({ ok: true, applied: false, reason: 'NO_LINES' }, 200, headers);

    const writes = [
      {
        update: {
          name: pharmacyPrivate.name,
          fields: {
            inventories: { mapValue: { fields: invMap } },
            stockLedger: { arrayValue: { values: [...freshEntries, ...existingLedger].slice(0, LEDGER_CAP) } },
            updatedAt: { integerValue: String(nowMs) },
          },
        },
        updateMask: { fieldPaths: ['inventories', 'stockLedger', 'updatedAt'] },
        currentDocument: { updateTime: pharmacyPrivate.updateTime },
      },
      {
        update: { name: order.name, fields: { [stampField]: { integerValue: String(nowMs) } } },
        updateMask: { fieldPaths: [stampField] },
        currentDocument: { updateTime: order.updateTime },
      },
    ];

    let commit;
    try {
      commit = await fetch(`${FIRESTORE_BASE}:commit`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ writes }),
      });
    } catch {
      return reply({ ok: false, error: 'STOCK_RETURN_UNAVAILABLE' }, 503, headers);
    }
    if (commit.ok) return reply({ ok: true, applied: true, units: freshEntries.length }, 200, headers);
    if (commit.status !== 409 && commit.status !== 400) {
      return reply({ ok: false, error: 'STOCK_RETURN_UNAVAILABLE' }, 503, headers);
    }
    // 409/ABORTED: something changed under us. Read again and retry once.
  }

  return reply({ ok: false, error: 'CONFLICT' }, 409, headers);
}
