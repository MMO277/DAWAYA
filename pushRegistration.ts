/**
 * Push-token registration (client side).
 *
 * Android APK: the native shell (MainActivity + DawayaMessagingService)
 * owns the FCM token and exposes it through AndroidAlarmBridge
 * (getPushToken / requestPushToken + window.__onAndroidPushToken).
 * Web/PWA: Firebase Messaging web push, only when a VAPID public key is
 * configured at build time (VITE_FIREBASE_VAPID_KEY) — without it this
 * module is a quiet no-op on the web, exactly as before.
 *
 * The token is sent to POST /api/push/register with the user's own ID
 * token; the server stores it in a client-inaccessible collection.
 * Everything here is fire-and-forget: push must never block sign-in,
 * ordering or chat, and no UI is added or changed.
 */

interface PushUser {
  uid: string;
  getIdToken?: () => Promise<string>;
}

const REGISTERED_KEY = 'dawaya_push_registered_v1';

function bridge(): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as { AndroidAlarmBridge?: Record<string, unknown> }).AndroidAlarmBridge;
  return b && typeof b === 'object' ? b : null;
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

async function registerToken(user: PushUser, token: string, platform: 'android' | 'web'): Promise<void> {
  if (!token) return;
  // Avoid re-registering the same token for the same user on every open;
  // a rotated token (different value) always re-registers.
  try {
    const seen = window.localStorage.getItem(REGISTERED_KEY);
    if (seen === `${user.uid}:${platform}:${token.slice(-24)}`) return;
  } catch { /* private mode: register anyway */ }
  const ok = await postJson(user, '/api/push/register', { token, platform });
  if (ok) {
    try {
      window.localStorage.setItem(REGISTERED_KEY, `${user.uid}:${platform}:${token.slice(-24)}`);
    } catch { /* ignore */ }
  }
}

function registerAndroidToken(user: PushUser): boolean {
  const b = bridge();
  if (!b || typeof b.requestPushToken !== 'function') return false;
  const w = window as unknown as { __onAndroidPushToken?: (token: string) => void };
  const previous = w.__onAndroidPushToken;
  w.__onAndroidPushToken = (token: string) => {
    try { previous?.(token); } catch { /* ignore */ }
    void registerToken(user, String(token || ''), 'android');
  };
  try {
    const existing = typeof b.getPushToken === 'function' ? String(b.getPushToken() || '') : '';
    if (existing) void registerToken(user, existing, 'android');
    (b.requestPushToken as () => void)();
  } catch { /* native shell without push: stay quiet */ }
  return true;
}

async function registerWebToken(user: PushUser): Promise<void> {
  const vapidKey = String(
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_FIREBASE_VAPID_KEY) || '',
  ).trim();
  if (!vapidKey) return; // web push not configured yet — no-op, no prompt
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) return;
  // Never prompt from a background sign-in restore; only register when the
  // user has already allowed notifications (the commerce screen asks).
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
    if (token) await registerToken(user, token, 'web');
  } catch { /* unsupported browser / blocked: in-site alerts still work */ }
}

/** Call after sign-in (and session restore). Safe to call repeatedly. */
export function registerPushForUser(user: PushUser | null | undefined): void {
  if (!user?.uid) return;
  try {
    if (registerAndroidToken(user)) return;
    void registerWebToken(user);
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
