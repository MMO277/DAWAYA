/**
 * Staging-only track (2026-12-26): pharmacy-system linking + Push.
 *
 * Hard gates, in order, for every handler in this module:
 *   1. FIREBASE_PROJECT_ID must be the staging project AND
 *      DAWAYA_STAGING_FEATURES must list this track. On production
 *      (dawaya-343f8) every handler answers 503 FEATURE_NOT_ENABLED
 *      before reading a body or a token, so merging this code can
 *      never light the feature up for real users.
 *   2. A verified Firebase ID token (linking test / push) or the
 *      pharmacy's own API key, hash-compared (inventory dry-run).
 *      No token -> 401. Platform owner/admin alone -> 403: linking
 *      config and push devices belong to their owner only.
 *   3. Commerce is untouched: nothing here reads or writes orders,
 *      chat or Rx content, and acceptingOrders is never consulted
 *      or changed. Push payloads are fixed generic text (no PHI,
 *      no chat/Rx content, no external URLs).
 *
 * Linking honesty: there is no real pharmacy system to talk to yet,
 * and Cloudflare Workers cannot pin a resolved IP, so a live fetch
 * to a pharmacy-entered URL would still carry a DNS-rebinding
 * (TOCTOU) window. This track therefore validates the stored
 * config end-to-end (URL shape + DNS answers must all be public)
 * and runs the documented health contract against a local mock
 * adapter. It NEVER reports "linked": the best result is
 * status "mock_contract_ok_not_linked", linked:false. Live fetch
 * stays off until a pinned-egress proxy or a real pharmacy trial
 * with an allow-listed host exists.
 *
 * Push honesty: registrations (FCM token or Web Push subscription)
 * are stored server-only (Firestore rules deny all client access).
 * Sending works only via FCM HTTP v1 with the staging service
 * account, to the caller's own devices, fixed test text. Web Push
 * subscriptions are accepted and stored, but the Web Push sender
 * (VAPID + payload encryption) is not implemented yet: without
 * VAPID keys the answer is 503 PUSH_NOT_CONFIGURED, with keys it
 * is 503 PUSH_WEBPUSH_SENDER_PENDING. Never a fake "sent".
 */
import {
  ALLOWED_PROJECTS, verifyIdToken, checkNotRevoked, googleAccessToken,
  decodeFields, encodeFields, enforceRateLimit, isAllowedOrigin,
} from './_orderFlowCore.js';

export const STAGING_PROJECT_ID = 'dawaya-staging-962ea';
export const STAGING_FEATURE_FLAG = 'linking-push-storage-barcode';
export const LINKING_TIMEOUT_MS = 5000;
export const LINKING_MAX_RESPONSE_BYTES = 16384;
export const INVENTORY_DRY_RUN_MAX_ITEMS = 500;
export const PUSH_MAX_DEVICES_PER_USER = 10;

const MAX_BODY = 262144; // inventory dry-run batches; others are tiny
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export class StagingFeatureError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}
const err = (code, status, msg) => new StagingFeatureError(code, status, msg);
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/* ---------------- staging gate ---------------- */

export function stagingGate(env = {}) {
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  const flags = String(env.DAWAYA_STAGING_FEATURES || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  if (projectId !== STAGING_PROJECT_ID || !ALLOWED_PROJECTS.has(projectId)
      || !flags.includes(STAGING_FEATURE_FLAG)) {
    return { ok: false, code: 'FEATURE_NOT_ENABLED', status: 503 };
  }
  return { ok: true, projectId };
}

function requireStaging(env) {
  const gate = stagingGate(env);
  if (!gate.ok) throw err(gate.code, gate.status,
    'الميزة دي لسه في التجربة ومش مفعّلة هنا.');
  return gate.projectId;
}

function serviceAccount(env, projectId) {
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId) return null;
  return sa;
}

/* ---------------- SSRF-safe URL + IP validation ---------------- */

function parseIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  // Reject leading-zero / out-of-range spellings some resolvers
  // reinterpret (octal): only canonical dotted decimal is allowed.
  if (parts.some((p, i) => p > 255 || String(p) !== m[i + 1])) return 'invalid';
  return parts;
}

export function isPublicIpv4(parts) {
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return false;            // this-net, private, loopback
  if (a === 169 && b === 254) return false;                      // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;             // private
  if (a === 192 && b === 168) return false;                      // private
  if (a === 192 && b === 0) return false;                        // IETF special / TEST-NET-1-ish
  if (a === 198 && (b === 18 || b === 19)) return false;         // benchmarking
  if (a === 198 && b === 51) return false;                       // TEST-NET-2
  if (a === 203 && b === 0) return false;                        // TEST-NET-3
  if (a === 100 && b >= 64 && b <= 127) return false;            // CGNAT (incl. 100.100.100.200 metadata)
  if (a >= 224) return false;                                    // multicast / reserved / broadcast
  return true;
}

/** Expand an IPv6 literal to 8 groups, or null when malformed. */
export function parseIpv6(host) {
  let h = String(host || '').toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  if (!h.includes(':')) return null;
  // Embedded IPv4 tail (::ffff:127.0.0.1) -> two hex groups.
  const v4 = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (v4) {
    const parts = parseIpv4(v4[1]);
    if (!parts || parts === 'invalid') return null;
    const hi = ((parts[0] << 8) | parts[1]).toString(16);
    const lo = ((parts[2] << 8) | parts[3]).toString(16);
    h = `${h.slice(0, v4.index)}${hi}:${lo}`;
  }
  const halves = h.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (left.length + right.length > 8) return null;
  const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

export function isPublicIpv6(g) {
  const [a, b] = g;
  if (g.every((x) => x === 0)) return false;                     // :: unspecified
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return false; // ::1 loopback
  if ((a & 0xffc0) === 0xfe80) return false;                     // fe80::/10 link-local
  if ((a & 0xfe00) === 0xfc00) return false;                     // fc00::/7 unique-local (incl. fd00:ec2::254)
  if ((a & 0xff00) === 0xff00) return false;                     // multicast
  if (a === 0x2001 && b === 0x0db8) return false;                // documentation
  if (a === 0x0100) return false;                                // 100::/64 discard
  // IPv4-mapped / compatible: judge by the embedded IPv4.
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isPublicIpv4([g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff]);
  }
  if ((a & 0xe000) !== 0x2000) return false;                     // only global unicast 2000::/3
  return true;
}

export function isPublicIpLiteral(host) {
  const v4 = parseIpv4(host);
  if (v4 === 'invalid') return false;
  if (v4) return isPublicIpv4(v4);
  const v6 = parseIpv6(host);
  if (v6) return isPublicIpv6(v6);
  return null; // not an IP literal
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home', '.lan', '.corp', '.intranet'];

/**
 * Validate a pharmacy-system URL for server-side use. HTTPS only,
 * port 443 only, no embedded credentials, no fragment, no private
 * hostnames or IP literals. Returns { ok, url, host } or
 * { ok:false, code } — never echoes credentials back.
 */
export function validateLinkingUrl(raw) {
  const value = String(raw || '').trim();
  if (!value || value.length > 500) return { ok: false, code: 'URL_MISSING_OR_TOO_LONG' };
  let url;
  try { url = new URL(value); } catch { return { ok: false, code: 'URL_INVALID' }; }
  if (url.protocol !== 'https:') return { ok: false, code: 'URL_NOT_HTTPS' };
  if (url.username || url.password) return { ok: false, code: 'URL_HAS_CREDENTIALS' };
  if (url.hash) return { ok: false, code: 'URL_HAS_FRAGMENT' };
  if (url.port && url.port !== '443') return { ok: false, code: 'URL_PORT_NOT_443' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253) return { ok: false, code: 'URL_HOST_INVALID' };
  if (host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, code: 'URL_HOST_PRIVATE' };
  }
  const literal = isPublicIpLiteral(host);
  if (literal === false) return { ok: false, code: 'URL_HOST_PRIVATE' };
  if (literal === null) {
    // Hostname: dotted, LDH labels, alphabetic TLD. Bare names and
    // numeric TLDs (127.1 style tricks) are refused.
    if (!host.includes('.')) return { ok: false, code: 'URL_HOST_INVALID' };
    const labels = host.split('.');
    if (labels.some((l) => !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) {
      return { ok: false, code: 'URL_HOST_INVALID' };
    }
    if (!/^[a-z]{2,}$/.test(labels[labels.length - 1])) return { ok: false, code: 'URL_HOST_INVALID' };
  }
  url.hostname = host;
  return { ok: true, url: url.toString(), host, isIpLiteral: literal !== null };
}

/**
 * Resolve a hostname through DNS-over-HTTPS (fixed resolver host)
 * and require EVERY A/AAAA answer to be a public IP. CNAME chains
 * are followed with the same host validation, depth-capped.
 * NOTE: this proves the name is public at check time; it does not
 * pin the connection (Workers cannot), which is exactly why the
 * live fetch stays off and only the mock contract runs.
 */
export async function resolveHostPublic(host, fetchFn = fetch, depth = 0) {
  const literal = isPublicIpLiteral(host);
  if (literal !== null) return literal
    ? { ok: true, addresses: [host] }
    : { ok: false, code: 'DNS_PRIVATE_ADDRESS' };
  if (depth > 3) return { ok: false, code: 'DNS_CNAME_TOO_DEEP' };
  const query = async (type) => {
    const resp = await fetchFn(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
      { headers: { accept: 'application/dns-json' },
        signal: AbortSignal.timeout(3000) });
    if (!resp.ok) throw new Error('doh');
    const data = await resp.json();
    return Array.isArray(data?.Answer) ? data.Answer : [];
  };
  let answers;
  try {
    answers = [...await query('A'), ...await query('AAAA')];
  } catch {
    return { ok: false, code: 'DNS_LOOKUP_FAILED' };
  }
  const addresses = [];
  for (const ans of answers) {
    const data = String(ans?.data || '').trim().replace(/\.$/, '');
    if (ans?.type === 1 || ans?.type === 28) {
      if (isPublicIpLiteral(data) !== true) return { ok: false, code: 'DNS_PRIVATE_ADDRESS' };
      addresses.push(data);
    } else if (ans?.type === 5) {
      const target = validateLinkingUrl(`https://${data}/`);
      if (!target.ok) return { ok: false, code: 'DNS_PRIVATE_ADDRESS' };
      const nested = await resolveHostPublic(target.host, fetchFn, depth + 1);
      if (!nested.ok) return nested;
      addresses.push(...nested.addresses);
    }
  }
  if (!addresses.length) return { ok: false, code: 'DNS_NO_ADDRESS' };
  return { ok: true, addresses: [...new Set(addresses)] };
}

/* ---------------- mock adapter + inventory contract ---------------- */

/**
 * The documented health contract a real pharmacy system must meet:
 * GET {apiBaseUrl}/health -> 200 JSON
 * { ok:true, service:'dawaya-pharmacy-system', version:'x.y' }
 * The mock adapter plays that contract locally so the whole path
 * (auth, config, SSRF validation, response handling) is exercised
 * without pretending a real system answered.
 */
export function mockAdapterHealth() {
  return {
    mode: 'mock',
    linked: false,
    contract: { method: 'GET', path: '/health', expectStatus: 200,
      expectBody: { ok: true, service: 'dawaya-pharmacy-system', version: 'x.y' } },
    simulatedResponse: { status: 200,
      body: { ok: true, service: 'dawaya-pharmacy-system', version: 'mock-1' } },
  };
}

export function checkHealthContract(status, body) {
  return status === 200 && isMap(body) && body.ok === true
    && body.service === 'dawaya-pharmacy-system'
    && typeof body.version === 'string' && body.version.length <= 32;
}

/** Validate an inventory push payload WITHOUT applying it. */
export function validateInventoryDryRun(body) {
  if (!isMap(body) || !Array.isArray(body.items)) return { ok: false, code: 'ITEMS_MISSING' };
  if (body.items.length === 0 || body.items.length > INVENTORY_DRY_RUN_MAX_ITEMS) {
    return { ok: false, code: 'ITEMS_COUNT' };
  }
  const seen = new Set();
  let rxOnly = 0;
  for (const item of body.items) {
    if (!isMap(item)) return { ok: false, code: 'ITEM_INVALID' };
    const medId = String(item.medId || '').trim();
    const barcode = String(item.barcode || '').trim();
    if (!medId && !barcode) return { ok: false, code: 'ITEM_NO_ID' };
    if (medId && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(medId)) return { ok: false, code: 'ITEM_MED_ID' };
    if (barcode && !/^\d{8,14}$/.test(barcode)) return { ok: false, code: 'ITEM_BARCODE' };
    const key = medId || `bc:${barcode}`;
    if (seen.has(key)) return { ok: false, code: 'ITEM_DUPLICATE' };
    seen.add(key);
    const price = Number(item.price);
    const qty = Number(item.qty);
    if (!Number.isFinite(price) || price < 0 || price > 1000000) return { ok: false, code: 'ITEM_PRICE' };
    if (!Number.isInteger(qty) || qty < 0 || qty > 1000000) return { ok: false, code: 'ITEM_QTY' };
    if (item.rxOnly !== undefined && typeof item.rxOnly !== 'boolean') return { ok: false, code: 'ITEM_RX_FLAG' };
    if (item.rxOnly) rxOnly += 1;
    if (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 160)) {
      return { ok: false, code: 'ITEM_NAME' };
    }
  }
  return { ok: true, count: body.items.length, rxOnlyCount: rxOnly };
}

/* ---------------- hashing / key compare ---------------- */

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqualHex(a, b) {
  const x = String(a || ''); const y = String(b || '');
  if (!/^[0-9a-f]{64}$/.test(x) || !/^[0-9a-f]{64}$/.test(y)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/* ---------------- push registration validation ---------------- */

const WEBPUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
  '.notify.windows.com',
];

export function validatePushRegistration(body) {
  if (!isMap(body)) return { ok: false, code: 'BODY_INVALID' };
  if (body.kind === 'fcm') {
    const token = String(body.token || '').trim();
    if (token.length < 20 || token.length > 4096 || /\s/.test(token)) {
      return { ok: false, code: 'FCM_TOKEN_INVALID' };
    }
    return { ok: true, kind: 'fcm', secret: token, record: { kind: 'fcm', fcmToken: token } };
  }
  if (body.kind === 'webpush') {
    const sub = body.subscription;
    if (!isMap(sub) || !isMap(sub.keys)) return { ok: false, code: 'SUBSCRIPTION_INVALID' };
    const checked = validateLinkingUrl(String(sub.endpoint || ''));
    if (!checked.ok) return { ok: false, code: 'ENDPOINT_INVALID' };
    const hostOk = WEBPUSH_HOST_SUFFIXES.some((s) => s.startsWith('.')
      ? checked.host.endsWith(s) : checked.host === s);
    if (!hostOk) return { ok: false, code: 'ENDPOINT_HOST_NOT_PUSH_SERVICE' };
    const p256dh = String(sub.keys.p256dh || '');
    const auth = String(sub.keys.auth || '');
    if (!/^[A-Za-z0-9_-]{80,120}$/.test(p256dh)) return { ok: false, code: 'P256DH_INVALID' };
    if (!/^[A-Za-z0-9_-]{16,48}$/.test(auth)) return { ok: false, code: 'AUTH_KEY_INVALID' };
    return { ok: true, kind: 'webpush', secret: checked.url,
      record: { kind: 'webpush', endpoint: checked.url, p256dh, authKey: auth } };
  }
  return { ok: false, code: 'KIND_INVALID' };
}

/** Decide whether a send may proceed; never fakes a send. */
export function pushSendGate(env, registrations) {
  const regs = Array.isArray(registrations) ? registrations.filter((r) => r && !r.disabled) : [];
  if (!regs.length) return { ok: false, code: 'NO_DEVICES_REGISTERED', status: 409 };
  const fcm = regs.filter((r) => r.kind === 'fcm' && r.fcmToken);
  if (fcm.length) {
    if (!serviceAccount(env, STAGING_PROJECT_ID)) {
      return { ok: false, code: 'PUSH_NOT_CONFIGURED', status: 503 };
    }
    return { ok: true, via: 'fcm', targets: fcm.slice(0, PUSH_MAX_DEVICES_PER_USER) };
  }
  const vapidReady = Boolean(String(env.VAPID_PUBLIC_KEY || '').trim()
    && String(env.VAPID_PRIVATE_KEY || '').trim()
    && String(env.VAPID_SUBJECT || '').trim());
  if (!vapidReady) return { ok: false, code: 'PUSH_NOT_CONFIGURED', status: 503 };
  return { ok: false, code: 'PUSH_WEBPUSH_SENDER_PENDING', status: 503 };
}

export function buildFcmMessage(token) {
  // Fixed generic text only: no order/chat/Rx content ever rides push.
  return {
    message: {
      token,
      notification: { title: 'دوايا', body: 'دي رسالة تجربة من بيئة الاختبار.' },
      data: { type: 'staging_test' },
      android: { priority: 'normal' },
      webpush: { headers: { Urgency: 'normal' } },
    },
  };
}

/* ---------------- Rx storage upload metadata ---------------- */

export const RX_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
export const RX_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const RX_RETENTION_MS = 24 * 60 * 60 * 1000;

export function validateRxUploadMeta(meta, now = Date.now()) {
  if (!isMap(meta)) return { ok: false, code: 'META_INVALID' };
  const pharmacyId = String(meta.pharmacyId || '');
  const patientUid = String(meta.patientUid || '');
  if (!ID_RE.test(pharmacyId) || !ID_RE.test(patientUid)) return { ok: false, code: 'ID_INVALID' };
  if (!RX_UPLOAD_TYPES.includes(String(meta.contentType || ''))) return { ok: false, code: 'TYPE_INVALID' };
  const size = Number(meta.size);
  if (!Number.isInteger(size) || size <= 0 || size > RX_UPLOAD_MAX_BYTES) return { ok: false, code: 'SIZE_INVALID' };
  const expiresAt = Number(meta.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now || expiresAt > now + RX_RETENTION_MS + 60000) {
    return { ok: false, code: 'EXPIRY_INVALID' };
  }
  return { ok: true, path: `rx_private/${pharmacyId}/${patientUid}/` };
}

/* ---------------- HTTP plumbing ---------------- */

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Dawaya-Pharmacy-Id, X-Dawaya-Api-Key',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store', Vary: 'Origin',
  };
  if (isAllowedOrigin(origin, env)
      || origin === 'https://dawaya-staging.pages.dev') {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

async function readJsonBody(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY) throw err('INVALID_INPUT', 400, 'طلب كبير زيادة عن اللزوم.');
  try { return JSON.parse(raw || '{}'); } catch { throw err('INVALID_INPUT', 400, 'طلب غير صالح.'); }
}

function firestore(env, projectId, fetchFn) {
  const sa = serviceAccount(env, projectId);
  if (!sa) throw err('NOT_CONFIGURED', 503, 'الخدمة لسه مش مهيأة في بيئة التجربة.');
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const headers = async () => ({
    Authorization: `Bearer ${await googleAccessToken(sa, fetchFn)}`,
    'Content-Type': 'application/json',
  });
  return {
    sa,
    async get(path) {
      const resp = await fetchFn(`${base}/${path}`, { headers: await headers() });
      if (resp.status === 404) return null;
      if (!resp.ok) throw err('UNAVAILABLE', 503, 'الخدمة مش متاحة دلوقتي.');
      const doc = await resp.json();
      return { fields: decodeFields(doc.fields), updateTime: doc.updateTime };
    },
    async patch(path, data) {
      const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join('&');
      const resp = await fetchFn(`${base}/${path}?${mask}`, {
        method: 'PATCH', headers: await headers(),
        body: JSON.stringify({ fields: encodeFields(data) }),
      });
      if (!resp.ok) throw err('UNAVAILABLE', 503, 'الحفظ ما تمش، جرب تاني.');
      return resp.json();
    },
    async remove(path) {
      const resp = await fetchFn(`${base}/${path}`, { method: 'DELETE', headers: await headers() });
      if (!resp.ok && resp.status !== 404) throw err('UNAVAILABLE', 503, 'الحذف ما تمش، جرب تاني.');
    },
    async queryByUid(collection, uid, limit) {
      const resp = await fetchFn(`${base}:runQuery`, {
        method: 'POST', headers: await headers(),
        body: JSON.stringify({ structuredQuery: {
          from: [{ collectionId: collection }],
          where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL',
            value: { stringValue: uid } } },
          limit,
        } }),
      });
      if (!resp.ok) throw err('UNAVAILABLE', 503, 'الخدمة مش متاحة دلوقتي.');
      const rows = await resp.json();
      return (Array.isArray(rows) ? rows : [])
        .map((r) => r.document).filter(Boolean)
        .map((d) => ({ id: String(d.name || '').split('/').pop(), ...decodeFields(d.fields) }));
    },
  };
}

async function requireUser(request, env, projectId, fetchFn, verifyFn) {
  const auth = request.headers.get('Authorization') || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!idToken) throw err('UNAUTHORIZED', 401, 'سجل دخول الأول.');
  const claims = await verifyFn(idToken, projectId, fetchFn);
  if (!claims?.uid) throw err('UNAUTHORIZED', 401, 'جلسة الدخول مش صالحة، سجل دخول تاني.');
  await checkNotRevoked(idToken, claims, env, fetchFn);
  enforceRateLimit(`staging-features:${claims.uid}`, 30);
  return claims;
}

function wrap(handler) {
  return async (context, fetchFn = fetch, verifyFn = verifyIdToken) => {
    const { request, env = {} } = context;
    const headers = corsHeaders(request, env);
    try {
      const body = await handler({ request, env, fetchFn, verifyFn });
      return new Response(JSON.stringify(body), { status: 200, headers });
    } catch (e) {
      const known = e instanceof StagingFeatureError;
      return new Response(JSON.stringify({
        ok: false,
        error: known ? e.code : 'UNAVAILABLE',
        message: known ? e.message : 'الخدمة مش متاحة دلوقتي.',
      }), { status: known ? e.status : 503, headers });
    }
  };
}

export const stagingFeatureOptions = ({ request, env = {} }) =>
  new Response(null, { status: 204, headers: corsHeaders(request, env) });

/* ---------------- handlers ---------------- */

/** POST /api/pharmacy/linking/test-connection { pharmacyId } */
export const handleLinkingTestConnection = wrap(async ({ request, env, fetchFn, verifyFn }) => {
  const projectId = requireStaging(env);
  const claims = await requireUser(request, env, projectId, fetchFn, verifyFn);
  const body = await readJsonBody(request);
  const pharmacyId = String(body?.pharmacyId || '').trim();
  if (!ID_RE.test(pharmacyId)) throw err('INVALID_INPUT', 400, 'رقم صيدلية غير صالح.');
  const fs = firestore(env, projectId, fetchFn);
  const [roleDoc, pharmacyDoc, linkingDoc] = await Promise.all([
    fs.get(`roles/${encodeURIComponent(claims.uid)}`),
    fs.get(`commercePharmacies/${encodeURIComponent(pharmacyId)}`),
    fs.get(`commercePharmacyLinkingPrivate/${encodeURIComponent(pharmacyId)}`),
  ]);
  const role = roleDoc?.fields || {};
  if (role.active === false) throw err('FORBIDDEN', 403, 'الحساب ده موقوف.');
  const isOwner = (role.role === 'pharmacy_owner' && String(role.pharmacyId || '') === pharmacyId)
    || String(pharmacyDoc?.fields?.ownerUid || '') === claims.uid;
  // Platform owner/admin alone is NOT enough: linking config is the
  // pharmacy owner's private setup (same rule as Firestore).
  if (!isOwner) throw err('FORBIDDEN', 403, 'اختبار الربط لمالك الصيدلية بس.');
  const linking = linkingDoc?.fields?.linking;
  if (!isMap(linking) || (!String(linking.apiBaseUrl || '').trim()
      && !String(linking.webhookUrl || '').trim())) {
    throw err('LINKING_NOT_CONFIGURED', 409,
      'لسه مفيش عنوان سيستم محفوظ للصيدلية دي، فمفيش حاجة تتختبر.');
  }
  const checks = [];
  for (const [field, label] of [['apiBaseUrl', 'api'], ['webhookUrl', 'webhook']]) {
    const raw = String(linking[field] || '').trim();
    if (!raw) continue;
    const checked = validateLinkingUrl(raw);
    if (!checked.ok) {
      throw err('LINKING_URL_REJECTED', 422,
        `عنوان ${label} مرفوض لأسباب أمان (${checked.code}). لازم https على عنوان عام.`);
    }
    const resolved = await resolveHostPublic(checked.host, fetchFn);
    if (!resolved.ok) {
      throw err('LINKING_HOST_REJECTED', 422,
        `عنوان ${label} مش بيتحل لعنوان عام آمن (${resolved.code}).`);
    }
    checks.push({ field: label, host: checked.host,
      addresses: resolved.addresses.length, urlShape: 'ok', dnsPublic: true });
  }
  const mock = mockAdapterHealth();
  const contractOk = checkHealthContract(
    mock.simulatedResponse.status, mock.simulatedResponse.body);
  return {
    ok: true,
    linked: false,
    status: 'mock_contract_ok_not_linked',
    mode: 'mock',
    contractOk,
    checks,
    message: 'الإعدادات شكلها سليم وعنوانها عام، واتجربت على سيستم تجريبي (mock) بس. '
      + 'الربط الحقيقي لسه مش شغال ومفيش مزامنة حصلت.',
  };
});

/**
 * POST /api/pharmacy/linking/inventory-dry-run
 * Headers: X-Dawaya-Pharmacy-Id, X-Dawaya-Api-Key. Body { items }.
 * Validates the documented push contract and applies NOTHING.
 */
export const handleLinkingInventoryDryRun = wrap(async ({ request, env, fetchFn }) => {
  const projectId = requireStaging(env);
  const pharmacyId = String(request.headers.get('X-Dawaya-Pharmacy-Id') || '').trim();
  const apiKey = String(request.headers.get('X-Dawaya-Api-Key') || '').trim();
  if (!ID_RE.test(pharmacyId) || !apiKey || apiKey.length > 256) {
    throw err('UNAUTHORIZED', 401, 'مفتاح الربط ناقص أو غير صالح.');
  }
  enforceRateLimit(`linking-dry-run:${pharmacyId}`, 30);
  const fs = firestore(env, projectId, fetchFn);
  const linkingDoc = await fs.get(
    `commercePharmacyLinkingPrivate/${encodeURIComponent(pharmacyId)}`);
  const keyHash = String(linkingDoc?.fields?.linking?.keyHash || '');
  const presented = await sha256Hex(apiKey);
  if (!timingSafeEqualHex(presented, keyHash)) {
    throw err('UNAUTHORIZED', 401, 'مفتاح الربط غير صالح.');
  }
  const body = await readJsonBody(request);
  const validated = validateInventoryDryRun(body);
  if (!validated.ok) {
    throw err('INVENTORY_REJECTED', 422, `بيانات المخزون مرفوضة (${validated.code}).`);
  }
  return {
    ok: true,
    applied: false,
    status: 'dry_run_only_not_applied',
    items: validated.count,
    rxOnlyItems: validated.rxOnlyCount,
    message: 'البيانات شكلها مطابق للعقد، بس دي تجربة جافة: مفيش مخزون اتغير.',
  };
});

/** POST /api/push/subscribe — register own device. DELETE removes it. */
export const handlePushSubscribe = wrap(async ({ request, env, fetchFn, verifyFn }) => {
  const projectId = requireStaging(env);
  const claims = await requireUser(request, env, projectId, fetchFn, verifyFn);
  const body = await readJsonBody(request);
  const validated = validatePushRegistration(body);
  if (!validated.ok) throw err('REGISTRATION_REJECTED', 422, `تسجيل الجهاز مرفوض (${validated.code}).`);
  const fs = firestore(env, projectId, fetchFn);
  const docId = `${claims.uid}_${(await sha256Hex(validated.secret)).slice(0, 32)}`;
  if (request.method === 'DELETE') {
    await fs.remove(`pushSubscriptions/${encodeURIComponent(docId)}`);
    return { ok: true, registered: false, kind: validated.kind };
  }
  const existing = await fs.queryByUid('pushSubscriptions', claims.uid, PUSH_MAX_DEVICES_PER_USER + 1);
  if (existing.length >= PUSH_MAX_DEVICES_PER_USER
      && !existing.some((r) => r.id === docId)) {
    throw err('TOO_MANY_DEVICES', 409, 'وصلت لحد الأجهزة المسجلة، شيل جهاز قديم الأول.');
  }
  const now = Date.now();
  await fs.patch(`pushSubscriptions/${encodeURIComponent(docId)}`, {
    uid: claims.uid,
    ...validated.record,
    disabled: false,
    userAgent: String(request.headers.get('User-Agent') || '').slice(0, 160),
    createdAt: existing.find((r) => r.id === docId)?.createdAt || now,
    updatedAt: now,
  });
  return { ok: true, registered: true, kind: validated.kind,
    message: 'الجهاز اتسجل في بيئة التجربة بس.' };
});

/** POST /api/push/send-test — fixed text to the caller's own devices. */
export const handlePushSendTest = wrap(async ({ request, env, fetchFn, verifyFn }) => {
  const projectId = requireStaging(env);
  const claims = await requireUser(request, env, projectId, fetchFn, verifyFn);
  enforceRateLimit(`push-send-test:${claims.uid}`, 5);
  const fs = firestore(env, projectId, fetchFn);
  const registrations = await fs.queryByUid(
    'pushSubscriptions', claims.uid, PUSH_MAX_DEVICES_PER_USER);
  const gate = pushSendGate(env, registrations);
  if (!gate.ok) {
    throw err(gate.code, gate.status, gate.code === 'NO_DEVICES_REGISTERED'
      ? 'مفيش جهاز مسجل للحساب ده لسه.'
      : 'الإشعارات لسه مش مهيأة بمفاتيح إرسال، فمفيش حاجة اتبعتت.');
  }
  // FCM HTTP v1 with a messaging-scoped token minted from the same
  // staging service account. Any provider failure is reported as a
  // failure — a 200 here means FCM accepted the message.
  const accessToken = await googleMessagingAccessToken(fs.sa, fetchFn);
  let sent = 0;
  const failures = [];
  for (const target of gate.targets) {
    const resp = await fetchFn(
      `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(buildFcmMessage(target.fcmToken)),
        signal: AbortSignal.timeout(LINKING_TIMEOUT_MS),
      });
    if (resp.ok) sent += 1;
    else failures.push(resp.status);
  }
  if (!sent) throw err('PUSH_PROVIDER_REJECTED', 502, 'مزود الإشعارات رفض الإرسال، مفيش حاجة وصلت.');
  return { ok: true, sent, failed: failures.length, via: 'fcm',
    message: 'اتبعتت رسالة تجربة لأجهزتك المسجلة في بيئة الاختبار.' };
});

const b64u = (bytes) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function googleMessagingAccessToken(sa, fetchFn) {
  const nowSec = Math.floor(Date.now() / 1000);
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64u(new TextEncoder().encode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: nowSec, exp: nowSec + 3600,
  })));
  const pem = String(sa.private_key || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key,
    new TextEncoder().encode(`${head}.${claim}`));
  const resp = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(`${head}.${claim}.${b64u(new Uint8Array(sig))}`)}`,
  });
  if (!resp.ok) throw err('PUSH_NOT_CONFIGURED', 503, 'الإشعارات لسه مش مهيأة، فمفيش حاجة اتبعتت.');
  const data = await resp.json();
  if (!data?.access_token) throw err('PUSH_NOT_CONFIGURED', 503, 'الإشعارات لسه مش مهيأة، فمفيش حاجة اتبعتت.');
  return data.access_token;
}
