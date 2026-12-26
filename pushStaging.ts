/**
 * Staging-only Push registration client (2026-12-26 track).
 *
 * No UI imports this yet (no visual change, no permission prompt
 * anywhere). It only forwards an already-obtained FCM token or Web
 * Push subscription to the staging-gated server endpoint, and only
 * in an explicit staging build; every other build throws
 * PUSH_NOT_CONFIGURED before any network call. Obtaining a token
 * (Firebase Messaging + VAPID key + service-worker push handler)
 * is a separate step that needs the VAPID key pair generated in
 * the Firebase console for the staging project first.
 */
import { appEnv, activeFirebaseConfig } from './firebaseConfig';

export const PUSH_STAGING_ENABLED: boolean =
  appEnv === 'staging'
  && (import.meta as any).env?.VITE_PUSH_STAGING === 'true'
  && activeFirebaseConfig?.projectId === 'dawaya-staging-962ea';

export class PushNotConfiguredError extends Error {
  code = 'PUSH_NOT_CONFIGURED';
  constructor() {
    super('الإشعارات لسه مش مهيأة في بيئة التجربة، فمفيش جهاز اتسجل.');
  }
}

type Registration =
  | { kind: 'fcm'; token: string }
  | { kind: 'webpush'; subscription: PushSubscriptionJSON };

async function callPushEndpoint(
  path: string, method: string, idToken: string, body?: unknown,
): Promise<any> {
  if (!PUSH_STAGING_ENABLED) throw new PushNotConfiguredError();
  if (!idToken) throw new Error('سجل دخول الأول.');
  const resp = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.ok !== true) {
    throw new Error(data?.message || 'تعذر تنفيذ طلب الإشعارات في بيئة التجربة.');
  }
  return data;
}

export const registerPushDeviceStaging = (idToken: string, registration: Registration) =>
  callPushEndpoint('/api/push/subscribe', 'POST', idToken, registration);

export const unregisterPushDeviceStaging = (idToken: string, registration: Registration) =>
  callPushEndpoint('/api/push/subscribe', 'DELETE', idToken, registration);

export const sendPushTestStaging = (idToken: string) =>
  callPushEndpoint('/api/push/send-test', 'POST', idToken, {});
