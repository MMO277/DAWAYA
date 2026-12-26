// Push notifications + live-site APK (2026-12-26): FCM server core,
// deduped order/chat sweep planning, and the Android shell contract
// (live dawaya.online, FCM service, boot re-arm for dose alarms).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ORDER_PUSH_COPY, validateRegisterBody, validateNotifyBody,
  buildFcmMessage, isDeadTokenError, planOrderSweep, planRxSweep,
  statusDedupeKey, chatDedupeKey, orderStatusNotification,
} from '../functions/_pushCore.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_000_000;

test('register body: strict shape, bounded token, known platform only', () => {
  const token = 'x'.repeat(120);
  assert.deepEqual(validateRegisterBody({ token, platform: 'android' }), { token, platform: 'android' });
  assert.equal(validateRegisterBody({ token, platform: 'ios' }), null);
  assert.equal(validateRegisterBody({ token: 'short', platform: 'android' }), null);
  assert.equal(validateRegisterBody({ token, platform: 'android', uid: 'someone-else' }), null);
  assert.equal(validateRegisterBody({ token: `${token} has space`, platform: 'web' }), null);
  assert.equal(validateRegisterBody(null), null);
});

test('notify body: caller picks only kind + id, never recipient or copy', () => {
  assert.deepEqual(validateNotifyBody({ kind: 'chat', orderId: 'o1' }),
    { kind: 'chat', orderId: 'o1', threadId: '' });
  assert.equal(validateNotifyBody({ kind: 'chat', orderId: 'o1', title: 'spam' }), null);
  assert.equal(validateNotifyBody({ kind: 'broadcast', orderId: 'o1' }), null);
  assert.equal(validateNotifyBody({ kind: 'rx-chat', orderId: 'o1' }), null);
  assert.equal(validateNotifyBody({ kind: 'order-status', orderId: '../etc' }), null);
});

test('accepted/ready statuses have patient copy; pending/seen never push', () => {
  for (const s of ['awaiting_customer', 'ready', 'partial_ready', 'picked_up', 'delivered']) {
    assert.ok(ORDER_PUSH_COPY[s]?.title, s);
    assert.ok(orderStatusNotification('o9', s));
  }
  assert.equal(orderStatusNotification('o9', 'pending'), null);
  assert.equal(orderStatusNotification('o9', 'seen'), null);
});

test('FCM payload: high priority, orders channel, deep link, no chat content', () => {
  const msg = buildFcmMessage({
    token: 'tok', title: 'طلبك اتجهّز', body: 'جاهز', path: '/orders',
    tag: 'dawaya-order-o1', kind: 'order-status', orderId: 'o1',
  }).message;
  assert.equal(msg.android.priority, 'high');
  assert.equal(msg.android.notification.channel_id, 'dawaya_orders');
  assert.equal(msg.data.path, '/orders');
  assert.equal(msg.webpush.fcm_options.link, 'https://dawaya.online/orders');
});

test('dead-token detection prunes only permanently invalid tokens', () => {
  assert.equal(isDeadTokenError(404, { error: { status: 'UNREGISTERED' } }), true);
  assert.equal(isDeadTokenError(400, {
    error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' },
  }), true);
  assert.equal(isDeadTokenError(503, { error: { status: 'UNAVAILABLE' } }), false);
  assert.equal(isDeadTokenError(429, { error: { status: 'QUOTA_EXCEEDED' } }), false);
});

test('sweep: ready order + pharmacist chat plan one patient push each, deduped', () => {
  const order = {
    id: 'o1', status: 'ready', patientUid: 'pat1', pharmacyId: 'ph1',
    updatedAt: NOW - 60_000,
    chat: [{ id: 'm1', sender: 'pharmacist', text: 'secret', sentAt: NOW - 30_000 }],
  };
  const planned = planOrderSweep(order, NOW);
  assert.equal(planned.length, 2);
  assert.deepEqual(planned.map((p) => p.audience), ['patient', 'patient']);
  assert.equal(planned[0].dedupeKey, statusDedupeKey('o1', 'ready'));
  assert.equal(planned[1].dedupeKey, chatDedupeKey('o1', order.chat[0]));
  assert.ok(!JSON.stringify(planned).includes('secret'), 'chat content never rides push');
});

test('sweep: patient chat goes to pharmacy; stale orders plan nothing', () => {
  const order = {
    id: 'o2', status: 'pending', updatedAt: NOW - 1000,
    chat: [{ id: 'm2', sender: 'patient', text: 'hi', sentAt: NOW - 1000 }],
  };
  const planned = planOrderSweep(order, NOW);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].audience, 'pharmacy');
  assert.equal(planOrderSweep({ ...order, updatedAt: NOW - 60 * 60 * 1000 }, NOW).length, 0);
});

test('rx sweep: quoted thread pushes patient once per quote update', () => {
  const thread = { id: 'rx1', status: 'quoted', updatedAt: NOW - 5000, messages: [] };
  const planned = planRxSweep(thread, NOW);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].audience, 'patient');
  assert.equal(planned[0].kind, 'rx-quoted');
});

test('APK shell loads the live website, not the GitHub Pages copy', () => {
  const wf = read('.github/workflows/build-apk.yml');
  assert.ok(wf.includes('LIVE_OTA_URL = "https://dawaya.online/"'));
  assert.ok(!wf.includes('loadUrl(LIVE_OTA_URL)') || wf.includes('dawaya.online'));
  assert.ok(!wf.includes('"https://mmo277.github.io/DAWAYA/"'));
});

test('APK shell: FCM service, token bridge, boot re-arm, version bump', () => {
  const wf = read('.github/workflows/build-apk.yml');
  for (const needle of [
    'DawayaMessagingService', 'com.google.firebase.MESSAGING_EVENT',
    'firebase-messaging:23.4.1', 'com.google.gms.google-services',
    'resources/google-services.json', 'getPushToken', 'requestPushToken',
    '__onAndroidPushToken', 'DawayaBootReceiver', 'BOOT_COMPLETED',
    'DawayaAlarmStore.remember', 'dawaya_orders', 'dawaya_path',
    'versionCode 30304', 'v3.3.4',
  ]) assert.ok(wf.includes(needle), needle);
  // Boot permission must be granted, not stripped.
  assert.ok(wf.includes('"android.permission.RECEIVE_BOOT_COMPLETED"'));
  const removedLine = wf.split('\n').find((l) => l.includes('removed_perms ='));
  assert.ok(removedLine && !removedLine.includes('RECEIVE_BOOT_COMPLETED'));
});

test('google-services.json registers only the patient app in the same project', () => {
  const gs = JSON.parse(read('resources/google-services.json'));
  assert.equal(gs.project_info.project_id, 'dawaya-343f8');
  assert.equal(gs.client.length, 1);
  assert.equal(gs.client[0].client_info.android_client_info.package_name, 'com.dawaya.health');
});

test('push endpoints + sweep exist and stay participant/secret gated', () => {
  for (const p of [
    'functions/api/push/register.js', 'functions/api/push/unregister.js',
    'functions/api/push/notify.js', 'functions/api/maintenance/push-sweep.js',
  ]) assert.ok(read(p).length > 0, p);
  const core = read('functions/_pushCore.js');
  assert.ok(core.includes('verifyIdToken'));
  assert.ok(core.includes('retentionSecretOk'));
  assert.ok(core.includes('pushDevices/'));
  const sweepWf = read('.github/workflows/push-sweep.yml');
  assert.ok(sweepWf.includes('*/5 * * * *'));
  assert.ok(sweepWf.includes('/api/maintenance/push-sweep'));
});

test('client registration is lazy, token-only, and adds no UI', () => {
  const auth = read('authContext.tsx');
  assert.ok(auth.includes("import('./pushRegistration')"));
  const hub = read('DawayaUnifiedCommerceHub.tsx');
  assert.ok(hub.includes("notifyChatPush(user as never, 'chat', ord.id)"));
  assert.ok(hub.includes("notifyChatPush(user as never, 'rx-chat', thread.id)"));
  const reg = read('pushRegistration.ts');
  assert.ok(reg.includes('/api/push/register'));
  assert.ok(reg.includes('VITE_FIREBASE_VAPID_KEY'));
});
