// iPhone/standard Web Push (2026-12-28): RFC 8291 encryption vector,
// RFC 8292 VAPID, endpoint allowlist (anti-SSRF), private subscription
// registration, FCM + Web Push side-by-side send with dead-device prune,
// generic medicine-time reminders, iPhone download guidance, SW v90.
// No real iPhone claim: everything here is mocked/unit-level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  encryptWebPushPayload, createVapidJwt, sendWebPush,
  validateWebPushSubscription, isAllowedPushEndpoint,
  bytesToBase64Url, base64UrlToBytes,
} from '../functions/_webPushCore.js';
import {
  validateRegisterBody, validateReminderSyncBody, planMedicineReminderTimes,
  zonedLocalTimeToEpoch, medicineReminderDedupeKey, selectEntriesForSend,
  buildWebPushPayload, handlePushRegister, handlePushReminderSync,
  handlePushSweep, sendPushToUser, MEDICINE_PUSH_COPY,
} from '../functions/_pushCore.js';
import {
  encodeFields, decodeFields, resetCapacityCachesForTests,
} from '../functions/_orderFlowCore.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');

/* ---------------- RFC 8291 vector ---------------- */

test('RFC 8291 section 5: encrypted body matches the published vector exactly', async () => {
  const subscription = {
    endpoint: 'https://web.push.apple.com/push/example',
    keys: {
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    },
  };
  const body = await encryptWebPushPayload(
    subscription,
    'When I grow up, I want to be a watermelon',
    {
      salt: 'DGv6ra1nlYgDCS1FRnbzlw',
      ephemeral: {
        privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
        publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
      },
    },
  );
  assert.equal(body.length, 144);
  assert.equal(
    bytesToBase64Url(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml'
    + 'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT'
    + 'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

/* ---------------- validation / SSRF ---------------- */

const VALID_KEYS = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};

test('endpoint allowlist: Apple/FCM/Mozilla/Windows only, https, no tricks', () => {
  for (const ok of [
    'https://web.push.apple.com/abc123',
    'https://fcm.googleapis.com/fcm/send/abc:APA91b',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://db5p.notify.windows.com/?token=abc',
  ]) assert.equal(isAllowedPushEndpoint(ok), true, ok);
  for (const bad of [
    'http://web.push.apple.com/abc', // not https
    'https://web.push.apple.com.evil.example/abc', // suffix trick
    'https://evilweb.push.apple.com@evil.example/abc', // credentials
    'https://web.push.apple.com:8443/abc', // non-443 port
    'https://169.254.169.254/latest/meta-data', // cloud metadata
    'https://localhost:443/abc',
    'https://example.com/push',
    'not a url',
    '',
  ]) assert.equal(isAllowedPushEndpoint(bad), false, bad);
});

test('subscription validation: key shapes bounded, register body strict', () => {
  const sub = { endpoint: 'https://web.push.apple.com/abc', keys: VALID_KEYS };
  assert.deepEqual(validateWebPushSubscription(sub), sub);
  assert.equal(validateWebPushSubscription({ ...sub, keys: { ...VALID_KEYS, auth: 'AA' } }), null);
  assert.equal(validateWebPushSubscription({
    ...sub, keys: { ...VALID_KEYS, p256dh: bytesToBase64Url(new Uint8Array(65)) },
  }), null, 'p256dh must start 0x04');
  assert.equal(validateWebPushSubscription({
    endpoint: 'https://evil.example/push', keys: VALID_KEYS,
  }), null);

  const body = { subscription: sub, platform: 'ios', app: 'patient', deviceId: 'dev-1' };
  assert.equal(validateRegisterBody(body).kind, 'webpush');
  assert.equal(validateRegisterBody({ ...body, platform: 'android' }), null);
  assert.equal(validateRegisterBody({ ...body, app: 'pharmacy' }), null,
    'pharmacy subscription must name its pharmacy');
  const pharmacyBody = validateRegisterBody({
    subscription: sub, platform: 'web', app: 'pharmacy', pharmacyId: 'ph-1',
  });
  assert.equal(pharmacyBody.kind, 'webpush');
  assert.equal(pharmacyBody.app, 'pharmacy');
  assert.equal(pharmacyBody.pharmacyId, 'ph-1');
  assert.equal(validateRegisterBody({ ...body, pharmacyId: 'ph-1' }), null,
    'patient subscription cannot bind a pharmacy');
  assert.equal(validateRegisterBody({ ...body, uid: 'someone-else' }), null);
  assert.equal(validateRegisterBody({
    ...body, subscription: { ...sub, extra: 1 },
  }), null);
  assert.equal(validateRegisterBody({
    subscription: { endpoint: 'https://169.254.169.254/x', keys: VALID_KEYS },
    platform: 'ios', app: 'patient',
  }), null, 'SSRF endpoint never registers');
});

/* ---------------- VAPID + send (mocked push service) ---------------- */

async function makeVapidEnv() {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return {
    pair,
    env: {
      WEB_PUSH_VAPID_PUBLIC_KEY: b64u(publicRaw),
      WEB_PUSH_VAPID_PRIVATE_KEY: jwk.d,
      WEB_PUSH_VAPID_SUBJECT: 'mailto:support@dawaya.online',
    },
  };
}

async function makeSubscription() {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'],
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    pair,
    auth,
    subscription: {
      endpoint: 'https://web.push.apple.com/device-token-1',
      keys: { p256dh: b64u(publicRaw), auth: b64u(auth) },
    },
  };
}

/** Decrypt an aes128gcm body the way the receiving browser would. */
async function decryptWebPush(body, uaPrivateKey, authSecret) {
  const salt = body.slice(0, 16);
  const asPublic = body.slice(21, 86);
  const ciphertext = body.slice(86);
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey(
    'raw',
    await crypto.subtle.importKey('jwk',
      await crypto.subtle.exportKey('jwk', uaPrivateKey),
      { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
      .then(async (priv) => {
        const j = await crypto.subtle.exportKey('jwk', priv);
        return crypto.subtle.importKey('jwk',
          { kty: 'EC', crv: 'P-256', x: j.x, y: j.y },
          { name: 'ECDH', namedCurve: 'P-256' }, true, []);
      }),
  ));
  const asKey = await crypto.subtle.importKey(
    'raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [],
  );
  const secret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: asKey }, uaPrivateKey, 256,
  ));
  const hkdf = async (ikm, hkdfSalt, info, length) => {
    const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: hkdfSalt, info }, key, length * 8,
    ));
  };
  const keyInfo = new Uint8Array([
    ...new TextEncoder().encode('WebPush: info\0'), ...uaPublic, ...asPublic,
  ]);
  const ikm = await hkdf(secret, authSecret, keyInfo, 32);
  const cek = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: nonce, tagLength: 128 }, aes, ciphertext,
  ));
  assert.equal(plain[plain.length - 1], 0x02, 'final-record delimiter');
  return new TextDecoder().decode(plain.slice(0, -1));
}

test('VAPID JWT verifies, carries aud/exp/sub; send decrypts to the payload', async () => {
  const { pair, env } = await makeVapidEnv();
  const { pair: uaPair, auth, subscription } = await makeSubscription();
  const now = 1_800_000_000_000;
  const jwt = await createVapidJwt(env, subscription.endpoint, now);
  const [head, claims, signature] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(head, 'base64url').toString()),
    { typ: 'JWT', alg: 'ES256' });
  const claimData = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.equal(claimData.aud, 'https://web.push.apple.com');
  assert.equal(claimData.sub, 'mailto:support@dawaya.online');
  assert.ok(claimData.exp > now / 1000 && claimData.exp <= now / 1000 + 24 * 3600);
  const verified = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey,
    base64UrlToBytes(signature), new TextEncoder().encode(`${head}.${claims}`),
  );
  assert.equal(verified, true);

  let seen = null;
  const payload = buildWebPushPayload({
    title: 'طلبك اتقبل واتجهّز', body: 'جاهز', path: '/orders',
    tag: 'dawaya-order-o1', kind: 'order-status', orderId: 'o1',
  });
  const result = await sendWebPush({
    env, subscription, payload, topic: 'dawaya-order-o1', now,
    fetchFn: async (url, opts) => {
      seen = { url, opts };
      return { ok: true, status: 201 };
    },
  });
  assert.deepEqual(result, { ok: true, status: 201, dead: false });
  assert.equal(seen.url, subscription.endpoint);
  assert.equal(seen.opts.redirect, 'manual', 'redirects never followed');
  assert.equal(seen.opts.headers['Content-Encoding'], 'aes128gcm');
  assert.match(seen.opts.headers.Authorization, /^vapid t=.+, k=.+$/);
  assert.equal(seen.opts.headers.Topic, 'dawaya-order-o1');
  const decrypted = await decryptWebPush(
    new Uint8Array(seen.opts.body), uaPair.privateKey, auth,
  );
  assert.deepEqual(JSON.parse(decrypted), JSON.parse(payload));

  // Dead subscription statuses are reported for pruning; 5xx is not dead.
  for (const [status, dead] of [[404, true], [410, true], [500, false], [429, false]]) {
    const r = await sendWebPush({
      env, subscription, payload, fetchFn: async () => ({ ok: false, status }),
    });
    assert.equal(r.dead, dead, String(status));
  }
  // An SSRF endpoint is refused before any fetch happens.
  await assert.rejects(() => sendWebPush({
    env,
    subscription: { endpoint: 'https://169.254.169.254/x', keys: VALID_KEYS },
    payload,
    fetchFn: async () => { throw new Error('must not fetch'); },
  }));
});

/* ---------------- medicine reminder planning ---------------- */

test('reminder planner: timezone conversion, active/upcoming only, generic', () => {
  // Cairo in January is UTC+2: 08:00 local = 06:00Z.
  assert.equal(
    zonedLocalTimeToEpoch('2027-01-15T08:00:00', 'Africa/Cairo'),
    Date.UTC(2027, 0, 15, 6, 0, 0),
  );
  assert.equal(zonedLocalTimeToEpoch('2027-02-31T08:00:00', 'Africa/Cairo'), null);
  assert.equal(zonedLocalTimeToEpoch('2027-01-15T08:00:00', 'Not/AZone'), null);
  assert.deepEqual(validateReminderSyncBody({ timeZone: 'Africa/Cairo' }),
    { timeZone: 'Africa/Cairo' });
  assert.equal(validateReminderSyncBody({ timeZone: 'Africa/Cairo', uid: 'x' }), null);
  assert.equal(validateReminderSyncBody({ timeZone: 'evil' }), null);

  const now = Date.UTC(2027, 0, 15, 0, 0, 0);
  const schedules = [
    {
      medicineName: 'SecretMed', trackingStatus: 'active',
      doses: [
        { scheduledTime: '2027-01-15T08:00:00', status: 'upcoming' },
        { scheduledTime: '2027-01-15T08:00:00', status: 'upcoming' }, // same minute
        { scheduledTime: '2027-01-15T20:00:00', status: 'taken' },
        { scheduledTime: '2027-03-01T08:00:00', status: 'upcoming' }, // beyond horizon
      ],
    },
    {
      medicineName: 'PausedMed', trackingStatus: 'paused',
      doses: [{ scheduledTime: '2027-01-15T09:00:00', status: 'upcoming' }],
    },
  ];
  const times = planMedicineReminderTimes(schedules, 'Africa/Cairo', now);
  assert.deepEqual(times, [Date.UTC(2027, 0, 15, 6, 0, 0)]);
  assert.ok(!JSON.stringify(times).includes('SecretMed'));
  assert.equal(medicineReminderDedupeKey(times[0]), `dose:${times[0]}`);
  assert.ok(!MEDICINE_PUSH_COPY.title.includes('SecretMed'));
});

test('send selection: same-device FCM-web yields to standard Web Push', () => {
  const entries = [
    ['a', { token: 't'.repeat(30), platform: 'android', deviceId: 'phone-1' }],
    ['b', { token: 't'.repeat(30), platform: 'web', deviceId: 'browser-1' }],
    ['c', { kind: 'webpush', platform: 'ios', deviceId: 'browser-1', subscription: {} }],
    ['d', { token: 't'.repeat(30), platform: 'web', deviceId: 'browser-2' }],
  ];
  assert.deepEqual(
    selectEntriesForSend(entries, {}).map(([h]) => h), ['a', 'c', 'd'],
  );
  assert.deepEqual(
    selectEntriesForSend(entries, { channels: ['webpush'] }).map(([h]) => h), ['c'],
    'medicine reminders never double the Android native alarm',
  );
});

/* ---------------- handler harness (fake Firestore) ---------------- */

async function makeHarness() {
  // Each harness mints its own RSA keys under the same kid; drop the
  // JWKS/token caches so verification uses this harness's keys.
  resetCapacityCachesForTests();
  const rsa = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', rsa.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', rsa.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;
  const { env: vapidEnv } = await makeVapidEnv();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem, project_id: 'dawaya-staging-962ea',
    }),
    RETENTION_CLEANUP_SECRET: 'x'.repeat(40),
    ...vapidEnv,
  };
  const docs = new Map(); // "collection/id" -> plain data
  const calls = { fcm: [], webPush: [] };
  let webPushStatus = 201;
  let fcmStatus = 200;

  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('securetoken@system'))
      return { ok: true, status: 200, json: async () => ({ keys: [{ kid: 'test-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (u.includes('oauth2.googleapis.com'))
      return { ok: true, status: 200, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (u.includes('fcm.googleapis.com')) {
      calls.fcm.push(JSON.parse(opts.body));
      return {
        ok: fcmStatus < 300, status: fcmStatus,
        json: async () => (fcmStatus < 300 ? {} : { error: { status: 'UNREGISTERED' } }),
      };
    }
    if (u.startsWith('https://web.push.apple.com/')) {
      calls.webPush.push({ url: u, opts });
      return { ok: webPushStatus < 300, status: webPushStatus, json: async () => ({}) };
    }
    if (u.endsWith(':runQuery')) {
      const { structuredQuery } = JSON.parse(opts.body);
      const collection = structuredQuery.from[0].collectionId;
      const filter = structuredQuery.where?.fieldFilter;
      let rows = [...docs.entries()]
        .filter(([path]) => path.startsWith(`${collection}/`))
        .map(([path, data]) => ({ id: path.slice(collection.length + 1), data }));
      if (filter) {
        const field = filter.field.fieldPath;
        const value = filter.value.stringValue
          ?? Number(filter.value.integerValue);
        rows = rows.filter((row) => {
          const v = row.data[field];
          if (filter.op === 'EQUAL') return v === value;
          if (filter.op === 'GREATER_THAN_OR_EQUAL') return v >= value;
          if (filter.op === 'LESS_THAN') return v < value;
          return true;
        });
      }
      const order = structuredQuery.orderBy?.[0];
      if (order) {
        const field = order.field.fieldPath;
        rows.sort((a, b) => (order.direction === 'DESCENDING'
          ? b.data[field] - a.data[field] : a.data[field] - b.data[field]));
      }
      rows = rows.slice(0, structuredQuery.limit || 100);
      return {
        ok: true, status: 200,
        json: async () => rows.map((row) => ({
          document: {
            name: `projects/p/databases/(default)/documents/${collection}/${row.id}`,
            fields: encodeFields(row.data),
          },
        })),
      };
    }
    if (u.endsWith(':commit')) {
      const { writes } = JSON.parse(opts.body);
      for (const write of writes) {
        if (write.delete) {
          docs.delete(write.delete.split('/documents/')[1]);
          continue;
        }
        const path = write.update.name.split('/documents/')[1];
        if (write.currentDocument?.exists === false && docs.has(path))
          return { ok: false, status: 409, json: async () => ({}) };
        docs.set(path, decodeFields(write.update.fields));
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const path = decodeURIComponent((u.split('/documents/')[1] || '').split('?')[0]);
    if ((opts.method || 'GET') === 'PATCH') {
      const fields = decodeFields(JSON.parse(opts.body).fields);
      docs.set(path, { ...(docs.get(path) || {}), ...fields });
      return { ok: true, status: 200, json: async () => ({}) };
    }
    if (docs.has(path)) {
      return {
        ok: true, status: 200,
        json: async () => ({
          name: `projects/p/databases/(default)/documents/${path}`,
          updateTime: 't1', fields: encodeFields(docs.get(path)),
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const signToken = async (uid) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid: 'test-kid', typ: 'JWT' })));
    const body = b64u(new TextEncoder().encode(JSON.stringify({
      sub: uid, aud: 'dawaya-staging-962ea',
      iss: 'https://securetoken.google.com/dawaya-staging-962ea',
      iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10,
    })));
    const sig = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5', rsa.privateKey, new TextEncoder().encode(`${head}.${body}`),
    );
    return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
  };

  const call = async (handler, uid, body) => {
    const request = new Request('https://dawaya-staging.pages.dev/api/push/register', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await signToken(uid)}`,
        'Content-Type': 'application/json', Origin: 'https://dawaya.online',
      },
      body: JSON.stringify(body),
    });
    const resp = await handler({ request, env }, fetchFn);
    return { status: resp.status, data: await resp.json() };
  };

  return {
    env, docs, calls, fetchFn, call,
    setWebPushStatus: (s) => { webPushStatus = s; },
    setFcmStatus: (s) => { fcmStatus = s; },
  };
}

test('register handler: stores iPhone subscription privately, supersedes FCM-web', async () => {
  const h = await makeHarness();
  const { subscription } = await makeSubscription();
  // Same browser previously had an FCM-web token.
  const fcm = await h.call(handlePushRegister, 'pat1', {
    token: 'f'.repeat(80), platform: 'web', app: 'patient', deviceId: 'browser-1',
  });
  assert.equal(fcm.status, 200);
  const reg = await h.call(handlePushRegister, 'pat1', {
    subscription, platform: 'ios', app: 'patient', deviceId: 'browser-1',
  });
  assert.equal(reg.status, 200);
  const stored = h.docs.get('pushDevices/pat1');
  const entries = Object.values(stored.tokens);
  assert.equal(entries.length, 1, 'FCM-web entry superseded by standard subscription');
  assert.equal(entries[0].kind, 'webpush');
  assert.equal(entries[0].platform, 'ios');
  assert.equal(entries[0].subscription.endpoint, subscription.endpoint);

  // SSRF endpoint and off-curve key are refused, nothing stored.
  const evil = await h.call(handlePushRegister, 'pat1', {
    subscription: { endpoint: 'https://169.254.169.254/x', keys: VALID_KEYS },
    platform: 'ios', app: 'patient',
  });
  assert.equal(evil.status, 400);
  const offCurve = await h.call(handlePushRegister, 'pat1', {
    subscription: {
      endpoint: 'https://web.push.apple.com/x',
      keys: {
        p256dh: bytesToBase64Url(new Uint8Array([0x04, ...new Uint8Array(64).fill(7)])),
        auth: VALID_KEYS.auth,
      },
    },
    platform: 'ios', app: 'patient',
  });
  assert.equal(offCurve.status, 400);
  assert.equal(Object.keys(h.docs.get('pushDevices/pat1').tokens).length, 1);
});

test('sendPushToUser: FCM Android + Web Push together, dedupe, dead prune', async () => {
  const h = await makeHarness();
  const { subscription } = await makeSubscription();
  const now = Date.now();
  h.docs.set('pushDevices/pat1', {
    tokens: {
      android1: {
        token: 'a'.repeat(80), platform: 'android', app: 'patient', updatedAt: now,
      },
      iphone1: {
        kind: 'webpush', subscription, platform: 'ios', app: 'patient', updatedAt: now,
      },
    },
    updatedAt: now,
  });
  const notification = {
    title: 'طلبك اتقبل واتجهّز', body: 'جاهز', path: '/orders',
    tag: 'dawaya-order-o1', kind: 'order-status', orderId: 'o1',
  };
  const first = await sendPushToUser({
    env: h.env, uid: 'pat1', notification,
    dedupeKey: 'status:o1:ready', fetchFn: h.fetchFn, now,
  });
  assert.equal(first.sent, 2, 'Android FCM and iPhone Web Push both hear it');
  assert.equal(h.calls.fcm.length, 1);
  assert.equal(h.calls.webPush.length, 1);
  const again = await sendPushToUser({
    env: h.env, uid: 'pat1', notification,
    dedupeKey: 'status:o1:ready', fetchFn: h.fetchFn, now,
  });
  assert.equal(again.skipped, 'duplicate');
  assert.equal(h.calls.webPush.length, 1, 'no double push');

  // Expired iPhone subscription (410) and dead FCM token are pruned.
  h.setWebPushStatus(410);
  h.setFcmStatus(404);
  const pruned = await sendPushToUser({
    env: h.env, uid: 'pat1', notification,
    dedupeKey: 'status:o1:delivered', fetchFn: h.fetchFn, now,
  });
  assert.equal(pruned.pruned, 2);
  assert.deepEqual(h.docs.get('pushDevices/pat1').tokens, {});
});

test('reminder sync + sweep: index holds epochs only, generic push, cleanup', async () => {
  const h = await makeHarness();
  const { subscription } = await makeSubscription();
  await h.call(handlePushRegister, 'pat1', {
    subscription, platform: 'ios', app: 'patient', deviceId: 'iphone-1',
  });
  const dose = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const localIso = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Africa/Cairo', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(dose).replace(' ', 'T');
  h.docs.set('users/pat1', {
    schedules: [{
      medicineName: 'SecretMed', trackingStatus: 'active',
      doses: [{ scheduledTime: localIso, status: 'upcoming' }],
    }],
  });
  const sync = await h.call(handlePushReminderSync, 'pat1', { timeZone: 'Africa/Cairo' });
  assert.equal(sync.status, 200);
  assert.equal(sync.data.reminders, 1);
  const indexDocs = [...h.docs.entries()]
    .filter(([path]) => path.startsWith('pushReminderIndex/'));
  assert.equal(indexDocs.length, 1);
  assert.ok(!JSON.stringify(indexDocs).includes('SecretMed'),
    'medicine name never reaches the index');
  assert.deepEqual(
    Object.keys(indexDocs[0][1]).sort(), ['dueAt', 'expiresAt', 'uid', 'updatedAt'],
  );

  // Make it due inside the sweep window, plus one long-expired entry.
  const [indexPath, indexData] = indexDocs[0];
  h.docs.set(indexPath, { ...indexData, dueAt: Date.now() - 60 * 1000 });
  h.docs.set('pushReminderIndex/expired1', {
    uid: 'pat1', dueAt: Date.now() - 24 * 60 * 60 * 1000, updatedAt: 0, expiresAt: 0,
  });
  const request = new Request('https://dawaya-staging.pages.dev/api/maintenance/push-sweep', {
    method: 'POST',
    headers: { 'x-maintenance-secret': 'x'.repeat(40) },
  });
  const resp = await handlePushSweep({ request, env: h.env }, h.fetchFn);
  const data = await resp.json();
  assert.equal(resp.status, 200, JSON.stringify(data));
  assert.equal(data.medicinePlanned, 1);
  assert.equal(data.medicineSent, 1);
  assert.equal(data.remindersCleaned, 1);
  assert.equal(h.calls.webPush.length, 1);
  assert.equal(h.calls.fcm.length, 0, 'medicine push is web-push-only');
  assert.equal(
    [...h.docs.keys()].filter((p) => p.startsWith('pushReminderIndex/')).length, 0,
    'due + expired index entries cleaned up',
  );

  // Without a web-push device the sync is a no-op that clears the index.
  const h2 = await makeHarness();
  h2.docs.set('users/pat9', {
    schedules: [{
      medicineName: 'SecretMed', trackingStatus: 'active',
      doses: [{ scheduledTime: localIso, status: 'upcoming' }],
    }],
  });
  const skipped = await h2.call(handlePushReminderSync, 'pat9', { timeZone: 'Africa/Cairo' });
  assert.equal(skipped.data.skipped, 'no-web-push');
  assert.equal(skipped.data.reminders, 0);
});

/* ---------------- client / download / SW locks ---------------- */

test('client: user-gesture enable, iOS home-screen guidance, settings entry', () => {
  const reg = read('pushRegistration.ts');
  assert.ok(reg.includes('BIEcangyh2MThUaUHTgaqSxHrSAHfxSFP9q79zc9GbaozxE0Jk0m0wTfzhF3WjjnC1jDtzmI-zuvXzHKAsD5kEk'));
  assert.ok(reg.includes('pushManager.subscribe'));
  assert.ok(reg.includes('userVisibleOnly: true'));
  assert.ok(reg.includes("platform: isIosDevice() ? 'ios' : 'web'"));
  assert.ok(reg.includes("app: 'patient'"));
  assert.ok(reg.includes("'/api/push/reminders'"));
  assert.ok(reg.includes('requestPushToken'), 'Android FCM bridge kept');
  const settings = read('PushNotificationsSettings.tsx');
  assert.ok(settings.includes('فعّل التنبيهات'));
  assert.ok(settings.includes('إضافة إلى الشاشة الرئيسية'));
  assert.ok(settings.includes('16.4'));
  const account = read('AccountPage.tsx');
  assert.ok(account.includes('<PushNotificationsSettings'));
  const alerts = read('DawayaCommerceAlerts.tsx');
  assert.ok(alerts.includes('enableWebPushNotifications(user)'));
});

test('download page: iPhone section covers both apps, SW bumped to v90', () => {
  const page = read('DownloadPage.tsx');
  assert.ok(page.includes('عندك آيفون أو آيباد؟'));
  assert.ok(page.includes('dawaya.online لتطبيق دوايا'));
  assert.ok(page.includes('dawaya-pharmacy.pages.dev لتطبيق دوايا صيدليات'));
  assert.ok(page.includes('إضافة إلى الشاشة الرئيسية'));
  assert.ok(page.includes('16.4'));
  assert.ok(page.includes('حسابي'));
  const sw = read('public/sw.js');
  assert.ok(sw.includes('static-v90') && sw.includes('shell-v90'));
  assert.ok(sw.includes('__dawaya-reloaded-for-v90'));
  assert.ok(sw.includes("addEventListener('push'"));
  assert.ok(sw.includes("addEventListener('notificationclick'"));
  assert.ok(sw.includes("addEventListener('pushsubscriptionchange'"));
  assert.ok(sw.includes('safeNotificationPath'));
  // FCM-scoped worker remains for the web fallback.
  assert.ok(read('public/firebase-messaging-sw.js').includes("addEventListener('push'"));
  assert.ok(read('functions/[[path]].js').includes('ios-web-push-v90'));
  assert.ok(read('functions/api/push/reminders.js').includes('handlePushReminderSync'));
});
