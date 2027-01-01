/**
 * Push registration (client side).
 *
 * Android APK: the native shell (MainActivity + DawayaMessagingService)
 * owns the FCM token and exposes it through AndroidAlarmBridge
 * (getPushToken / requestPushToken + window.__onAndroidPushToken).
 * iPhone/iPad: standard Web Push through the main /sw.js registration —
 * Safari 16.4+ only exposes PushManager to a home-screen web app, so the
 * enable flow first guides the user to "Add to Home Screen", then asks
 * for permission from the button tap (user gesture) and subscribes with
 * the VAPID public key below. Other browsers use the same standard path;
 * Firebase Messaging web push remains only as a fallback when the
 * standard subscription cannot be created.
 *
 * Devices are sent to POST /api/push/register with the user's own ID
 * token; the server stores them in a client-inaccessible collection.
 * Background registration never prompts: it only re-registers a device
 * the user already allowed. Push must never block sign-in or ordering.
 */

interface PushUser {
  uid: string;
  getIdToken?: () => Promise<string>;
}

/** VAPID public key (public by design; the private half is a server secret). */
export const WEB_PUSH_VAPID_PUBLIC_KEY =
  'BIEcangyh2MThUaUHTgaqSxHrSAHfxSFP9q79zc9GbaozxE0Jk0m0wTfzhF3WjjnC1jDtzmI-zuvXzHKAsD5kEk';

const REGISTERED_KEY = 'dawaya_push_registered_v1';
const DEVICE_ID_KEY = 'dawaya_push_device_id_v1';
const REREGISTER_AFTER_MS = 24 * 60 * 60 * 1000;

export type WebPushState =
  | 'enabled'
  | 'default'
  | 'denied'
  | 'needs-install'
  | 'needs-sign-in'
  | 'unsupported'
  | 'android-app';

export type WebPushEnableResult =
  | 'enabled'
  | 'denied'
  | 'needs-install'
  | 'needs-sign-in'
  | 'unsupported'
  | 'android-app'
  | 'error';

let lastUser: PushUser | null = null;
let reminderSyncTimer: number | undefined;
let listenersArmed = false;

function bridge(): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as { AndroidAlarmBridge?: Record<string, unknown> }).AndroidAlarmBridge;
  return b && typeof b === 'object' ? b : null;
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isStandaloneWebApp(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(display-mode: standalone)').matches)
    || Boolean((navigator as unknown as { standalone?: boolean }).standalone);
}

function standardWebPushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

function deviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && /^[A-Za-z0-9._-]{8,128}$/.test(existing)) return existing;
    const fresh = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `dw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(DEVICE_ID_KEY, fresh);
    return fresh;
  } catch {
    return '';
  }
}

async function postJson(user: PushUser, path: string, body: unknown): Promise<boolean> {
  try {
    if (!user?.uid || typeof user.getIdToken !== 'function') return false;
    const idToken = await user.getIdToken();
    if (!idToken) return false;
    const resp = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify(body),
      keepalive: true,
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/** Register once, then refresh the server-side updatedAt at most daily. */
async function registerDevice(
  user: PushUser,
  fingerprint: string,
  body: Record<string, unknown>,
  force = false,
): Promise<boolean> {
  const stamp = `${user.uid}:${fingerprint}`;
  try {
    const seen = force ? null : window.localStorage.getItem(REGISTERED_KEY);
    if (seen) {
      const [seenStamp, seenAt] = seen.split('|');
      if (seenStamp === stamp && Date.now() - Number(seenAt || 0) < REREGISTER_AFTER_MS)
        return true;
    }
  } catch { /* private mode: register anyway */ }
  const ok = await postJson(user, '/api/push/register', body);
  if (ok) {
    try {
      window.localStorage.setItem(REGISTERED_KEY, `${stamp}|${Date.now()}`);
    } catch { /* ignore */ }
  }
  return ok;
}

function registerAndroidToken(user: PushUser): boolean {
  const b = bridge();
  if (!b || typeof b.requestPushToken !== 'function') return false;
  const w = window as unknown as { __onAndroidPushToken?: (token: string) => void };
  const previous = w.__onAndroidPushToken;
  w.__onAndroidPushToken = (token: string) => {
    try { previous?.(token); } catch { /* ignore */ }
    const value = String(token || '');
    if (value) {
      void registerDevice(user, `android:${value.slice(-24)}`, {
        token: value, platform: 'android', app: 'patient', deviceId: deviceId() || undefined,
      });
    }
  };
  try {
    const existing = typeof b.getPushToken === 'function' ? String(b.getPushToken() || '') : '';
    if (existing) {
      void registerDevice(user, `android:${existing.slice(-24)}`, {
        token: existing, platform: 'android', app: 'patient', deviceId: deviceId() || undefined,
      });
    }
    (b.requestPushToken as () => void)();
  } catch { /* native shell without push: stay quiet */ }
  return true;
}

/** The main Dawaya service worker registration (never the FCM-scoped one). */
async function mainServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing && !existing.scope.includes('firebase-cloud-messaging-push-scope'))
      return existing;
    const firstSeg = window.location.hostname.endsWith('github.io')
      ? window.location.pathname.split('/').filter(Boolean)[0] : '';
    const basePrefix = firstSeg ? `/${firstSeg}` : '';
    const registration = await navigator.serviceWorker.register(`${basePrefix}/sw.js`, {
      scope: `${basePrefix}/`,
      updateViaCache: 'none',
    });
    // PushManager.subscribe needs an active worker; wait briefly for it.
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => window.setTimeout(resolve, 5000)),
    ]);
    return registration;
  } catch {
    return null;
  }
}

function vapidApplicationServerKey(): BufferSource {
  const padding = '='.repeat((4 - (WEB_PUSH_VAPID_PUBLIC_KEY.length % 4)) % 4);
  const base64 = (WEB_PUSH_VAPID_PUBLIC_KEY + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes as BufferSource;
}

async function currentWebPushSubscription(): Promise<PushSubscription | null> {
  if (!standardWebPushSupported()) return null;
  const registration = await mainServiceWorkerRegistration();
  if (!registration) return null;
  try {
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

async function registerSubscription(
  user: PushUser,
  subscription: PushSubscription,
  force = false,
): Promise<boolean> {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
  return registerDevice(user, `webpush:${json.endpoint.slice(-32)}`, {
    subscription: { endpoint: json.endpoint, keys: json.keys },
    platform: isIosDevice() ? 'ios' : 'web',
    app: 'patient',
    deviceId: deviceId() || undefined,
  }, force);
}

/**
 * Ask the server to rebuild this user's medicine-time reminder index
 * from their stored schedules. Only the timezone leaves the device;
 * no medicine name is sent or stored in the index.
 */
export async function syncMedicinePushReminders(
  user?: PushUser | null,
): Promise<boolean> {
  const target = user || lastUser;
  if (!target?.uid) return false;
  let timeZone = 'Africa/Cairo';
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone;
  } catch { /* keep default */ }
  return postJson(target, '/api/push/reminders', { timeZone });
}

function scheduleReminderSync(): void {
  if (typeof window === 'undefined') return;
  window.clearTimeout(reminderSyncTimer);
  // The schedule cloud write lands asynchronously; give it a moment so
  // the server reads the new doses, not the previous ones.
  reminderSyncTimer = window.setTimeout(() => {
    void syncMedicinePushReminders();
  }, 3500);
}

function armPushListeners(): void {
  if (listenersArmed || typeof window === 'undefined') return;
  listenersArmed = true;
  // Dose schedules edited/taken/paused on this device: refresh the index.
  window.addEventListener('aa-tracker-schedules-updated', scheduleReminderSync);
  // The push service rotated the subscription: re-register the new one.
  try {
    navigator.serviceWorker?.addEventListener('message', (event) => {
      if ((event.data as { type?: string } | null)?.type === 'dawaya-web-push-subscription-changed'
          && lastUser) {
        void registerStandardWebPush(lastUser, false);
      }
    });
  } catch { /* older browser: next sign-in re-registers */ }
}

/** Drop a legacy FCM-web token for this browser once standard push is on. */
async function unregisterLegacyFcmWebToken(user: PushUser, hadLegacy: boolean): Promise<void> {
  if (!hadLegacy) return;
  const vapidKey = String(
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_VAPID_KEY) || '',
  ).trim();
  if (!vapidKey) return;
  try {
    const [{ getMessaging, getToken, isSupported }, { app }] = await Promise.all([
      import('firebase/messaging'),
      import('./firebase'),
    ]);
    if (!app || !(await isSupported())) return;
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/firebase-cloud-messaging-push-scope',
    });
    const token = await getToken(getMessaging(app), {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (token) {
      await postJson(user, '/api/push/unregister', {
        token, platform: 'web', app: 'patient', deviceId: deviceId() || undefined,
      });
    }
  } catch { /* server-side deviceId supersede still prevents duplicates */ }
}

/**
 * Subscribe (or re-register) the standard Web Push subscription.
 * With `prompt: false` this never asks for permission — background use.
 */
async function registerStandardWebPush(
  user: PushUser,
  prompt: boolean,
): Promise<WebPushEnableResult> {
  if (!standardWebPushSupported()) return 'unsupported';
  if (isIosDevice() && !isStandaloneWebApp()) return 'needs-install';
  let permission = window.Notification.permission;
  if (permission === 'default' && prompt) {
    try {
      permission = await window.Notification.requestPermission();
    } catch {
      return 'error';
    }
  }
  if (permission === 'denied') return 'denied';
  if (permission !== 'granted') return 'error';
  const registration = await mainServiceWorkerRegistration();
  if (!registration) return 'error';
  try {
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidApplicationServerKey(),
      });
    }
    let hadLegacyFcmWeb = false;
    try {
      hadLegacyFcmWeb = (window.localStorage.getItem(REGISTERED_KEY) || '')
        .startsWith(`${user.uid}:web:`);
    } catch { /* ignore */ }
    const ok = await registerSubscription(user, subscription, prompt);
    if (!ok) return 'error';
    void unregisterLegacyFcmWebToken(user, hadLegacyFcmWeb);
    void syncMedicinePushReminders(user);
    return 'enabled';
  } catch {
    return 'error';
  }
}

/** Firebase Messaging web push — fallback only, never prompts. */
async function registerFcmWebToken(user: PushUser): Promise<void> {
  const vapidKey = String(
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_VAPID_KEY) || '',
  ).trim();
  if (!vapidKey) return;
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) return;
  if (window.Notification.permission !== 'granted') return;
  try {
    const [{ getMessaging, getToken, isSupported }, { app }] = await Promise.all([
      import('firebase/messaging'),
      import('./firebase'),
    ]);
    if (!app || !(await isSupported())) return;
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/firebase-cloud-messaging-push-scope',
    });
    const token = await getToken(getMessaging(app), {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
    if (token) {
      await registerDevice(user, `web:${token.slice(-24)}`, {
        token, platform: 'web', app: 'patient', deviceId: deviceId() || undefined,
      });
    }
  } catch { /* unsupported browser / blocked: in-site alerts still work */ }
}

/** Current enablement state for the settings/alerts entry. Never prompts. */
export async function getWebPushState(user?: PushUser | null): Promise<WebPushState> {
  if (bridge()) return 'android-app';
  if (isIosDevice() && !isStandaloneWebApp()) return 'needs-install';
  if (!standardWebPushSupported()) return 'unsupported';
  if (!user?.uid) return 'needs-sign-in';
  const permission = window.Notification.permission;
  if (permission === 'denied') return 'denied';
  if (permission === 'granted' && (await currentWebPushSubscription())) return 'enabled';
  return 'default';
}

/**
 * Enable notifications from a user tap. On iPhone this must run inside
 * the home-screen app; in a Safari tab it returns 'needs-install' so the
 * UI can show the Add-to-Home-Screen steps instead of a dead prompt.
 */
export async function enableWebPushNotifications(
  user: PushUser | null | undefined,
): Promise<WebPushEnableResult> {
  if (bridge()) return 'android-app';
  if (isIosDevice() && !isStandaloneWebApp()) return 'needs-install';
  if (!user?.uid) return 'needs-sign-in';
  lastUser = user;
  armPushListeners();
  const result = await registerStandardWebPush(user, true);
  if (result === 'error' && window.Notification?.permission === 'granted') {
    // Standard subscribe failed (rare): keep the FCM-web fallback alive.
    await registerFcmWebToken(user);
  }
  return result;
}

/** Turn standard Web Push off on this device and drop the server entry. */
export async function disableWebPushNotifications(
  user: PushUser | null | undefined,
): Promise<boolean> {
  if (!user?.uid) return false;
  try {
    const subscription = await currentWebPushSubscription();
    if (subscription) {
      const json = subscription.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await postJson(user, '/api/push/unregister', {
          subscription: { endpoint: json.endpoint, keys: json.keys },
          platform: isIosDevice() ? 'ios' : 'web',
          app: 'patient',
          deviceId: deviceId() || undefined,
        });
      }
      await subscription.unsubscribe().catch(() => false);
    }
    try { window.localStorage.removeItem(REGISTERED_KEY); } catch { /* ignore */ }
    void syncMedicinePushReminders(user);
    return true;
  } catch {
    return false;
  }
}

/** Call after sign-in (and session restore). Safe to call repeatedly. */
export function registerPushForUser(user: PushUser | null | undefined): void {
  if (!user?.uid) return;
  lastUser = user;
  armPushListeners();
  try {
    if (registerAndroidToken(user)) return;
    void (async () => {
      // Already-allowed devices re-register quietly; nobody is prompted
      // from a background sign-in restore.
      if (standardWebPushSupported()
          && window.Notification.permission === 'granted'
          && !(isIosDevice() && !isStandaloneWebApp())) {
        const result = await registerStandardWebPush(user, false);
        if (result === 'enabled') return;
      }
      await registerFcmWebToken(user);
      void syncMedicinePushReminders(user);
    })();
  } catch { /* push is best-effort */ }
}

/**
 * After sending a chat/Rx message, ask the server to push the other side.
 * The server re-reads the conversation and derives recipient + copy; the
 * message content never leaves through this call.
 */
export function notifyChatPush(
  user: PushUser | null | undefined,
  kind: 'chat' | 'rx-chat',
  id: string,
): void {
  if (!user?.uid || !id) return;
  const body = kind === 'rx-chat' ? { kind, threadId: id } : { kind, orderId: id };
  // Small delay: the chat write itself syncs to Firestore asynchronously,
  // and the server verifies against the stored last message.
  window.setTimeout(() => { void postJson(user, '/api/push/notify', body); }, 2500);
}

async function postJsonData(
  user: PushUser, path: string, body: unknown,
): Promise<Record<string, unknown> | null> {
  try {
    if (!user?.uid || typeof user.getIdToken !== 'function') return null;
    const idToken = await user.getIdToken();
    if (!idToken) return null;
    const resp = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify(body),
    });
    const data = await resp.json().catch(() => null) as Record<string, unknown> | null;
    return data && typeof data === 'object' ? { ...data, _status: resp.status } : null;
  } catch {
    return null;
  }
}

/**
 * Occasion-greeting consent (Eid/Ramadan) — separate from order/dose
 * alerts, off by default, only ever set by the user's own tap.
 */
export async function getBroadcastOptIn(user: PushUser | null | undefined): Promise<boolean> {
  if (!user?.uid) return false;
  const data = await postJsonData(user, '/api/push/broadcast-optin', {});
  return data?.ok === true && data.optIn === true;
}

export async function setBroadcastOptIn(
  user: PushUser | null | undefined, optIn: boolean,
): Promise<boolean> {
  if (!user?.uid) return false;
  const data = await postJsonData(user, '/api/push/broadcast-optin', { optIn });
  return data?.ok === true && data.optIn === optIn;
}

/** Owner/admin broadcast control: preview counts, test to self, then send. */
export async function adminPushBroadcast(
  user: PushUser | null | undefined,
  body: {
    action: 'preview' | 'test' | 'send';
    title: string; body: string; path: string; occasion: string; confirm?: string;
  },
): Promise<Record<string, unknown> | null> {
  if (!user?.uid) return null;
  return postJsonData(user, '/api/admin/push-broadcast', body);
}
