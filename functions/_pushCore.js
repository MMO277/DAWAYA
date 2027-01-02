/**
 * Push notifications (FCM HTTP v1 + standard Web Push) — server core,
 * Cloudflare Pages Functions.
 *
 * Why this exists: order/chat alerts used to be raised only by an open
 * screen (dawayaNotifications.ts), so a locked phone heard nothing. This
 * core sends real push through Firebase Cloud Messaging, which is free on
 * the Spark plan (no billing, no Cloud Functions): the same service
 * account the order endpoints already use mints an OAuth token with the
 * firebase.messaging scope and posts to fcm.googleapis.com. iPhone/iPad
 * home-screen web apps cannot use FCM, so they register a standard Web
 * Push subscription instead (see _webPushCore.js: RFC 8291 encryption +
 * RFC 8292 VAPID, endpoint allowlist) and receive the same events.
 *
 * Privacy/security invariants:
 * - Device tokens/subscriptions live in `pushDevices/{uid}`, dedupe stamps
 *   in `pushSent/{hash}`, and medicine-time index entries (due epoch only,
 *   never a medicine name) in `pushReminderIndex/{hash}`. None of these
 *   collections has a Firestore-rules match, so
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
import { resilientFetch } from './_resilienceCore.js';
const resilientDefaultFetch = (url, init) => resilientFetch(url, init, { timeoutMs: 8000 });

import {
  ALLOWED_PROJECTS, googleAccessToken, decodeFields, encodeFields,
  verifyIdToken, checkNotRevoked, enforceRateLimit, isAllowedOrigin,
} from './_orderFlowCore.js';
import { retentionSecretOk } from './_retentionCore.js';
import {
  validateWebPushSubscription, isValidP256PublicKey, sendWebPush,
  webPushConfigured,
} from './_webPushCore.js';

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

/** Medicine-time copy: generic — no medicine name/dose on the lock screen. */
export const MEDICINE_PUSH_COPY = {
  title: 'ميعاد جرعة الدواء',
  body: 'افتح دوايا عشان تشوف جرعتك وتأكدها.',
};

const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const cleanId = (v) => (typeof v === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(v.trim()) ? v.trim() : '');

export function validateRegisterBody(body) {
  if (!isMap(body)) return null;
  const keys = Object.keys(body);
  const deviceId = body.deviceId === undefined ? '' : cleanId(body.deviceId || '');
  if (body.deviceId !== undefined && !deviceId) return null;

  // Standard Web Push subscription (iPhone/iPad home-screen app, and any
  // browser PushManager), for either app: this server is the sender for
  // both, and a pharmacy subscription is membership-verified in the
  // handler exactly like a pharmacy FCM token. The subscription itself
  // is validated against the push-host allowlist + key shapes in
  // _webPushCore.js; the handler also checks the point is on-curve.
  if (body.subscription !== undefined) {
    if (keys.some((k) => !['subscription', 'platform', 'app', 'pharmacyId', 'deviceId'].includes(k)))
      return null;
    const app = body.app === undefined ? 'patient'
      : body.app === 'patient' || body.app === 'pharmacy' ? body.app : '';
    if (!app) return null;
    const pharmacyId = cleanId(body.pharmacyId || '');
    if (app === 'pharmacy' && !pharmacyId) return null;
    if (app === 'patient' && body.pharmacyId !== undefined) return null;
    const platform = body.platform === 'ios' ? 'ios'
      : body.platform === 'web' ? 'web' : '';
    if (!platform) return null;
    if (!isMap(body.subscription)
        || Object.keys(body.subscription).some((k) => !['endpoint', 'keys', 'expirationTime'].includes(k))
        || !isMap(body.subscription.keys)
        || Object.keys(body.subscription.keys).some((k) => !['p256dh', 'auth'].includes(k)))
      return null;
    const subscription = validateWebPushSubscription(body.subscription);
    if (!subscription) return null;
    return {
      kind: 'webpush', subscription, platform, app,
      pharmacyId: app === 'pharmacy' ? pharmacyId : '', deviceId,
    };
  }

  if (keys.some((k) => !['token', 'platform', 'app', 'pharmacyId', 'deviceId'].includes(k)))
    return null;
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
  return { kind: 'fcm', token, platform, app, pharmacyId: app === 'pharmacy' ? pharmacyId : '', deviceId };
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

// One generic medicine-time push per due minute, however many doses share
// it. The key carries no medicine name or schedule id.
export const medicineReminderDedupeKey = (dueAt) => `dose:${Number(dueAt) || 0}`;

export const REMINDER_HORIZON_MS = 14 * 24 * 60 * 60 * 1000;
export const REMINDER_CAP = 100;

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function validateReminderSyncBody(body) {
  if (!isMap(body)) return null;
  if (Object.keys(body).some((k) => k !== 'timeZone')) return null;
  return isValidTimeZone(body.timeZone) ? { timeZone: body.timeZone } : null;
}

/**
 * Dose scheduledTime values are local wall-clock strings
 * ("YYYY-MM-DDTHH:mm:ss", no offset — see trackerData.ts). Convert one to
 * an epoch in the device's IANA timezone. Two refinement passes settle
 * DST transitions; a nonexistent wall time lands on the nearest real one.
 */
export function zonedLocalTimeToEpoch(localIso, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
    .exec(String(localIso || ''));
  if (!m || !isValidTimeZone(timeZone)) return null;
  const [, y, mo, d, h, mi, sec] = m;
  const desiredUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(sec || 0));
  // Reject overflow dates (e.g. Feb 31) that Date.UTC would roll over.
  const check = new Date(desiredUtc);
  if (check.getUTCFullYear() !== +y || check.getUTCMonth() !== +mo - 1
      || check.getUTCDate() !== +d || +h > 23 || +mi > 59 || +(sec || 0) > 59)
    return null;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  let epoch = desiredUtc;
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(epoch)).map((part) => [part.type, part.value]),
    );
    const zonedUtc = Date.UTC(
      +parts.year, +parts.month - 1, +parts.day,
      +parts.hour % 24, +parts.minute, +parts.second,
    );
    const next = epoch + (desiredUtc - zonedUtc);
    if (next === epoch) break;
    epoch = next;
  }
  return epoch;
}

/**
 * Pure planner: upcoming dose epochs from users/{uid}.schedules.
 * Only active schedules and upcoming doses; medicine names, dose text and
 * schedule ids are dropped here and never reach the index or the push.
 * Several medicines at the same minute collapse to one generic reminder.
 */
export function planMedicineReminderTimes(schedules, timeZone, now = Date.now()) {
  if (!Array.isArray(schedules) || !isValidTimeZone(timeZone)) return [];
  const earliest = now - SWEEP_WINDOW_MS;
  const latest = now + REMINDER_HORIZON_MS;
  const times = new Set();
  for (const schedule of schedules.slice(0, 100)) {
    if (!isMap(schedule)) continue;
    const status = String(schedule.trackingStatus || 'active');
    if (status !== 'active') continue;
    const doses = Array.isArray(schedule.doses) ? schedule.doses : [];
    for (const dose of doses.slice(0, 500)) {
      if (!isMap(dose)) continue;
      const doseStatus = String(dose.status || 'upcoming');
      if (doseStatus !== 'upcoming') continue;
      const epoch = zonedLocalTimeToEpoch(dose.scheduledTime, timeZone);
      if (epoch === null || epoch < earliest || epoch > latest) continue;
      times.add(epoch);
    }
  }
  return [...times].sort((a, b) => a - b).slice(0, REMINDER_CAP);
}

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

/** Stored entry kind: legacy entries are FCM tokens. */
export const entryKind = (entry) => (entry?.kind === 'webpush' ? 'webpush' : 'fcm');

/**
 * Pick the entries one notification actually goes to. A browser that has
 * both an FCM-web token and a standard subscription (same deviceId) hears
 * it once, through standard Web Push; Android FCM devices always hear it.
 * `notification.channels` can restrict delivery (medicine-time reminders
 * are web-push-only so the Android native alarm is never doubled).
 */
export function selectEntriesForSend(entries, notification = {}) {
  const channels = Array.isArray(notification.channels) && notification.channels.length
    ? new Set(notification.channels) : null;
  const webPushDeviceIds = new Set(entries
    .filter(([, v]) => entryKind(v) === 'webpush' && v.deviceId)
    .map(([, v]) => String(v.deviceId)));
  return entries.filter(([, v]) => {
    const kind = entryKind(v);
    if (channels && !channels.has(kind)) return false;
    if (kind === 'fcm' && v.platform === 'web' && v.deviceId
        && webPushDeviceIds.has(String(v.deviceId))) return false;
    return true;
  });
}

const safePushPath = (path) => (
  typeof path === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(path) ? path : '/orders'
);

/** Standard Web Push payload: server-derived copy only, safe path only. */
export function buildWebPushPayload(notification = {}) {
  return JSON.stringify({
    title: String(notification.title || 'دوايا').slice(0, 120),
    body: String(notification.body || '').slice(0, 300),
    path: safePushPath(notification.path),
    tag: String(notification.tag || 'dawaya-push').slice(0, 64),
    kind: String(notification.kind || '').slice(0, 32),
    orderId: String(notification.orderId || '').slice(0, 128),
    app: notification.app === 'pharmacy' ? 'pharmacy' : 'patient',
  });
}

/**
 * Send one notification to every live device of a user (FCM Android/web
 * and standard Web Push subscriptions side by side). Best-effort: returns
 * counts, never throws for per-device failures, prunes dead devices
 * (FCM UNREGISTERED / Web Push 404-410).
 */
export async function sendPushToUser({ env, uid, notification, dedupeKey, fetchFn = resilientDefaultFetch, now = Date.now() }) {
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
  const live = Object.entries(tokensMap)
    .filter(([, v]) => isMap(v)
      && now - Number(v.updatedAt || 0) <= PUSH_TOKEN_MAX_AGE_MS
      && tokenMatchesAudience(v, audienceApp, audiencePharmacyId)
      && (entryKind(v) === 'webpush'
        ? Boolean(validateWebPushSubscription(v.subscription))
        : typeof v.token === 'string' && v.token.length >= 20));
  let entries = selectEntriesForSend(live, notification);
  // Never burn the dedupe stamp on a channel that cannot send at all
  // (e.g. VAPID not configured yet): a later configured sweep can retry.
  if (!webPushConfigured(env))
    entries = entries.filter(([, v]) => entryKind(v) !== 'webpush');
  if (entries.length === 0) return { sent: 0, skipped: 'no-devices' };
  if (dedupeKey && !(await claimDedupe(fs, projectId, uid, dedupeKey, now)))
    return { sent: 0, skipped: 'duplicate' };

  let sent = 0;
  const deadHashes = [];
  const fcmEntries = entries.filter(([, v]) => entryKind(v) === 'fcm');
  if (fcmEntries.length > 0) {
    const fcmToken = await fcmAccessToken(sa, fetchFn).catch(() => '');
    if (fcmToken) {
      for (const [hash, v] of fcmEntries) {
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
    }
  }
  const webPushEntries = entries.filter(([, v]) => entryKind(v) === 'webpush');
  if (webPushEntries.length > 0) {
    const payload = buildWebPushPayload(notification);
    for (const [hash, v] of webPushEntries) {
      try {
        const result = await sendWebPush({
          env,
          subscription: v.subscription,
          payload,
          ttl: Number(notification?.ttlSeconds) > 0
            ? Number(notification.ttlSeconds) : 24 * 60 * 60,
          urgency: 'high',
          topic: notification?.tag || '',
          fetchFn,
          now,
        });
        if (result.ok) sent += 1;
        else if (result.dead) deadHashes.push(hash);
      } catch { /* one device failing never blocks the rest */ }
    }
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
export function pushInBackground(context, env, uid, notification, dedupeKey, fetchFn = resilientDefaultFetch) {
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
export async function notifyPharmacyNewArrival({ env, kind, doc, fetchFn = resilientDefaultFetch, now = Date.now() }) {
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
export async function notifyPharmacyPaymentProof({ env, doc, eventAt, fetchFn = resilientDefaultFetch, now = Date.now() }) {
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
export function notifyPharmacyPaymentProofInBackground(context, env, doc, eventAt, fetchFn = resilientDefaultFetch) {
  const job = notifyPharmacyPaymentProof({ env, doc, eventAt, fetchFn }).catch(() => null);
  try {
    if (context && typeof context.waitUntil === 'function') { context.waitUntil(job); return; }
  } catch { /* fall through */ }
  void job;
}

/** Fire-and-forget wrapper: never delays or fails order creation. */
export function notifyPharmacyInBackground(context, env, kind, doc, fetchFn = resilientDefaultFetch) {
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

const deviceEntryHash = async (input) => (await sha256Hex(
  input.kind === 'webpush' ? input.subscription.endpoint : input.token,
)).slice(0, 32);

/** Cap per app + age-prune; registering one app never evicts the other. */
function pruneDeviceEntries(tokens, now) {
  const perApp = { patient: 0, pharmacy: 0 };
  const kept = Object.entries(tokens)
    .filter(([, v]) => isMap(v) && now - Number(v.updatedAt || 0) <= PUSH_TOKEN_MAX_AGE_MS)
    .sort((a, b) => Number(b[1].updatedAt || 0) - Number(a[1].updatedAt || 0))
    .filter(([, v]) => {
      const app = v.app === 'pharmacy' ? 'pharmacy' : 'patient';
      perApp[app] += 1;
      return perApp[app] <= PUSH_TOKEN_CAP;
    });
  return Object.fromEntries(kept);
}

export async function handlePushRegister(context, fetchFn = resilientDefaultFetch) {
  const headers = corsHeaders(context.request, context.env || {});
  try {
    const ctx = await authedContext(context, fetchFn);
    if (ctx.error) return reply({ ok: false, error: ctx.error[1] }, ctx.error[0], headers);
    enforceRateLimit(`push-register:${ctx.uid}`, 30);
    const input = validateRegisterBody(ctx.body);
    if (!input) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    // The p256dh point must really be on P-256, not just 65 shaped bytes.
    if (input.kind === 'webpush'
        && !(await isValidP256PublicKey(input.subscription.keys.p256dh)))
      return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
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
    // One browser, one channel: a standard subscription supersedes the
    // same device's FCM-web token, and an FCM-web re-register never
    // downgrades a device that already has a standard subscription.
    if (input.deviceId) {
      for (const [hash, v] of Object.entries(tokens)) {
        if (!isMap(v) || String(v.deviceId || '') !== input.deviceId) continue;
        if ((v.app === 'pharmacy' ? 'pharmacy' : 'patient') !== input.app) continue;
        if (input.kind === 'webpush' && entryKind(v) === 'fcm' && v.platform === 'web')
          delete tokens[hash];
        if (input.kind === 'fcm' && input.platform === 'web' && entryKind(v) === 'webpush')
          return reply({ ok: true, devices: Object.keys(tokens).length, superseded: true }, 200, headers);
      }
    }
    const hash = await deviceEntryHash(input);
    tokens[hash] = input.kind === 'webpush'
      ? {
        kind: 'webpush',
        subscription: input.subscription,
        platform: input.platform,
        app: input.app,
        ...(input.app === 'pharmacy' ? { pharmacyId: input.pharmacyId } : {}),
        ...(input.deviceId ? { deviceId: input.deviceId } : {}),
        updatedAt: now,
      }
      : {
        token: input.token, platform: input.platform, updatedAt: now,
        app: input.app,
        ...(input.app === 'pharmacy' ? { pharmacyId: input.pharmacyId } : {}),
        ...(input.deviceId ? { deviceId: input.deviceId } : {}),
      };
    const kept = pruneDeviceEntries(tokens, now);
    await fs.patch(`pushDevices/${encodeURIComponent(ctx.uid)}`,
      { tokens: kept, updatedAt: now }, ['tokens', 'updatedAt']);
    return reply({ ok: true, devices: Object.keys(kept).length }, 200, headers);
  } catch (e) {
    const status = e?.status === 429 ? 429 : e?.status === 401 ? 401 : 503;
    return reply({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status, headers);
  }
}

export async function handlePushUnregister(context, fetchFn = resilientDefaultFetch) {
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
    delete tokens[await deviceEntryHash(input)];
    await fs.patch(`pushDevices/${encodeURIComponent(ctx.uid)}`,
      { tokens, updatedAt: Date.now() }, ['tokens', 'updatedAt']);
    // No patient web-push device left: its medicine-time index goes too.
    const hasWebPush = Object.values(tokens).some(
      (v) => isMap(v) && entryKind(v) === 'webpush' && v.app !== 'pharmacy',
    );
    if (!hasWebPush)
      await replaceReminderIndex(fs, ctx.projectId, ctx.uid, [], Date.now()).catch(() => null);
    return reply({ ok: true }, 200, headers);
  } catch {
    return reply({ ok: false, error: 'PUSH_UNAVAILABLE' }, 503, headers);
  }
}

/* ---------------- medicine-time reminder index ---------------- */

/**
 * Replace one user's server-only reminder index with `times` (due epochs
 * only — no medicine name, dose or schedule id is ever stored). Docs are
 * keyed by hash(uid|dueAt), so re-syncs are idempotent and stale entries
 * (dose taken early, schedule edited/paused/deleted) are removed.
 */
async function replaceReminderIndex(fs, projectId, uid, times, now) {
  const existing = await fs.runQuery({
    from: [{ collectionId: 'pushReminderIndex' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: String(uid) },
      },
    },
    limit: 200,
  }).catch(() => []);
  const wanted = new Map();
  for (const dueAt of times) {
    wanted.set(await sha256Hex(`${uid}|${dueAt}`), dueAt);
  }
  const base = `projects/${projectId}/databases/(default)/documents/pushReminderIndex`;
  const writes = [];
  for (const row of existing) {
    if (!wanted.has(row.id)) writes.push({ delete: `${base}/${row.id}` });
  }
  for (const [id, dueAt] of wanted) {
    writes.push({
      update: {
        name: `${base}/${id}`,
        fields: encodeFields({
          uid: String(uid), dueAt, updatedAt: now, expiresAt: dueAt + SWEEP_WINDOW_MS,
        }),
      },
    });
  }
  if (writes.length === 0) return 0;
  const resp = await fs.commit(writes.slice(0, 400));
  if (!resp.ok) throw new Error(`reminder index commit ${resp.status}`);
  return wanted.size;
}

/**
 * POST /api/push/reminders { timeZone } — rebuild the caller's medicine
 * reminder index from their own stored schedules. The client sends only
 * its timezone; times are derived server-side from users/{uid}.schedules,
 * and only while the user actually has a live web-push device (Android
 * keeps its native dose alarm, never doubled by a push).
 */
export async function handlePushReminderSync(context, fetchFn = resilientDefaultFetch) {
  const headers = corsHeaders(context.request, context.env || {});
  try {
    const ctx = await authedContext(context, fetchFn);
    if (ctx.error) return reply({ ok: false, error: ctx.error[1] }, ctx.error[0], headers);
    enforceRateLimit(`push-reminders:${ctx.uid}`, 30);
    const input = validateReminderSyncBody(ctx.body);
    if (!input) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    const now = Date.now();
    const fs = await makeFs(context.env, ctx.projectId, ctx.sa, fetchFn);
    const devices = await fs.get(`pushDevices/${encodeURIComponent(ctx.uid)}`);
    const tokensMap = isMap(devices?.data?.tokens) ? devices.data.tokens : {};
    const hasWebPush = Object.values(tokensMap).some((v) => isMap(v)
      && entryKind(v) === 'webpush'
      && now - Number(v.updatedAt || 0) <= PUSH_TOKEN_MAX_AGE_MS
      && validateWebPushSubscription(v.subscription));
    if (!hasWebPush) {
      await replaceReminderIndex(fs, ctx.projectId, ctx.uid, [], now);
      return reply({ ok: true, reminders: 0, skipped: 'no-web-push' }, 200, headers);
    }
    const userDoc = await fs.get(`users/${encodeURIComponent(ctx.uid)}`);
    const times = planMedicineReminderTimes(
      userDoc?.data?.schedules, input.timeZone, now,
    );
    const reminders = await replaceReminderIndex(fs, ctx.projectId, ctx.uid, times, now);
    return reply({ ok: true, reminders }, 200, headers);
  } catch (e) {
    const status = e?.status === 429 ? 429 : e?.status === 401 ? 401 : 503;
    return reply({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status, headers);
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

export async function handlePushNotify(context, fetchFn = resilientDefaultFetch) {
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
 * chat) or was missed, and fires due medicine-time reminders from the
 * server-only index. Dedupe makes overlap with immediate hooks safe.
 * Counts only in the response — never message content or tokens.
 */
export async function handlePushSweep(context, fetchFn = resilientDefaultFetch) {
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
    // Medicine-time reminders due in the sweep window. Web-push-only
    // (Android has its native dose alarm), generic copy, deduped per due
    // minute. A reminder failure never blocks order/chat pushes.
    let medicinePlanned = 0; let medicineSent = 0; let remindersCleaned = 0;
    try {
      const base = `projects/${projectId}/databases/(default)/documents/pushReminderIndex`;
      const dueRows = await fs.runQuery({
        from: [{ collectionId: 'pushReminderIndex' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'dueAt' }, op: 'GREATER_THAN_OR_EQUAL',
            value: { integerValue: String(since) },
          },
        },
        orderBy: [{ field: { fieldPath: 'dueAt' }, direction: 'ASCENDING' }],
        limit: 200,
      });
      const deleteWrites = [];
      for (const row of dueRows) {
        const dueAt = Number(row.data?.dueAt || 0);
        const uid = String(row.data?.uid || '');
        if (!uid || !dueAt || dueAt > now) continue;
        medicinePlanned += 1;
        const result = await sendPushToUser({
          env, uid, fetchFn, now,
          dedupeKey: medicineReminderDedupeKey(dueAt),
          notification: {
            title: MEDICINE_PUSH_COPY.title, body: MEDICINE_PUSH_COPY.body,
            path: '/tracker', tag: 'dawaya-dose', kind: 'medicine-time',
            channels: ['webpush'], ttlSeconds: 30 * 60,
          },
        }).catch(() => ({ sent: 0, skipped: 'error' }));
        medicineSent += result.sent || 0;
        // Keep the entry only when no device could hear it yet (the user
        // may enable notifications inside the window); expiry cleanup
        // below removes it once the window passes either way.
        if (result.skipped !== 'no-devices' && result.skipped !== 'not-configured')
          deleteWrites.push({ delete: `${base}/${row.id}` });
      }
      // Expired entries (sweep was down, device never enabled): prune.
      const expiredRows = await fs.runQuery({
        from: [{ collectionId: 'pushReminderIndex' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'dueAt' }, op: 'LESS_THAN',
            value: { integerValue: String(since) },
          },
        },
        orderBy: [{ field: { fieldPath: 'dueAt' }, direction: 'ASCENDING' }],
        limit: 100,
      }).catch(() => []);
      for (const row of expiredRows) deleteWrites.push({ delete: `${base}/${row.id}` });
      remindersCleaned = expiredRows.length;
      if (deleteWrites.length > 0)
        await fs.commit(deleteWrites.slice(0, 400)).catch(() => null);
    } catch { /* medicine reminders retry on the next sweep */ }
    return json({
      ok: true, orders: orders.length, threads: threads.length, chats: chats.length,
      planned: plannedCount, sent, medicinePlanned, medicineSent, remindersCleaned,
    }, 200);
  } catch (e) {
    const status = e?.status === 429 ? 429 : 503;
    return json({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status);
  }
}

/* ---------------- general broadcast notifications ----------------
 * Separate, explicit opt-in: enabling order/dose alerts is NOT consent
 * for general messages. Only users who turned on «إشعارات دوايا العامة»
 * (pushDevices/{uid}.generalBroadcastOptIn === true) ever receive one;
 * the older greeting-only consent is deliberately NOT widened,
 * on patient-app devices only. Owner/admin only, preview + test-to-self
 * first, one broadcast per message id (create-only claim + per-user
 * dedupe), at most one every 24 hours and three every 7 days, full audit
 * record in pushBroadcasts/{messageId}. No chat/Rx/order data is involved.
 */
export const BROADCAST_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const BROADCAST_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const BROADCAST_MAX_PER_WEEK = 3;
export const BROADCAST_RECIPIENT_CAP = 1000;
export const BROADCAST_TEMPLATES = {
  ramadan: {
    title: 'رمضان كريم من دوايا 🌙',
    body: 'كل سنة وانت طيب. دوايا تتمنى لك شهرًا مباركًا وصحة دايمة.',
    path: '/',
  },
  'eid-fitr': {
    title: 'عيد فطر مبارك من دوايا 🌙',
    body: 'كل سنة وانت طيب. دوايا تتمنى لك عيدًا سعيدًا وصحة دايمة.',
    path: '/',
  },
  'eid-adha': {
    title: 'عيد أضحى مبارك من دوايا 🌙',
    body: 'كل سنة وانت طيب. دوايا تتمنى لك عيدًا سعيدًا وصحة دايمة.',
    path: '/',
  },
  update: {
    title: 'جديد في دوايا',
    body: 'فيه تحديث جديد في دوايا، افتح التطبيق وشوفه.',
    path: '/',
  },
};
const BROADCAST_PATHS = new Set(['/', '/medicines', '/tracker', '/account', '/games']);
const BROADCAST_ADMIN_ROLES = new Set(['admin', 'super_admin', 'owner']);

export function validateBroadcastBody(body) {
  if (!isMap(body)) return null;
  if (Object.keys(body).some((k) => !['action', 'title', 'body', 'path', 'occasion', 'confirm'].includes(k)))
    return null;
  const action = body.action;
  if (!['preview', 'test', 'send'].includes(action)) return null;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (title.length < 3 || title.length > 60) return null;
  if (text.length < 3 || text.length > 180) return null;
  // No external links/phone numbers: internal path only, no spam bait.
  if (/https?:|www\.|\b\d{7,}\b/i.test(`${title} ${text}`)) return null;
  const path = body.path === undefined ? '/' : body.path;
  if (!BROADCAST_PATHS.has(path)) return null;
  const occasion = typeof body.occasion === 'string' ? body.occasion.trim() : '';
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(occasion)) return null;
  if (action === 'send' && body.confirm !== 'SEND') return null;
  return { action, title, body: text, path, occasion };
}

export function validateBroadcastOptInBody(body) {
  if (!isMap(body)) return null;
  if (Object.keys(body).some((k) => k !== 'optIn')) return null;
  if (body.optIn !== undefined && typeof body.optIn !== 'boolean') return null;
  return { optIn: body.optIn };
}

/** Live patient-app devices in one pushDevices doc. */
export function countLivePatientDevices(data, now = Date.now()) {
  const tokensMap = isMap(data?.tokens) ? data.tokens : {};
  return Object.values(tokensMap).filter((v) => isMap(v)
    && now - Number(v.updatedAt || 0) <= PUSH_TOKEN_MAX_AGE_MS
    && tokenMatchesAudience(v, 'patient')
    && (entryKind(v) === 'webpush'
      ? Boolean(validateWebPushSubscription(v.subscription))
      : typeof v.token === 'string' && v.token.length >= 20)).length;
}

async function broadcastAudience(fs, now) {
  const rows = await fs.runQuery({
    from: [{ collectionId: 'pushDevices' }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'generalBroadcastOptIn' }, op: 'EQUAL',
        value: { booleanValue: true },
      },
    },
    limit: BROADCAST_RECIPIENT_CAP,
  });
  const recipients = rows
    .map((row) => ({ uid: row.id, devices: countLivePatientDevices(row.data, now) }))
    .filter((r) => r.devices > 0);
  return {
    recipients,
    optedInUsers: rows.length,
    reachableUsers: recipients.length,
    reachableDevices: recipients.reduce((sum, r) => sum + r.devices, 0),
    capped: rows.length >= BROADCAST_RECIPIENT_CAP,
  };
}

/** POST /api/push/broadcast-optin { optIn?: boolean } — read/set own consent. */
export async function handlePushBroadcastOptIn(context, fetchFn = resilientDefaultFetch) {
  const headers = corsHeaders(context.request, context.env || {});
  try {
    const ctx = await authedContext(context, fetchFn);
    if (ctx.error) return reply({ ok: false, error: ctx.error[1] }, ctx.error[0], headers);
    enforceRateLimit(`push-broadcast-optin:${ctx.uid}`, 30);
    const input = validateBroadcastOptInBody(ctx.body);
    if (!input) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    const fs = await makeFs(context.env, ctx.projectId, ctx.sa, fetchFn);
    if (input.optIn === undefined) {
      const doc = await fs.get(`pushDevices/${encodeURIComponent(ctx.uid)}`);
      return reply({ ok: true, optIn: doc?.data?.generalBroadcastOptIn === true }, 200, headers);
    }
    const now = Date.now();
    await fs.patch(`pushDevices/${encodeURIComponent(ctx.uid)}`,
      { generalBroadcastOptIn: input.optIn, generalBroadcastOptInAt: now },
      ['generalBroadcastOptIn', 'generalBroadcastOptInAt']);
    return reply({ ok: true, optIn: input.optIn }, 200, headers);
  } catch (e) {
    const status = e?.status === 429 ? 429 : e?.status === 401 ? 401 : 503;
    return reply({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status, headers);
  }
}

/**
 * POST /api/admin/push-broadcast { action, title, body, path?, occasion, confirm? }
 * preview = audience counts only; test = send to the admin's own devices;
 * send = claim the message once and deliver to opted-in users only.
 */
export async function handlePushBroadcast(context, fetchFn = resilientDefaultFetch) {
  const headers = corsHeaders(context.request, context.env || {});
  try {
    const ctx = await authedContext(context, fetchFn);
    if (ctx.error) return reply({ ok: false, error: ctx.error[1] }, ctx.error[0], headers);
    enforceRateLimit(`push-broadcast:${ctx.uid}`, 20);
    const input = validateBroadcastBody(ctx.body);
    if (!input) return reply({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    const fs = await makeFs(context.env, ctx.projectId, ctx.sa, fetchFn);
    const roleDoc = await fs.get(`roles/${encodeURIComponent(ctx.uid)}`);
    if (!BROADCAST_ADMIN_ROLES.has(String(roleDoc?.data?.role || ''))
        || roleDoc?.data?.active === false)
      return reply({ ok: false, error: 'FORBIDDEN' }, 403, headers);
    const now = Date.now();
    const notification = {
      title: input.title, body: input.body, path: input.path,
      tag: `dawaya-broadcast-${input.occasion}`, kind: 'broadcast',
      ttlSeconds: 3 * 24 * 60 * 60,
    };

    if (input.action === 'test') {
      const result = await sendPushToUser({
        env: context.env, uid: ctx.uid, notification, fetchFn, now,
        dedupeKey: `broadcast-test:${input.occasion}:${now}`,
      });
      return reply({ ok: true, action: 'test', sent: result.sent || 0,
        skipped: result.skipped || '' }, 200, headers);
    }

    const audience = await broadcastAudience(fs, now);
    const lastRows = await fs.runQuery({
      from: [{ collectionId: 'pushBroadcasts' }],
      orderBy: [{ field: { fieldPath: 'sentAt' }, direction: 'DESCENDING' }],
      limit: BROADCAST_MAX_PER_WEEK,
    }).catch(() => []);
    const sentTimes = lastRows.map((r) => Number(r?.data?.sentAt || 0)).filter(Boolean);
    const lastSentAt = sentTimes[0] || 0;
    const weekTimes = sentTimes.filter((t) => now - t < BROADCAST_WEEK_MS);
    let nextAllowedAt = lastSentAt ? lastSentAt + BROADCAST_MIN_INTERVAL_MS : 0;
    if (weekTimes.length >= BROADCAST_MAX_PER_WEEK)
      nextAllowedAt = Math.max(nextAllowedAt,
        Math.min(...weekTimes) + BROADCAST_WEEK_MS);
    if (nextAllowedAt <= now) nextAllowedAt = 0;

    if (input.action === 'preview') {
      return reply({
        ok: true, action: 'preview',
        optedInUsers: audience.optedInUsers,
        reachableUsers: audience.reachableUsers,
        reachableDevices: audience.reachableDevices,
        capped: audience.capped,
        lastSentAt, nextAllowedAt, sentThisWeek: weekTimes.length,
        templates: BROADCAST_TEMPLATES,
      }, 200, headers);
    }

    if (nextAllowedAt && now < nextAllowedAt)
      return reply({ ok: false, error: 'TOO_SOON', nextAllowedAt }, 429, headers);
    // Create-only claim: the same occasion can never be broadcast twice,
    // even if two admins press send together.
    const claimName = `projects/${ctx.projectId}/databases/(default)/documents/pushBroadcasts/${input.occasion}`;
    const claim = await fs.commit([{
      update: {
        name: claimName,
        fields: encodeFields({
          occasion: input.occasion, title: input.title, body: input.body,
          path: input.path, sentBy: ctx.uid, sentAt: now, status: 'sending',
          reachableUsers: audience.reachableUsers,
        }),
      },
      currentDocument: { exists: false },
    }]);
    if (!claim.ok)
      return reply({ ok: false, error: 'ALREADY_SENT' }, 409, headers);

    let sentDevices = 0; let sentUsers = 0;
    const queue = [...audience.recipients];
    while (queue.length > 0) {
      const chunk = queue.splice(0, 10);
      const results = await Promise.all(chunk.map((r) => sendPushToUser({
        env: context.env, uid: r.uid, notification, fetchFn, now,
        dedupeKey: `broadcast:${input.occasion}`,
      }).catch(() => ({ sent: 0 }))));
      for (const result of results) {
        sentDevices += result.sent || 0;
        if ((result.sent || 0) > 0) sentUsers += 1;
      }
    }
    await fs.patch(`pushBroadcasts/${input.occasion}`,
      { status: 'done', sentUsers, sentDevices, finishedAt: Date.now() },
      ['status', 'sentUsers', 'sentDevices', 'finishedAt']).catch(() => null);
    return reply({
      ok: true, action: 'send', occasion: input.occasion,
      reachableUsers: audience.reachableUsers, sentUsers, sentDevices,
    }, 200, headers);
  } catch (e) {
    const status = e?.status === 429 ? 429 : e?.status === 401 ? 401 : 503;
    return reply({ ok: false, error: status === 429 ? 'RATE_LIMITED' : 'PUSH_UNAVAILABLE' }, status, headers);
  }
}
