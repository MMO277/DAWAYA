// Push notifications + live-site APK (2026-12-26): FCM server core,
// deduped order/chat sweep planning, and the Android shell contract
// (live dawaya.online, FCM service, boot re-arm for dose alarms).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ORDER_PUSH_COPY, PHARMACY_PUSH_COPY, validateRegisterBody, validateNotifyBody,
  buildFcmMessage, isDeadTokenError, planOrderSweep, planRxSweep,
  statusDedupeKey, chatDedupeKey, orderStatusNotification,
  newOrderDedupeKey, newRxDedupeKey, tokenMatchesAudience,
  pharmacyNewOrderNotification,
} from '../functions/_pushCore.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_000_000;

test('register body: strict shape, bounded token, known platform only', () => {
  const token = 'x'.repeat(120);
  // Legacy patient clients omit app/pharmacyId and stay patient devices.
  assert.deepEqual(validateRegisterBody({ token, platform: 'android' }),
    { kind: 'fcm', token, platform: 'android', app: 'patient', pharmacyId: '', deviceId: '' });
  assert.deepEqual(
    validateRegisterBody({ token, platform: 'android', app: 'pharmacy', pharmacyId: 'ph1' }),
    { kind: 'fcm', token, platform: 'android', app: 'pharmacy', pharmacyId: 'ph1', deviceId: '' });
  // Pharmacy binding must name a pharmacy; patient devices never carry one.
  assert.equal(validateRegisterBody({ token, platform: 'android', app: 'pharmacy' }), null);
  assert.equal(validateRegisterBody({ token, platform: 'android', app: 'pharmacy', pharmacyId: '../x' }), null);
  assert.equal(validateRegisterBody({ token, platform: 'android', app: 'patient', pharmacyId: 'ph1' }), null);
  assert.equal(validateRegisterBody({ token, platform: 'android', app: 'admin', pharmacyId: 'ph1' }), null);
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

test('accepted/ready statuses have patient copy; pending never pushes the patient', () => {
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

test('sweep: fresh pending order + patient chat both go to the pharmacy, generic copy', () => {
  const order = {
    id: 'o2', status: 'pending', pharmacyId: 'ph1', patientName: 'Secret Name',
    items: [{ medName: 'Secret Med' }],
    createdAt: NOW - 1000, updatedAt: NOW - 1000,
    chat: [{ id: 'm2', sender: 'patient', text: 'hi secret', sentAt: NOW - 1000 }],
  };
  const planned = planOrderSweep(order, NOW);
  assert.deepEqual(planned.map((x) => [x.audience, x.kind]),
    [['pharmacy', 'new-order'], ['pharmacy', 'chat']]);
  assert.equal(planned[0].dedupeKey, newOrderDedupeKey('o2'));
  assert.equal(planned[0].title, PHARMACY_PUSH_COPY.newOrder.title);
  const blob = JSON.stringify(planned);
  assert.ok(!blob.includes('Secret'), 'no patient/item/chat content rides pharmacy push');
  // A stale order plans no status/new-order push, but a fresh chat
  // message still plans its chat push (chat sends no longer bump the
  // order document — separation 2026-12-27).
  assert.deepEqual(
    planOrderSweep({ ...order, updatedAt: NOW - 60 * 60 * 1000 }, NOW).map((x) => x.kind),
    ['chat']);
  assert.equal(planOrderSweep(
    { ...order, createdAt: NOW - 60 * 60 * 1000, chat: [] }, NOW).length, 0);
});

test('rx sweep: fresh waiting thread alerts pharmacy generically', () => {
  const thread = {
    id: 'rx2', status: 'waiting_pharmacist', pharmacyId: 'ph1',
    patientName: 'Secret', createdAt: NOW - 2000, updatedAt: NOW - 2000, messages: [],
  };
  const planned = planRxSweep(thread, NOW);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].audience, 'pharmacy');
  assert.equal(planned[0].kind, 'new-rx');
  assert.equal(planned[0].dedupeKey, newRxDedupeKey('rx2'));
  assert.ok(!JSON.stringify(planned).includes('Secret'));
});

test('audience separation: patient and pharmacy devices never cross', () => {
  const patient = { token: 't', platform: 'android', updatedAt: NOW };
  const pharmacy = { token: 't', platform: 'android', app: 'pharmacy', pharmacyId: 'ph1', updatedAt: NOW };
  assert.equal(tokenMatchesAudience(patient, 'patient', ''), true);
  assert.equal(tokenMatchesAudience(patient, 'pharmacy', 'ph1'), false);
  assert.equal(tokenMatchesAudience(pharmacy, 'patient', ''), false);
  assert.equal(tokenMatchesAudience(pharmacy, 'pharmacy', 'ph1'), true);
  assert.equal(tokenMatchesAudience(pharmacy, 'pharmacy', 'ph2'), false);
});

test('pharmacy FCM payload: own channel, private lock screen, pharmacy link', () => {
  const n = pharmacyNewOrderNotification({ id: 'o7', pharmacyId: 'ph1' });
  const msg = buildFcmMessage({ token: 'tok', ...n }).message;
  assert.equal(msg.android.priority, 'high');
  assert.equal(msg.android.notification.channel_id, 'dawaya_pharmacy_orders');
  assert.equal(msg.android.notification.visibility, 'PRIVATE');
  assert.equal(msg.data.app, 'pharmacy');
  assert.equal(msg.webpush.fcm_options.link, 'https://dawaya-pharmacy.pages.dev/');
});

test('pharmacy binding is membership-verified; create hooks fire after commit', () => {
  const core = read('functions/_pushCore.js');
  assert.ok(core.includes('pharmacyMemberUids(fs, input.pharmacyId)'));
  assert.ok(core.includes("error: 'FORBIDDEN'"));
  const create = read('functions/_orderCreateCore.js');
  assert.ok(create.includes("notifyPharmacyInBackground(context, env, 'new-order'"));
  assert.ok(create.includes("notifyPharmacyInBackground(context, env, 'new-rx'"));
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
    'versionCode 30308', 'v3.3.8',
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

test('client registration is lazy in background; enable UI lives in settings', () => {
  const auth = read('authContext.tsx');
  assert.ok(auth.includes("import('./pushRegistration')"));
  const hub = read('DawayaUnifiedCommerceHub.tsx');
  assert.ok(hub.includes("notifyChatPush(user as never, 'chat', ord.id)"));
  assert.ok(hub.includes("notifyChatPush(user as never, 'rx-chat', thread.id)"));
  const reg = read('pushRegistration.ts');
  assert.ok(reg.includes('/api/push/register'));
  assert.ok(reg.includes('VITE_FIREBASE_VAPID_KEY'), 'FCM-web fallback kept');
  assert.ok(reg.includes('pushManager.subscribe'), 'standard Web Push for iPhone');
  // Background registration never prompts; the settings entry does.
  assert.ok(reg.includes('registerStandardWebPush(user, false)'));
  assert.ok(read('AccountPage.tsx').includes('<PushNotificationsSettings'));
});

test('payment proof push: generic copy, event-time dedupe, owner/manager audience', async () => {
  const push = await import('../functions/_pushCore.js');
  const pharm = push.pharmacyPaymentProofNotification({ id: 'o9', pharmacyId: 'ph1' });
  assert.equal(pharm.app, 'pharmacy');
  assert.equal(pharm.pharmacyId, 'ph1');
  assert.equal(JSON.stringify(pharm).includes('135'), false, 'no amount');
  for (const event of ['rejected', 'needs_clearer', 'confirmed']) {
    const n = push.patientPaymentProofNotification('o9', event);
    assert.ok(n.title && n.body, event);
    assert.equal(n.app, undefined, 'patient audience');
  }
  assert.equal(push.patientPaymentProofNotification('o9', 'bogus'), null);
  // Re-upload at a later time is a new event; same submission dedupes.
  assert.notEqual(
    push.paymentProofDedupeKey('o9', 'submitted', NOW),
    push.paymentProofDedupeKey('o9', 'submitted', NOW + 60000));
  assert.equal(
    push.paymentProofDedupeKey('o9', 'submitted', NOW),
    push.paymentProofDedupeKey('o9', 'submitted', NOW));
  const core = read('functions/_pushCore.js');
  assert.match(core, /new Set\(\['pharmacy_owner', 'pharmacy_manager'\]\)/);
  const flow = read('functions/_orderFlowCore.js');
  assert.match(flow, /notifyPharmacyPaymentProofInBackground/);
  assert.match(flow, /patientPaymentProofNotification/);
});
