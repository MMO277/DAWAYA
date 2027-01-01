import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  validateBroadcastBody, validateBroadcastOptInBody,
  countLivePatientDevices, BROADCAST_TEMPLATES, BROADCAST_MIN_INTERVAL_MS,
  BROADCAST_MAX_PER_WEEK, BROADCAST_WEEK_MS,
} from '../functions/_pushCore.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const good = {
  action: 'preview', title: 'رمضان كريم من دوايا 🌙',
  body: 'كل سنة وانت طيب.', path: '/', occasion: 'msg-test-2027',
};

test('broadcast validation: preview/test/send shapes', () => {
  assert.ok(validateBroadcastBody(good));
  assert.ok(validateBroadcastBody({ ...good, action: 'test' }));
  assert.equal(validateBroadcastBody({ ...good, action: 'send' }), null);
  assert.ok(validateBroadcastBody({ ...good, action: 'send', confirm: 'SEND' }));
  assert.equal(validateBroadcastBody({ ...good, action: 'blast' }), null);
  assert.equal(validateBroadcastBody({ ...good, occasion: 'Bad Id!' }), null);
  assert.equal(validateBroadcastBody({ ...good, path: 'https://evil.example' }), null);
  assert.equal(validateBroadcastBody({ ...good, path: '/orders' }), null);
  assert.equal(validateBroadcastBody({ ...good, body: 'زوروا www.example.com' }), null);
  assert.equal(validateBroadcastBody({ ...good, body: 'كلمنا 01012345678' }), null);
  assert.equal(validateBroadcastBody({ ...good, title: 'x'.repeat(61) }), null);
  assert.equal(validateBroadcastBody({ ...good, body: 'x'.repeat(181) }), null);
  assert.equal(validateBroadcastBody({ ...good, uid: 'someone' }), null);
});

test('opt-in validation is boolean-only, read allowed', () => {
  assert.deepEqual(validateBroadcastOptInBody({}), { optIn: undefined });
  assert.deepEqual(validateBroadcastOptInBody({ optIn: true }), { optIn: true });
  assert.equal(validateBroadcastOptInBody({ optIn: 'yes' }), null);
  assert.equal(validateBroadcastOptInBody({ uid: 'x', optIn: true }), null);
});

test('audience counts live patient devices only, never pharmacy/old', () => {
  const now = Date.now();
  const data = { tokens: {
    a: { token: 'x'.repeat(30), platform: 'android', app: 'patient', updatedAt: now },
    b: { token: 'y'.repeat(30), platform: 'android', app: 'pharmacy', pharmacyId: 'p1', updatedAt: now },
    c: { token: 'z'.repeat(30), platform: 'web', app: 'patient', updatedAt: now - 200 * 864e5 },
    d: { token: 'short', platform: 'android', app: 'patient', updatedAt: now },
  } };
  assert.equal(countLivePatientDevices(data, now), 1);
  assert.equal(countLivePatientDevices(null, now), 0);
});

test('templates cover Ramadan/Eids/update, daily+weekly anti-spam caps', () => {
  assert.ok(BROADCAST_TEMPLATES.ramadan.title.includes('رمضان'));
  assert.ok(BROADCAST_TEMPLATES['eid-fitr'].title.includes('عيد فطر'));
  assert.ok(BROADCAST_TEMPLATES['eid-adha'].title.includes('عيد أضحى'));
  assert.ok(BROADCAST_TEMPLATES.update.title.includes('دوايا'));
  assert.equal(BROADCAST_MIN_INTERVAL_MS, 24 * 60 * 60 * 1000);
  assert.equal(BROADCAST_MAX_PER_WEEK, 3);
  assert.equal(BROADCAST_WEEK_MS, 7 * 24 * 60 * 60 * 1000);
});

test('server: opt-in-only audience, admin role, claim-once, audit', () => {
  const core = read('functions/_pushCore.js');
  assert.ok(core.includes("fieldPath: 'generalBroadcastOptIn'"));
  assert.ok(core.includes('BROADCAST_ADMIN_ROLES'));
  assert.ok(core.includes('currentDocument: { exists: false }'));
  assert.ok(core.includes('pushBroadcasts/${input.occasion}'));
  assert.ok(core.includes("dedupeKey: `broadcast:${input.occasion}`"));
  assert.ok(core.includes('TOO_SOON'));
  assert.ok(read('functions/api/admin/push-broadcast.js').includes('handlePushBroadcast'));
  assert.ok(read('functions/api/push/broadcast-optin.js').includes('handlePushBroadcastOptIn'));
});

test('client: separate default-off toggle + preview/test/send admin UI', () => {
  const settings = read('PushNotificationsSettings.tsx');
  assert.ok(settings.includes('إشعارات دوايا العامة'));
  assert.ok(!settings.includes('إشعارات التهنئة والمناسبات'));
  assert.ok(settings.includes('getBroadcastOptIn'));
  assert.ok(settings.includes('setBroadcastOptIn'));
  const admin = read('AdminPushBroadcast.tsx');
  assert.ok(admin.includes('معاينة العدد'));
  assert.ok(admin.includes('جرّب على موبايلي'));
  assert.ok(admin.includes('ابعت للموافقين'));
  assert.ok(admin.includes('إشعارات دوايا العامة'));
  assert.ok(admin.includes('رسالة حرة'));
  assert.ok(admin.includes('يفتح صفحة'));
  assert.ok(!admin.includes('معرّف المناسبة'));
  assert.ok(admin.includes('disabled={Boolean(busy) || !preview}'));
  const dash = read('Dashboard.tsx');
  assert.ok(dash.includes('push_broadcast'));
  assert.ok(dash.includes('AdminPushBroadcast'));
});
