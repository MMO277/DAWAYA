/**
 * Push notifications (FCM HTTP v1) — server core, Cloudflare Pages Functions.
 *
 * Why this exists: order/chat alerts used to be raised only by an open
 * screen (dawayaNotifications.ts), so a locked phone heard nothing. This
 * core sends real push through Firebase Cloud Messaging, which is free on
 * the Spark plan (no billing, no Cloud Functions): the same service
 * account the order endpoints already use mints an OAuth token with the
 * firebase.messaging scope and posts to fcm.googleapis.com.
 *
 * Privacy/security invariants:
 * - Device tokens live in `pushDevices/{uid}` and dedupe stamps in
 *   `pushSent/{hash}`. Neither collection has a Firestore-rules match, so
 *   clients can neither read nor write them; only these endpoints (service
 *   account) touch them. No rules change is needed to ship this.
 * - Callers never choose recipient, title or body. The notify endpoint
 *   re-reads the order/thread with the service account, verifies the
 *   caller is a participant, and derives copy from the stored state.
 * - Chat notifications carry NO message content (generic "new message"),
 *   so nothing private rides FCM or the lock screen. Pharmacy new-order
 *   copy is equally generic (no patient/items/totals) and PRIVATE on the
 *   lock screen.
 * - Tokens are bound to an app: patient devices and Dawaya Pharmacies
 *   devices are separate audiences even for the same account, and a
 *   pharmacy binding is verified against pharmacy membership server-side
 *   (owner/admin alone is not a member and receives no pharmacy alerts).
 * - Every send is deduped create-only per (recipient, event), so the
 *   immediate hooks, the client chat hook and the 5-minute sweep can all
 *   fire for the same event and the phone still gets exactly one push.
 * - Commerce state is untouched: push never opens ordering, and a push
 *   failure never fails the order action that triggered it (best-effort,
 *   waitUntil where available).
 */
import {
  ALLOWED_PROJECTS, googleAccessToken, decodeFields, encodeFields,
  verifyIdToken, checkNotRevoked, enforceRateLimit, isAllowedOrigin,
} from './_orderFlowCore.js';
import { retentionSecretOk } from './_retentionCore.js';

export const PUSH_TOKEN_CAP = 10;
export const PUSH_TOKEN_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
export const CHAT_NOTIFY_WINDOW_MS = 15 * 60 * 1000;
export const SWEEP_WINDOW_MS = 20 * 60 * 1000;
const MAX_BODY = 8192;
const PHARMACY_MEMBER_ROLES = new Set([
  'pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'pharmacy_employee',
]);

/** Patient-facing copy per order status. Statuses not listed never push. */
export const ORDER_PUSH_COPY = {
  awaiting_customer: {
    title: 'الصيدلية قبلت طلبك — محتاج موافقتك',
    body: 'فيه أصناف متوفرة ونواقص، افتح الطلب ووافق أو ارفض.',
  },
  ready: {
    title: 'طلبك اتقبل واتجهّز',
    body: 'الصيدلية جهّزت طلبك بالكامل ومستني الخروج للتوصيل.',
  },
  partial_ready: {
    title: 'طلبك اتجهّز بالمتوفر',
    body: 'الصيدلية جهّزت الأصناف المتوفرة بعد موافقتك.',
  },
  picked_up: {
    title: 'طلبك في الطريق',
    body: 'المندوب استلم طلبك من الصيدلية وخرج للتوصيل.',
  },
  delivered: {
    title: 'طلبك وصل',
    body: 'تم تسليم طلبك. بالشفا إن شاء الله.',
  },
  rejected: {
    title: 'الصيدلية اعتذرت عن الطلب',
    body: 'تقدر تطلب من صيدلية تانية من داخل التطبيق.',
  },
  cancelled: {
    title: 'الطلب اتلغى',
    body: 'افتح طلباتك عشان تشوف التفاصيل.',
  },
  returned: {
    title: 'الطلب رجع للصيدلية',
    body: 'افتح طلباتك عشان تشوف التفاصيل.',
  },
};

/**
 * Pharmacy-facing copy (Dawaya Pharmacies app). Generic by design: no
 * patient name, items, totals, chat or prescription content — a locked
 * phone shows only that something new arrived.
 */
export const PHARMACY_PUSH_COPY = {
  newOrder: { title: 'طلب جديد وصل الصيدلية', body: 'افتح دوايا صيدليات عشان تراجع الطلب وترد عليه.' },
  newRx: { title: 'طلب روشتة جديد وصل الصيدلية', body: 'افتح دوايا صيدليات عشان تراجع الروشتة وتسعّرها.' },
  // Generic: no patient, amount or image ever rides this push.
  paymentProof: { title: 'وصل إثبات تحويل جديد', body: 'افتح الطلب عشان تراجع صورة إثبات التحويل وتأكد الاستلام.' },
};

/**
 * Patient-facing payment-proof copy. Generic by design: the rejection
 * reason itself never appears on a lock screen, only inside the order.
 */
export const PAYMENT_PROOF_PUSH_COPY = {
  rejected: { title: 'إثبات التحويل محتاج مراجعة', body: 'افتح طلبك عشان تشوف ملاحظة الصيدلية وترفع صورة جديدة.' },
  needs_clearer: { title: 'الصيدلية محتاجة صورة أوضح', body: 'افتح طلبك وارفع سكرين شوت أوضح لإثبات التحويل.' },
  confirmed: { title: 'الصيدلية أكدت استلام التحويل', body: 'تم تأكيد دفع طلبك، وهيخرج للتوصيل.' },
};
export const PHARMACY_PUSH_CHANNEL_ID = 'dawaya_pharmacy_orders';
export const PATIENT_PUSH_CHANNEL_ID = 'dawaya_orders';

export const CHAT_PUSH_COPY = {
  toPatient: { title: 'رسالة جديدة من الصيدلية', body: 'افتح المحادثة عشان تقرا الرسالة.' },
  toPharmacy: { title: 'رسالة جديدة من عميل', body: 'افتح محادثة الطلب عشان تقرا الرسالة.' },
  rxQuoted: { title: 'الصيدلية سعّرت الروشتة', body: 'افتح الروشتة عشان تشوف السعر وتوافق.' },
};

const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const cleanId = (v) => (typeof v === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(v.trim()) ? v.trim() : '');

export function validateRegisterBody(body) {
  if (!isMap(body)) return null;
  const keys = Object.keys(body);
  if (keys.some((k) => !['token', 'platform', 'app', 'pharmacyId'].includes(k))) return null;
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  // FCM registration tokens are long opaque strings; bound them hard.
  if (token.length < 20 || token.length > 4096 || /[\s"'<>]/.test(token)) return null;
  const platform = body.platform === 'web' ? 'web' : body.platform === 'android' ? 'android' : '';
  if (!platform) return null;
  // Which app this device token belongs to. Legacy clients omit `app`
  // and are patient devices. A pharmacy token MUST name its pharmacy;
  // the handler verifies membership server-side before storing, so a
  // client cannot bind a device to a pharmacy it does not belong to.
  const app = body.app === undefined ? 'patient'
    : body.app === 'patient' || body.app === 'pharmacy' ? body.app : '';
  if (!app) return null;
  const pharmacyId = cleanId(body.pharmacyId || '');
  if (app === 'pharmacy' && !pharmacyId) return null;
  if (app === 'patient' && body.pharmacyId !== undefined) return null;
  return { token, platform, app, pharmacyId: app === 'pharmacy' ? pharmacyId : '' };
}

/** Does a stored token entry belong to this app (+ pharmacy) audience? */
export function tokenMatchesAudience(entry, app = 'patient', pharmacyId = '') {
  if (!isMap(entry)) return false;
  // Legacy entries predate the app field and are patient devices.
  const entryApp = entry.app === 'pharmacy' ? 'pharmacy' : 'patient';
  if (entryApp !== app) return false;
  if (app === 'pharmacy' && pharmacyId)
    return String(entry.pharmacyId || '') === String(pharmacyId);
  return true;
}

export function validateNotifyBody(body) {
  if (!isMap(body)) return null;
  const keys = Object.keys(body);
  if (keys.some((k) => !['kind', 'orderId', 'threadId'].includes(k))) return null;
  const kind = body.kind;
  if (!['order-status', 'chat', 'rx-chat'].includes(kind)) return null;
  const orderId = cleanId(body.orderId || '');
  const threadId = cleanId(body.threadId || '');
  if (kind === 'rx-chat' ? !threadId : !orderId) return null;
  return { kind, orderId, threadId };
}

/** Stable dedupe keys — identical across immediate hooks and the sweep. */
export const statusDedupeKey = (orderId, status) => `status:${orderId}:${status}`;
export const chatDedupeKey = (orderId, msg) =>
  `chat:${orderId}:${msg?.id || `${msg?.sender || ''}:${msg?.sentAt || 0}`}`;
export const rxChatDedupeKey = (threadId, msg) =>
  `rxchat:${threadId}:${msg?.id || `${msg?.sender || ''}:${msg?.sentAt || 0}`}`;
export const rxQuotedDedupeKey = (threadId, updatedAt) => `rxquoted:${threadId}:${updatedAt || 0}`;
export const newOrderDedupeKey = (orderId) => `new-order:${orderId}`;
export const newRxDedupeKey = (threadId) => `new-rx:${threadId}`;
// Keyed by event time so a re-upload after rejection notifies again,
// while a duplicate hook for the same submission still dedupes.
export const paymentProofDedupeKey = (orderId, event, at) =>
  `payment-proof:${orderId}:${event}:${at || 0}`;

export function buildFcmMessage({ token, title, body, path = '/orders', tag = '', kind = '', orderId = '', app = 'patient' }) {
  const pharmacy = app === 'pharmacy';
  return {
    message: {
      token,
      notification: { title, body },
      data: { path, kind, orderId: String(orderId || ''), app: pharmacy ? 'pharmacy' : 'patient' },
      android: {
        priority: 'high',
        notification: {
          channel_id: pharmacy ? PHARMACY_PUSH_CHANNEL_ID : PATIENT_PUSH_CHANNEL_ID,
          tag: tag || undefined,
          // Pharmacy alerts stay private on the lock screen (generic
          // copy, redacted by Android until unlock); patient copy is
          // already generic status text.
          visibility: pharmacy ? 'PRIVATE' : 'PUBLIC',
          default_sound: true,
          default_vibrate_timings: true,
        },
      },
      webpush: {
        headers: { Urgency: 'high' },
        notification: { title, body, tag: tag || undefined, dir: 'rtl', lang: 'ar' },
        fcm_options: {
          link: pharmacy ? 'https://dawaya-pharmacy.pages.dev/' : `https://dawaya.online${path}`,
        },
      },
    },
  };
}

/** FCM says this token is gone for good — prune it, never retry it. */
export function isDeadTokenError(httpStatus, payload) {
  const status = payload?.error?.status || '';
  const message = String(payload?.error?.message || '');
  if (status === 'UNREGISTERED' || httpStatus === 404) return true;
  if (status === 'INVALID_ARGUMENT' && /registration token|not a valid FCM/i.test(message)) return true;
  if (status === 'SENDER_ID_MISMATCH') return true;
  return false;
}

/**
 * Pure sweep planner: given one order doc, which pushes are due?
 * Audience is resolved by the caller (patient uid / pharmacy members).
 */
/**
 * Chat push for one order, planned from the commerceOrderChats document
 * (messages never live on the courier-readable order document any more;
 * legacy order.chat is only a fallback for pre-migration orders).
 * Copy is generic — message content never rides the push.
 */
export function planOrderChatSweep(chatDoc, now = Date.now(), windowMs = SWEEP_WINDOW_MS) {
  const orderId = String(chatDoc?.orderId || chatDoc?.id || '');
  const messages = Array.isArray(chatDoc?.messages) ? chatDoc.messages
    : Array.isArray(chatDoc?.chat) ? chatDoc.chat : [];
  const last = messages[messages.length - 1];
  if (!orderId || !last || !Number(last.sentAt || 0)
      || now - Number(last.sentAt) > windowMs) return [];
  const toPatient = last.sender === 'pharmacist';
  const c = toPatient ? CHAT_PUSH_COPY.toPatient : CHAT_PUSH_COPY.toPharmacy;
  return [{
    audience: toPatient ? 'patient' : 'pharmacy', kind: 'chat', orderId,
    dedupeKey: chatDedupeKey(orderId, last),
    title: c.title, body: c.body, path: '/orders',
    tag: `dawaya-chat-${orderId}`,
  }];
}

export function planOrderSweep(order, now = Date.now(), windowMs = SWEEP_WINDOW_MS, chatMessages = null) {
  const out = [];
  if (!isMap(order) || !order.id) return out;
  const updatedAt = Number(order.updatedAt || order.createdAt || 0);
  // Status/new-order pushes need a fresh order; a chat push needs only a
  // fresh message — sending chat no longer bumps the order document.
  const orderFresh = Boolean(updatedAt) && now - updatedAt <= windowMs;
  // New order: a fresh pending order alerts the pharmacy (locked phone
  // included). Keyed on createdAt + a create-only dedupe stamp, so the
  // immediate create hook and this sweep never double-push, and a later
  // status change never re-announces it as new.
  const createdAt = Number(order.createdAt || 0);
  if (orderFresh && order.status === 'pending' && createdAt && now - createdAt <= windowMs) {
    out.push({
      audience: 'pharmacy', kind: 'new-order', orderId: String(order.id),
      dedupeKey: newOrderDedupeKey(order.id),
      title: PHARMACY_PUSH_COPY.newOrder.title, body: PHARMACY_PUSH_COPY.newOrder.body,
      path: '/orders', tag: `dawaya-new-order-${order.id}`,
    });
  }
  const copy = ORDER_PUSH_COPY[order.status];
  if (orderFresh && copy) {
    out.push({
      audience: 'patient', kind: 'order-status', orderId: String(order.id),
      dedupeKey: statusDedupeKey(order.id, order.status),
      title: copy.title, body: copy.body, path: '/orders',
      tag: `dawaya-order-${order.id}`,
    });
  }
  out.push(...planOrderChatSweep(
    { orderId: String(order.id), messages: chatMessages ?? order.chat }, now, windowMs));
  return out;
}

export function planRxSweep(thread, now = Date.now(), windowMs = SWEEP_WINDOW_MS) {
  const out = [];
  if (!isMap(thread) || !thread.id) return out;
  const updatedAt = Number(thread.updatedAt || thread.createdAt || 0);
  if (!updatedAt || now - updatedAt > windowMs) return out;
  const createdAt = Number(thread.createdAt || 0);
  if (thread.status === 'waiting_pharmacist' && createdAt && now - createdAt <= windowMs) {
    out.push({
      audience: 'pharmacy', kind: 'new-rx', orderId: String(thread.id),
      dedupeKey: newRxDedupeKey(thread.id),
      title: PHARMACY_PUSH_COPY.newRx.title, body: PHARMACY_PUSH_COPY.newRx.body,
      path: '/orders', tag: `dawaya-new-rx-${thread.id}`,
    });
  }
  if (thread.status === 'quoted') {
    out.push({
      audience: 'patient', kind: 'rx-quoted', orderId: String(thread.id),
      dedupeKey: rxQuotedDedupeKey(thread.id, updatedAt),
      title: CHAT_PUSH_COPY.rxQuoted.title, body: CHAT_PUSH_COPY.rxQuoted.body,
      path: '/orders', tag: `dawaya-rx-${thread.id}`,
    });
  }
  const msgs = Array.isArray(thread.messages) ? thread.messages : [];
  const last = msgs[msgs.length - 1];
  if (last && Number(last.sentAt || 0) && now - Number(last.sentAt) <= windowMs) {
    const toPatient = last.sender === 'pharmacist';
    const c = toPatient ? CHAT_PUSH_COPY.toPatient : CHAT_PUSH_COPY.toPharmacy;
    out.push({
      audience: toPatient ? 'patient' : 'pharmacy', kind: 'rx-chat', orderId: String(thread.id),
      dedupeKey: rxChatDedupeKey(thread.id, last),
      title: c.title, body: c.body, path: '/orders',
      tag: `dawaya-rxchat-${thread.id}`,
    });
  }
  return out;
}

/* ---------------- service-account / Firestore / FCM plumbing ---------------- */

const b64u = (bytes) => {
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
function pemBytes(pem) {
  const bin = atob(String(pem || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

const fcmTokenCache = new Map();
async function fcmAccessToken(sa, fetchFn) {
  const cacheKey = `${sa.project_id}:${sa.client_email}`;
  const hit = fcmTokenCache.get(cacheKey);
  const nowSec = Math.floor(Date.now() / 1000);
  if (hit && hit.expiresAt - 60 > nowSec) return hit.token;
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64u(new TextEncoder().encode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: nowSec, exp: nowSec + 3600,
  })));
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key,
    new TextEncoder().encode(`${head}.${claim}`));
  const resp = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(`${head}.${claim}.${b64u(new Uint8Array(sig))}`)}`,
  });
  if (!resp.ok) throw new Error('fcm token mint failed');
  const data = await resp.json();
  if (!data?.access_token) throw new Error('fcm token mint failed');
  if (fcmTokenCache.size >= 4) fcmTokenCache.clear();
  fcmTokenCache.set(cacheKey, {
    token: data.access_token, expiresAt: nowSec + Number(data.expires_in || 3600),
  });
  return data.access_token;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseServiceAccount(env, projectId) {
  let sa;
  try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
  if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId) return null;
  return sa;
}

async function makeFs(env, projectId, sa, fetchFn) {
  const accessToken = await googleAccessToken(sa, fetchFn);
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  return {
    base, headers,
    async get(path) {
      const resp = await fetchFn(`${base}/${path}`, { headers });
      if (resp.status === 404) return null;
      if (!resp.ok) throw new Error(`firestore get ${resp.status}`);
      const doc = await resp.json();
      return { data: decodeFields(doc.fields || {}), updateTime: doc.updateTime, name: doc.name };
    },
    async patch(path, data, fieldPaths) {
      const mask = fieldPaths.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
      const resp = await fetchFn(`${base}/${path}?${mask}`, {
        method: 'PATCH', headers, body: JSON.stringify({ fields: encodeFields(data) }),
      });
      if (!resp.ok) throw new Error(`firestore patch ${resp.status}`);
      return resp.json();
    },
    async commit(writes) {
      const resp = await fetchFn(`${base}:commit`, {
        method: 'POST', headers, body: JSON.stringify({ writes }),
      });
      return resp;
    },
    async runQuery(structuredQuery) {
      const resp = await fetchFn(`${base}:runQuery`, {
        method: 'POST', headers, body: JSON.stringify({ structuredQuery }),
      });
      if (!resp.ok) throw new Error(`firestore query ${resp.status}`);
      const rows = await resp.json();
      return (Array.isArray(rows) ? rows : [])
        .map((r) => r.document).filter(Boolean)
        .map((d) => ({ id: d.name.split('/').pop(), data: decodeFields(d.fields || {}) }));
    },
  };
}

/** Create-only dedupe stamp. Returns false when this event already pushed. */
async function claimDedupe(fs, projectId, uid, dedupeKey, now) {
  const id = await sha256Hex(`${uid}|${dedupeKey}`);
  const name = `projects/${projectId}/databases/(default)/documents/pushSent/${id}`;
  const resp = await fs.commit([{
    update: { name, fields: encodeFields({ uid, key: dedupeKey, at: now }) },
    currentDocument: { exists: false },
  }]);
  return resp.ok;
}

/**
 * Send one notification to every live device of a user. Best-effort:
 * returns counts, never throws for per-token failures, prunes dead tokens.
 */
export async function sendPushToUser({ env, uid, notification, dedupeKey, fetchFn = fetch, now = Date.now() }) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId) || !uid) return { sent: 0, skipped: 'not-configured' };
  const sa = parseServiceAccount(env, projectId);
  if (!sa) return { sent: 0, skipped: 'not-configured' };
  const fs = await makeFs(env, projectId, sa, fetchFn);
  const devices = await fs.get(`pushDevices/${encodeURIComponent(uid)}`);
  const tokensMap = isMap(devices?.data?.tokens) ? devices.data.tokens : {};
  // Audience separation: patient alerts only reach patient-app devices,
  // pharmacy alerts only pharmacy-app devices bound to that pharmacy.
  // The same account may hold both apps on one phone; neither app ever
  // hears the other app's alerts.
  const audienceApp = notification?.app === 'pharmacy' ? 'pharmacy' : 'patient';
  const audiencePharmacyId = audienceApp === 'pharmacy'
    ? String(notification?.pharmacyId || '') : '';
  const entries = Object.entries(tokensMap)
    .filter(([, v]) => isMap(v) && typeof v.token === 'string'
      && now - Number(v.updatedAt || 0) <= PUSH_TOKEN_MAX_AGE_MS
      && tokenMatchesAudience(v, audienceApp, audiencePharmacyId));
  if (entries.length === 0) return { sent: 0, skipped: 'no-devices' };
  if (dedupeKey && !(await claimDedupe(fs, projectId, uid, dedupeKey, now)))
    return { sent: 0, skipped: 'duplicate' };

  const fcmToken = await fcmAccessToken(sa, fetchFn);
  let sent = 0;
  const deadHashes = [];
  for (const [hash, v] of entries) {
    try {
      const resp = await fetchFn(
        `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${fcmToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(buildFcmMessage({ token: v.token, ...notification })),
        },
      );
      if (resp.ok) { sent += 1; continue; }
      const payload = await resp.json().catch(() => null);
      if (isDeadTokenError(resp.status, payload)) deadHashes.push(hash);
    } catch { /* one device failing never blocks the rest */ }
  }
  if (deadHashes.length > 0) {
    try {
      const remaining = { ...tokensMap };
      deadHashes.forEach((h) => delete remaining[h]);
      await fs.patch(`pushDevices/${encodeURIComponent(uid)}`,
        { tokens: remaining, updatedAt: now }, ['tokens', 'updatedAt']);
    } catch { /* pruning is housekeeping */ }
  }
  return { sent, devices: entries.length, pruned: deadHashes.length };
}

/** Fire-and-forget wrapper for order-action hooks: never delays/fails them. */
export function pushInBackground(context, env, uid, notification, dedupeKey, fetchFn = fetch) {
  const job = sendPushToUser({ env, uid, notification, dedupeKey, fetchFn }).catch(() => null);
  try {
    if (context && typeof context.waitUntil === 'function') { context.waitUntil(job); return; }
  } catch { /* fall through */ }
  // No waitUntil (tests/local): still do not block the order response.
  void job;
}

export function orderStatusNotification(orderId, status) {
  const copy = ORDER_PUSH_COPY[status];
  if (!copy) return null;
  return {
    title: copy.title, body: copy.body, path: '/orders',
    tag: `dawaya-order-${orderId}`, kind: 'order-status', orderId: String(orderId),
  };
}

export function pharmacyNewOrderNotification(order) {
  if (!order?.id) return null;
  return {
    title: PHARMACY_PUSH_COPY.newOrder.title, body: PHARMACY_PUSH_COPY.newOrder.body,
    path: '/orders', tag: `dawaya-new-order-${order.id}`,
    kind: 'new-order', orderId: String(order.id),
    app: 'pharmacy', pharmacyId: String(order.pharmacyId || ''),
  };
}

export function pharmacyNewRxNotification(thread) {
  if (!thread?.id) return null;
  return {
    title: PHARMACY_PUSH_COPY.newRx.title, body: PHARMACY_PUSH_COPY.newRx.body,
    path: '/orders', tag: `dawaya-new-rx-${thread.id}`,
    kind: 'new-rx', orderId: String(thread.id),
    app: 'pharmacy', pharmacyId: String(thread.pharmacyId || ''),
  };
}

/**
 * Immediate new-order/new-Rx alert to every pharmacy member device.
 * Called by the trusted create endpoint right after the atomic commit;
 * the 5-minute sweep plans the identical dedupe key as a backstop, so
 * the phone still gets exactly one push. Best-effort, generic copy.
 */
export async function notifyPharmacyNewArrival({ env, kind, doc, fetchFn = fetch, now = Date.now() }) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId) || !doc?.id || !doc?.pharmacyId)
    return { sent: 0, skipped: 'not-configured' };
  const sa = parseServiceAccount(env, projectId);
  if (!sa) return { sent: 0, skipped: 'not-configured' };
  const notification = kind === 'new-rx'
    ? pharmacyNewRxNotification(doc) : pharmacyNewOrderNotification(doc);
  const dedupeKey = kind === 'new-rx' ? newRxDedupeKey(doc.id) : newOrderDedupeKey(doc.id);
  const fs = await makeFs(env, projectId, sa, fetchFn);
  const members = await pharmacyMemberUids(fs, String(doc.pharmacyId));
  let sent = 0;
  for (const uid of members) {
    const r = await sendPushToUser({ env, uid, notification, dedupeKey, fetchFn, now })
      .catch(() => ({ sent: 0 }));
    sent += r.sent || 0;
  }
  return { sent, members: members.length };
}

export function pharmacyPaymentProofNotification(order) {
  if (!order?.id) return null;
  return {
    title: PHARMACY_PUSH_COPY.paymentProof.title, body: PHARMACY_PUSH_COPY.paymentProof.body,
    path: '/orders', tag: `dawaya-payment-proof-${order.id}`,
    kind: 'payment-proof', orderId: String(order.id),
    app: 'pharmacy', pharmacyId: String(order.pharmacyId || ''),
  };
}

export function patientPaymentProofNotification(orderId, event) {
  const copy = PAYMENT_PROOF_PUSH_COPY[event];
  if (!copy || !orderId) return null;
  return {
    title: copy.title, body: copy.body, path: '/orders',
    tag: `dawaya-payment-proof-${orderId}`, kind: 'payment-proof',
    orderId: String(orderId),
  };
}

/**
 * Proof-submitted alert to the assigned pharmacy's owner/manager
 * devices only — the same people allowed to see the screenshot. A
 * pharmacist/employee/courier/admin device never gets it.
 */
export async function notifyPharmacyPaymentProof({ env, doc, eventAt, fetchFn = fetch, now = Date.now() }) {
  const projectId = String(env?.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId) || !doc?.id || !doc?.pharmacyId)
    return { sent: 0, skipped: 'not-configured' };
  const sa = parseServiceAccount(env, projectId);
  if (!sa) return { sent: 0, skipped: 'not-configured' };
  const notification = pharmacyPaymentProofNotification(doc);
  const dedupeKey = paymentProofDedupeKey(doc.id, 'submitted', eventAt);
  const fs = await makeFs(env, projectId, sa, fetchFn);
  const members = await pharmacyMemberUids(
    fs, String(doc.pharmacyId), new Set(['pharmacy_owner', 'pharmacy_manager']));
  let sent = 0;
  for (const uid of members) {
    const r = await sendPushToUser({ env, uid, notification, dedupeKey, fetchFn, now })
      .catch(() => ({ sent: 0 }));
    sent += r.sent || 0;
  }
  return { sent, members: members.length };
}

/** Fire-and-forget wrapper: never delays or fails the payment action. */
export function notifyPharmacyPaymentProofInBackground(context, env, doc, eventAt, fetchFn = fetch) {
  const job = notifyPharmacyPaymentProof({ env, doc, eventAt, fetchFn }).catch(() => null);
  try {
    if (context && typeof context.waitUntil === 'function') { context.waitUntil(job); return; }
  } catch { /* fall through */ }
  void job;
}

/** Fire-and-forget wrapper: never delays or fails order creation. */
export function notifyPharmacyInBackground(context, env, kind, doc, fetchFn = fetch) {
  const job = notifyPharmacyNewArrival({ env, kind, doc, fetchFn }).catch(() => null);
  try {
    if (context && typeof context.waitUntil === 'function') { context.waitUntil(job); return; }
  } catch { /* fall through */ }
  void job;
}

/* ---------------- HTTP handlers ---------------- */

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store', Vary: 'Origin',
  };
  if (isAllowedOrigin(origin, env)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
const reply = (body, status, headers) => new Response(JSON.stringify(body), { status, headers });
export const pushOptions = ({ request, env }) =>
  new Response(null, { status: 204, headers: corsHeaders(request, env) });

async function authedContext(context, fetchFn) {
  const { request, env = {} } = context;
  const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
  if (!ALLOWED_PROJECTS.has(projectId)) return { error: [503, 'NOT_CONFIGURED'] };
  const sa = parseServiceAccount(env, projectId);
  if (!sa) return { error: [503, 'NOT_CONFIGURED'] };
  const auth = request.headers.get('Authorization') || '';
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const claims = idToken ? await verifyIdToken(idToken, projectId, fetchFn) : null;
  if (!claims?.uid) return { error: [401, 'UNAUTHORIZED'] };
  await checkNotRevoked(idToken, claims, env, fetchFn);
  const text = await request.text();
  if (text.length > MAX_BODY) return { error: [400, 'INVALID_INPUT'] };
  let body = null;
  try { body = text ? JSON.parse(text) : {}; } catch { return { error: [400, 'INVALID_INPUT'] }; }
  return { projectId, sa, uid: claims.uid, body };
}

export async function handlePushRegister(context, fetchFn = fetch) {
  const headers = corsHeaders(context.request, context.env || {});
  try {
    const ctx = await authedContext(context, fetchFn);
    if (ctx.error) return reply({ ok: false, error: ctx.error[1] }, ctx.error[0], headers);
    enforceRateLimit(`push-register:${ctx.uid}`, 30);
    const input = validateRegisterBody(ctx.body);
    if (!input) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    const now = Date.now();
    const fs = await makeFs(context.env, ctx.projectId, ctx.sa, fetchFn);
    // Pharmacy binding is verified, never trusted from the client: only
    // a real member (owner/manager/pharmacist/employee) of that pharmacy
    // may bind a device to it. Owner/admin alone is not a member and
    // gets no pharmacy alerts (and no chat/Rx access through push).
    if (input.app === 'pharmacy') {
      const members = await pharmacyMemberUids(fs, input.pharmacyId);
      if (!members.includes(ctx.uid))
        return reply({ ok: false, error: 'FORBIDDEN' }, 403, headers);
    }
    const existing = await fs.get(`pushDevices/${encodeURIComponent(ctx.uid)}`);
    const tokens = isMap(existing?.data?.tokens) ? { ...existing.data.tokens } : {};
    const hash = (await sha256Hex(input.token)).slice(0, 32);
    tokens[hash] = {
      token: input.token, platform: input.platform, updatedAt: now,
      app: input.app,
      ...(input.app === 'pharmacy' ? { pharmacyId: input.pharmacyId } : {}),
    };
    // Cap per app + age-prune so a shared/reinstalled device cannot grow
    // forever, and registering the pharmacy app never evicts the same
    // account's patient devices (or vice versa).
    const perApp = { patient: 0, pharmacy: 0 };
    const kept = Object.entries(tokens)
      .filter(([, v]) => isMap(v) && now - Number(v.updatedAt || 0) <= PUSH_TOKEN_MAX_AGE_MS)
      .sort((a, b) => Number(b[1].updatedAt || 0) - Number(a[1].updatedAt || 0))
      .filter(([, v]) => {
        const app = v.app === 'pharmacy' ? 'pharmacy' : 'patient';
        perApp[app] += 1;
        return perApp[app] <= PUSH_TOKEN_CAP;
      });
    await fs.patch(`pushDevices/${encodeURIComponent(ctx.uid)}`,
      { tokens: Object.fromEntries(kept), updatedAt: now }, ['tokens', 'updatedAt']);
    return reply({ ok: true, devices: kept.length }, 200, headers);
  } catch (e) {
    const status = e?.status === 429 ? 429 : e?.status === 401 ? 401 : 503;
    return reply({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status, headers);
  }
}

export async function handlePushUnregister(context, fetchFn = fetch) {
  const headers = corsHeaders(context.request, context.env || {});
  try {
    const ctx = await authedContext(context, fetchFn);
    if (ctx.error) return reply({ ok: false, error: ctx.error[1] }, ctx.error[0], headers);
    enforceRateLimit(`push-register:${ctx.uid}`, 30);
    const input = validateRegisterBody(ctx.body);
    if (!input) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    const fs = await makeFs(context.env, ctx.projectId, ctx.sa, fetchFn);
    const existing = await fs.get(`pushDevices/${encodeURIComponent(ctx.uid)}`);
    const tokens = isMap(existing?.data?.tokens) ? { ...existing.data.tokens } : {};
    delete tokens[(await sha256Hex(input.token)).slice(0, 32)];
    await fs.patch(`pushDevices/${encodeURIComponent(ctx.uid)}`,
      { tokens, updatedAt: Date.now() }, ['tokens', 'updatedAt']);
    return reply({ ok: true }, 200, headers);
  } catch {
    return reply({ ok: false, error: 'PUSH_UNAVAILABLE' }, 503, headers);
  }
}

async function pharmacyMemberUids(fs, pharmacyId, roles = PHARMACY_MEMBER_ROLES) {
  const uids = new Set();
  if (!pharmacyId) return [];
  try {
    const pharmacy = await fs.get(`commercePharmacies/${encodeURIComponent(pharmacyId)}`);
    // ownerUid counts as pharmacy_owner only.
    if (pharmacy?.data?.ownerUid && roles.has('pharmacy_owner'))
      uids.add(String(pharmacy.data.ownerUid));
  } catch { /* members query below may still find people */ }
  try {
    const rows = await fs.runQuery({
      from: [{ collectionId: 'roles' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'pharmacyId' }, op: 'EQUAL',
          value: { stringValue: String(pharmacyId) },
        },
      },
      limit: 50,
    });
    for (const row of rows) {
      if (roles.has(String(row.data?.role || '')) && row.data?.active !== false)
        uids.add(row.id);
    }
  } catch { /* owner-only fallback */ }
  return [...uids].slice(0, 20);
}

async function callerSide(fs, uid, doc) {
  if (String(doc?.patientUid || doc?.uid || '') === uid) return 'patient';
  const pharmacyId = String(doc?.pharmacyId || '');
  if (!pharmacyId) return '';
  const members = await pharmacyMemberUids(fs, pharmacyId);
  return members.includes(uid) ? 'pharmacy' : '';
}

async function sendPlanned(env, fs, doc, planned, fetchFn, now) {
  let sent = 0;
  for (const item of planned) {
    const recipients = item.audience === 'patient'
      ? [String(doc.patientUid || doc.uid || '')].filter(Boolean)
      : await pharmacyMemberUids(fs, String(doc.pharmacyId || ''));
    for (const uid of recipients) {
      const r = await sendPushToUser({
        env, uid, dedupeKey: item.dedupeKey, fetchFn, now,
        notification: {
          title: item.title, body: item.body, path: item.path,
          tag: item.tag, kind: item.kind, orderId: item.orderId,
          app: item.audience === 'pharmacy' ? 'pharmacy' : 'patient',
          pharmacyId: item.audience === 'pharmacy' ? String(doc.pharmacyId || '') : '',
        },
      }).catch(() => ({ sent: 0 }));
      sent += r.sent || 0;
    }
  }
  return sent;
}

export async function handlePushNotify(context, fetchFn = fetch) {
  const headers = corsHeaders(context.request, context.env || {});
  try {
    const ctx = await authedContext(context, fetchFn);
    if (ctx.error) return reply({ ok: false, error: ctx.error[1] }, ctx.error[0], headers);
    enforceRateLimit(`push-notify:${ctx.uid}`, 60);
    const input = validateNotifyBody(ctx.body);
    if (!input) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    const now = Date.now();
    const fs = await makeFs(context.env, ctx.projectId, ctx.sa, fetchFn);

    if (input.kind === 'rx-chat') {
      const threadDoc = await fs.get(`commerceRxThreads/${encodeURIComponent(input.threadId)}`);
      if (!threadDoc) return reply({ ok: false, error: 'NOT_FOUND' }, 404, headers);
      const thread = { ...threadDoc.data, id: input.threadId };
      const side = await callerSide(fs, ctx.uid, thread);
      if (!side) return reply({ ok: false, error: 'FORBIDDEN' }, 403, headers);
      const planned = planRxSweep(thread, now, CHAT_NOTIFY_WINDOW_MS)
        .filter((p) => p.kind === 'rx-chat'
          && ((side === 'patient' && p.audience === 'pharmacy')
            || (side === 'pharmacy' && p.audience === 'patient')));
      const sent = await sendPlanned(context.env, fs, thread, planned, fetchFn, now);
      return reply({ ok: true, sent }, 200, headers);
    }

    const orderDoc = await fs.get(`commerceOrders/${encodeURIComponent(input.orderId)}`);
    if (!orderDoc) return reply({ ok: false, error: 'NOT_FOUND' }, 404, headers);
    const order = { ...orderDoc.data, id: input.orderId };
    const side = await callerSide(fs, ctx.uid, order);
    if (!side) return reply({ ok: false, error: 'FORBIDDEN' }, 403, headers);
    // Chat lives in commerceOrderChats; legacy order.chat is fallback only.
    const chatDoc = input.kind === 'chat'
      ? await fs.get(`commerceOrderChats/${encodeURIComponent(input.orderId)}`).catch(() => null)
      : null;
    const plannedAll = planOrderSweep(order, now, CHAT_NOTIFY_WINDOW_MS,
      chatDoc ? (Array.isArray(chatDoc.data?.messages) ? chatDoc.data.messages : []) : null);
    const planned = input.kind === 'order-status'
      // Only the pharmacy side can announce a status; copy comes from the
      // stored status, so a client cannot invent an "accepted" push.
      ? (side === 'pharmacy' ? plannedAll.filter((p) => p.kind === 'order-status') : [])
      : plannedAll.filter((p) => p.kind === 'chat'
        && ((side === 'patient' && p.audience === 'pharmacy')
          || (side === 'pharmacy' && p.audience === 'patient')));
    const sent = await sendPlanned(context.env, fs, order, planned, fetchFn, now);
    return reply({ ok: true, sent }, 200, headers);
  } catch (e) {
    const status = e?.status === 429 ? 429 : e?.status === 401 ? 401 : 503;
    return reply({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status, headers);
  }
}

/**
 * 5-minute backstop sweep (GitHub Actions cron, maintenance secret).
 * Catches events whose immediate hook lives in the other app (pharmacy
 * chat) or was missed. Dedupe makes overlap with immediate hooks safe.
 * Counts only in the response — never message content or tokens.
 */
export async function handlePushSweep(context, fetchFn = fetch) {
  const { request, env = {} } = context;
  const json = (body, status) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  try {
    const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
    if (!ALLOWED_PROJECTS.has(projectId)) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
    // Same maintenance secret as retention cleanup (already configured in
    // Pages env + GitHub secrets); fail-closed when absent/short.
    if (!(await retentionSecretOk(request.headers.get('x-maintenance-secret'), env.RETENTION_CLEANUP_SECRET)))
      return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    enforceRateLimit('push-sweep', 30);
    const sa = parseServiceAccount(env, projectId);
    if (!sa) return json({ ok: false, error: 'NOT_CONFIGURED' }, 503);
    const now = Date.now();
    const fs = await makeFs(env, projectId, sa, fetchFn);
    const since = now - SWEEP_WINDOW_MS;
    const recentQuery = (collectionId) => ({
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'updatedAt' }, op: 'GREATER_THAN_OR_EQUAL',
          value: { integerValue: String(since) },
        },
      },
      orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' }],
      limit: 100,
    });
    const [orders, threads, chats] = await Promise.all([
      fs.runQuery(recentQuery('commerceOrders')),
      fs.runQuery(recentQuery('commerceRxThreads')),
      fs.runQuery(recentQuery('commerceOrderChats')),
    ]);
    let sent = 0; let plannedCount = 0;
    for (const row of orders) {
      const order = { ...row.data, id: row.id };
      const planned = planOrderSweep(order, now);
      plannedCount += planned.length;
      sent += await sendPlanned(env, fs, order, planned, fetchFn, now);
    }
    for (const row of chats) {
      const chatDoc = { ...row.data, orderId: String(row.data?.orderId || row.id) };
      const planned = planOrderChatSweep(chatDoc, now);
      plannedCount += planned.length;
      sent += await sendPlanned(env, fs, chatDoc, planned, fetchFn, now);
    }
    for (const row of threads) {
      const thread = { ...row.data, id: row.id };
      const planned = planRxSweep(thread, now);
      plannedCount += planned.length;
      sent += await sendPlanned(env, fs, thread, planned, fetchFn, now);
    }
    return json({ ok: true, orders: orders.length, threads: threads.length, chats: chats.length, planned: plannedCount, sent }, 200);
  } catch (e) {
    const status = e?.status === 429 ? 429 : 503;
    return json({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status);
  }
}
