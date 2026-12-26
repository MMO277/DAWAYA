// Staging-only track (2026-12-26): pharmacy-system linking (SSRF +
// mock adapter), Push registration/send fail-closed, Rx storage
// rules/client gate. Production must stay inert: every handler
// answers 503 FEATURE_NOT_ENABLED on dawaya-343f8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import {
  stagingGate, validateLinkingUrl, isPublicIpLiteral, resolveHostPublic,
  mockAdapterHealth, checkHealthContract, validateInventoryDryRun,
  validatePushRegistration, pushSendGate, buildFcmMessage,
  validateRxUploadMeta, sha256Hex, timingSafeEqualHex,
  handleLinkingTestConnection, handleLinkingInventoryDryRun,
  handlePushSubscribe, handlePushSendTest,
} from '../functions/_linkingPushCore.js';
import { encodeFields, resetRateLimitsForTests } from '../functions/_orderFlowCore.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const stagingEnv = (extra = {}) => ({
  FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
  DAWAYA_STAGING_FEATURES: 'linking-push-storage-barcode',
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
    client_email: 'svc@dawaya-staging-962ea.iam.gserviceaccount.com',
    private_key: PEM, project_id: 'dawaya-staging-962ea',
  }),
  ...extra,
});
const req = (path, { method = 'POST', headers = {}, body } = {}) =>
  new Request(`https://dawaya-staging.pages.dev${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const asUser = (uid) => async () => ({ uid, email: '', emailVerified: true });

/** Fake fetch: OAuth token, Firestore docs, DoH, FCM. */
function fakeFetch({ docs = {}, doh = {}, fcmStatus = 200, queryRows = [] } = {}) {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, method: opts.method || 'GET', body: opts.body });
    if (u.startsWith('https://oauth2.googleapis.com/token')) {
      return Response.json({ access_token: 'test-token', expires_in: 3600 });
    }
    if (u.startsWith('https://cloudflare-dns.com/dns-query')) {
      const name = new URL(u).searchParams.get('name');
      const type = new URL(u).searchParams.get('type');
      const answers = (doh[name] || []).filter((a) => a.type === (type === 'A' ? 1 : 28));
      return Response.json({ Answer: answers });
    }
    if (u.startsWith('https://fcm.googleapis.com/')) {
      return new Response(JSON.stringify(fcmStatus === 200 ? { name: 'x' } : { error: {} }),
        { status: fcmStatus, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.includes(':runQuery')) {
      return Response.json(queryRows.map((r) => ({
        document: { name: `projects/p/databases/(default)/documents/pushSubscriptions/${r.id}`,
          fields: encodeFields(r.fields) },
      })));
    }
    const docPath = u.split('/documents/')[1]?.split('?')[0];
    if ((opts.method || 'GET') === 'GET') {
      const fields = docs[decodeURIComponent(docPath || '')];
      if (!fields) return new Response('{}', { status: 404 });
      return Response.json({ fields: encodeFields(fields), updateTime: '2026-12-26T00:00:00Z' });
    }
    return Response.json({ fields: {} });
  };
  fetchFn.calls = calls;
  return fetchFn;
}

/* ---------- staging gate ---------- */

test('gate: only staging project + explicit flag opens', () => {
  assert.equal(stagingGate(stagingEnv()).ok, true);
  assert.equal(stagingGate({ ...stagingEnv(), FIREBASE_PROJECT_ID: 'dawaya-343f8' }).ok, false);
  assert.equal(stagingGate({ ...stagingEnv(), DAWAYA_STAGING_FEATURES: '' }).ok, false);
  assert.equal(stagingGate({}).ok, false);
});

test('production: every handler is 503 before auth/body', async () => {
  const env = { ...stagingEnv(), FIREBASE_PROJECT_ID: 'dawaya-343f8' };
  for (const [handler, path] of [
    [handleLinkingTestConnection, '/api/pharmacy/linking/test-connection'],
    [handleLinkingInventoryDryRun, '/api/pharmacy/linking/inventory-dry-run'],
    [handlePushSubscribe, '/api/push/subscribe'],
    [handlePushSendTest, '/api/push/send-test'],
  ]) {
    const resp = await handler({ request: req(path, { body: {} }), env }, fakeFetch(), asUser('u1'));
    assert.equal(resp.status, 503, path);
    assert.equal((await resp.json()).error, 'FEATURE_NOT_ENABLED', path);
  }
});

test('staging unauthenticated: 401 on token endpoints and api-key endpoint', async () => {
  resetRateLimitsForTests();
  const env = stagingEnv();
  for (const [handler, path] of [
    [handleLinkingTestConnection, '/api/pharmacy/linking/test-connection'],
    [handlePushSubscribe, '/api/push/subscribe'],
    [handlePushSendTest, '/api/push/send-test'],
    [handleLinkingInventoryDryRun, '/api/pharmacy/linking/inventory-dry-run'],
  ]) {
    const resp = await handler({ request: req(path, { body: {} }), env }, fakeFetch(), asUser('u1'));
    assert.equal(resp.status, 401, path);
  }
});

/* ---------- SSRF validation ---------- */

test('linking URL: https public only, no credentials/ports/private hosts', () => {
  assert.equal(validateLinkingUrl('https://pharmacy.example.com/api').ok, true);
  assert.equal(validateLinkingUrl('https://8.8.8.8/api').ok, true);
  for (const bad of [
    'http://pharmacy.example.com/api',
    'https://user:pass@pharmacy.example.com/api',
    'https://pharmacy.example.com:8443/api',
    'https://pharmacy.example.com/api#frag',
    'https://localhost/api', 'https://foo.localhost/api',
    'https://printer.local/api', 'https://db.internal/api',
    'https://127.0.0.1/api', 'https://10.0.0.5/api',
    'https://172.16.0.1/api', 'https://192.168.1.1/api',
    'https://169.254.169.254/latest/meta-data/',
    'https://100.100.100.200/api',
    'https://[::1]/api', 'https://[fe80::1]/api',
    'https://[fd00:ec2::254]/api', 'https://[::ffff:127.0.0.1]/api',
    'https://0177.0.0.1/api', 'https://2130706433/api',
    'https://intranet/api', 'javascript:alert(1)', '',
  ]) {
    assert.equal(validateLinkingUrl(bad).ok, false, bad);
  }
});

test('IP literal classification covers metadata and mapped addresses', () => {
  assert.equal(isPublicIpLiteral('169.254.169.254'), false);
  assert.equal(isPublicIpLiteral('8.8.4.4'), true);
  assert.equal(isPublicIpLiteral('::ffff:8.8.8.8'), true);
  assert.equal(isPublicIpLiteral('::ffff:10.0.0.1'), false);
  assert.equal(isPublicIpLiteral('2606:4700:4700::1111'), true);
  assert.equal(isPublicIpLiteral('example.com'), null);
});

test('DNS: every answer must be public, CNAME to private is refused', async () => {
  const pub = fakeFetch({ doh: { 'pharmacy.example.com': [{ type: 1, data: '93.184.216.34' }] } });
  assert.equal((await resolveHostPublic('pharmacy.example.com', pub)).ok, true);
  const mixed = fakeFetch({ doh: { 'pharmacy.example.com': [
    { type: 1, data: '93.184.216.34' }, { type: 1, data: '10.0.0.9' }] } });
  assert.equal((await resolveHostPublic('pharmacy.example.com', mixed)).ok, false);
  const rebinding = fakeFetch({ doh: { 'pharmacy.example.com': [{ type: 1, data: '169.254.169.254' }] } });
  assert.equal((await resolveHostPublic('pharmacy.example.com', rebinding)).code, 'DNS_PRIVATE_ADDRESS');
  const none = fakeFetch({ doh: {} });
  assert.equal((await resolveHostPublic('pharmacy.example.com', none)).code, 'DNS_NO_ADDRESS');
});

/* ---------- linking handlers ---------- */

const ownerDocs = (linking) => ({
  'roles/owner1': { role: 'pharmacy_owner', pharmacyId: 'ph1', active: true },
  'commercePharmacies/ph1': { ownerUid: 'owner1' },
  'commercePharmacyLinkingPrivate/ph1': { pharmacyId: 'ph1', linking },
});
const publicDoh = { 'pharmacy.example.com': [{ type: 1, data: '93.184.216.34' }] };

test('linking test: owner + public config -> mock contract, never linked', async () => {
  resetRateLimitsForTests();
  const fetchFn = fakeFetch({
    docs: ownerDocs({ method: 'api', apiBaseUrl: 'https://pharmacy.example.com/api' }),
    doh: publicDoh,
  });
  const resp = await handleLinkingTestConnection(
    { request: req('/api/pharmacy/linking/test-connection',
        { headers: { Authorization: 'Bearer t' }, body: { pharmacyId: 'ph1' } }),
      env: stagingEnv() }, fetchFn, asUser('owner1'));
  assert.equal(resp.status, 200);
  const body = await resp.json();
  assert.equal(body.linked, false);
  assert.equal(body.status, 'mock_contract_ok_not_linked');
  assert.equal(body.contractOk, true);
  // The pharmacy URL itself was never fetched (no live egress).
  assert.ok(!fetchFn.calls.some((c) => c.url.includes('pharmacy.example.com/api')));
});

test('linking test: platform admin alone and other pharmacy owner are 403', async () => {
  resetRateLimitsForTests();
  const docs = { ...ownerDocs({ method: 'api', apiBaseUrl: 'https://pharmacy.example.com/api' }),
    'roles/admin1': { role: 'owner', active: true },
    'roles/owner2': { role: 'pharmacy_owner', pharmacyId: 'ph2', active: true } };
  for (const uid of ['admin1', 'owner2']) {
    const resp = await handleLinkingTestConnection(
      { request: req('/api/pharmacy/linking/test-connection',
          { headers: { Authorization: 'Bearer t' }, body: { pharmacyId: 'ph1' } }),
        env: stagingEnv() }, fakeFetch({ docs, doh: publicDoh }), asUser(uid));
    assert.equal(resp.status, 403, uid);
  }
});

test('linking test: private stored URL and missing config fail closed', async () => {
  resetRateLimitsForTests();
  const priv = await handleLinkingTestConnection(
    { request: req('/x', { headers: { Authorization: 'Bearer t' }, body: { pharmacyId: 'ph1' } }),
      env: stagingEnv() },
    fakeFetch({ docs: ownerDocs({ method: 'api', apiBaseUrl: 'https://169.254.169.254/' }) }),
    asUser('owner1'));
  assert.equal(priv.status, 422);
  const missing = await handleLinkingTestConnection(
    { request: req('/x', { headers: { Authorization: 'Bearer t' }, body: { pharmacyId: 'ph1' } }),
      env: stagingEnv() },
    fakeFetch({ docs: ownerDocs({ method: 'manual' }) }), asUser('owner1'));
  assert.equal(missing.status, 409);
  assert.equal((await missing.json()).error, 'LINKING_NOT_CONFIGURED');
});

test('mock adapter contract shape is the documented health contract', () => {
  const mock = mockAdapterHealth();
  assert.equal(mock.linked, false);
  assert.equal(checkHealthContract(200, mock.simulatedResponse.body), true);
  assert.equal(checkHealthContract(200, { ok: true }), false);
  assert.equal(checkHealthContract(500, mock.simulatedResponse.body), false);
});

test('inventory dry-run: api key hash auth, validates, applies nothing', async () => {
  resetRateLimitsForTests();
  const keyHash = await sha256Hex('pharmacy-secret-key');
  const docs = ownerDocs({ method: 'api', keyHash, keyLast4: '-key' });
  const good = await handleLinkingInventoryDryRun(
    { request: req('/x', { headers: {
        'X-Dawaya-Pharmacy-Id': 'ph1', 'X-Dawaya-Api-Key': 'pharmacy-secret-key' },
        body: { items: [{ medId: 'eg-1', price: 50, qty: 3, rxOnly: true }] } }),
      env: stagingEnv() }, fakeFetch({ docs }), asUser('nobody'));
  assert.equal(good.status, 200);
  const body = await good.json();
  assert.equal(body.applied, false);
  assert.equal(body.items, 1);
  const wrong = await handleLinkingInventoryDryRun(
    { request: req('/x', { headers: {
        'X-Dawaya-Pharmacy-Id': 'ph1', 'X-Dawaya-Api-Key': 'wrong-key' },
        body: { items: [{ medId: 'eg-1', price: 50, qty: 3 }] } }),
      env: stagingEnv() }, fakeFetch({ docs }), asUser('nobody'));
  assert.equal(wrong.status, 401);
  assert.ok(timingSafeEqualHex(keyHash, keyHash));
  assert.ok(!timingSafeEqualHex(keyHash, await sha256Hex('other')));
});

test('inventory payload validation rejects abuse shapes', () => {
  assert.equal(validateInventoryDryRun({ items: [{ medId: 'eg-1', price: 1, qty: 1 }] }).ok, true);
  for (const bad of [
    {}, { items: [] },
    { items: [{ price: 1, qty: 1 }] },
    { items: [{ medId: 'eg-1', price: -1, qty: 1 }] },
    { items: [{ medId: 'eg-1', price: 1, qty: 1.5 }] },
    { items: [{ medId: 'eg-1', price: 1, qty: 1 }, { medId: 'eg-1', price: 2, qty: 2 }] },
    { items: Array.from({ length: 501 }, (_, i) => ({ medId: `eg-${i}`, price: 1, qty: 1 })) },
  ]) assert.equal(validateInventoryDryRun(bad).ok, false, JSON.stringify(bad).slice(0, 60));
});

/* ---------- push ---------- */

test('push registration validation: fcm token and known push hosts only', () => {
  assert.equal(validatePushRegistration({ kind: 'fcm', token: 'a'.repeat(140) }).ok, true);
  assert.equal(validatePushRegistration({ kind: 'fcm', token: 'short' }).ok, false);
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) } };
  assert.equal(validatePushRegistration({ kind: 'webpush', subscription: sub }).ok, true);
  const evil = { ...sub, endpoint: 'https://evil.example.com/fcm/send/abc' };
  assert.equal(validatePushRegistration({ kind: 'webpush', subscription: evil }).ok, false);
});

test('push send gate: no devices 409, webpush without VAPID 503, never fake', () => {
  assert.equal(pushSendGate(stagingEnv(), []).code, 'NO_DEVICES_REGISTERED');
  const webpush = [{ kind: 'webpush', endpoint: 'https://fcm.googleapis.com/x' }];
  assert.deepEqual(
    (({ code, status }) => ({ code, status }))(pushSendGate(stagingEnv(), webpush)),
    { code: 'PUSH_NOT_CONFIGURED', status: 503 });
  const withVapid = stagingEnv({ VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'q', VAPID_SUBJECT: 'mailto:a@b.c' });
  assert.equal(pushSendGate(withVapid, webpush).code, 'PUSH_WEBPUSH_SENDER_PENDING');
  const fcm = [{ kind: 'fcm', fcmToken: 'a'.repeat(140) }];
  assert.equal(pushSendGate(stagingEnv(), fcm).ok, true);
  assert.equal(pushSendGate({ ...stagingEnv(), FIREBASE_SERVICE_ACCOUNT_JSON: '' }, fcm).code,
    'PUSH_NOT_CONFIGURED');
});

test('push subscribe stores server-only record for the caller uid', async () => {
  resetRateLimitsForTests();
  const fetchFn = fakeFetch();
  const resp = await handlePushSubscribe(
    { request: req('/api/push/subscribe', { headers: { Authorization: 'Bearer t' },
        body: { kind: 'fcm', token: 'a'.repeat(140) } }), env: stagingEnv() },
    fetchFn, asUser('patient1'));
  assert.equal(resp.status, 200);
  const patch = fetchFn.calls.find((c) => c.method === 'PATCH');
  assert.ok(patch.url.includes('/documents/pushSubscriptions/patient1_'));
  assert.ok(!JSON.stringify(await resp.clone().json()).includes('a'.repeat(140)));
});

test('push send-test: FCM accept is sent, provider reject is 502 not fake success', async () => {
  resetRateLimitsForTests();
  const rows = [{ id: 'patient1_x', fields: { uid: 'patient1', kind: 'fcm', fcmToken: 'a'.repeat(140), disabled: false } }];
  const ok = await handlePushSendTest(
    { request: req('/api/push/send-test', { headers: { Authorization: 'Bearer t' }, body: {} }),
      env: stagingEnv() }, fakeFetch({ queryRows: rows }), asUser('patient1'));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).sent, 1);
  resetRateLimitsForTests();
  const bad = await handlePushSendTest(
    { request: req('/api/push/send-test', { headers: { Authorization: 'Bearer t' }, body: {} }),
      env: stagingEnv() }, fakeFetch({ queryRows: rows, fcmStatus: 404 }), asUser('patient1'));
  assert.equal(bad.status, 502);
  // Payload carries no private content.
  const msg = JSON.stringify(buildFcmMessage('tok'));
  assert.ok(!/chat|rx|order|prescription/i.test(msg.replace('staging_test', '')));
});

test('push send-test with no devices is a clear 409', async () => {
  resetRateLimitsForTests();
  const resp = await handlePushSendTest(
    { request: req('/api/push/send-test', { headers: { Authorization: 'Bearer t' }, body: {} }),
      env: stagingEnv() }, fakeFetch(), asUser('patient1'));
  assert.equal(resp.status, 409);
});

/* ---------- storage ---------- */

test('rx upload metadata contract: type/size/expiry bounded', () => {
  const now = 1_800_000_000_000;
  const good = { pharmacyId: 'ph1', patientUid: 'u1', contentType: 'image/jpeg',
    size: 1024, expiresAt: now + 3600_000 };
  assert.equal(validateRxUploadMeta(good, now).ok, true);
  assert.equal(validateRxUploadMeta({ ...good, contentType: 'application/pdf' }, now).ok, false);
  assert.equal(validateRxUploadMeta({ ...good, size: 99 * 1024 * 1024 }, now).ok, false);
  assert.equal(validateRxUploadMeta({ ...good, expiresAt: now + 72 * 3600_000 }, now).ok, false);
});

test('storage.rules: rx_private is patient + assigned pharmacy, admin denied, immutable', () => {
  const rules = read('storage.rules');
  const rx = rules.slice(rules.indexOf('match /rx_private/'));
  assert.ok(rx.includes('isOwner(patientUid) || isPharmacyClinicalStaff(pharmacyId)'));
  assert.ok(!rx.slice(0, rx.indexOf('match /{allPaths')).includes('isSystemAdmin'));
  assert.ok(rx.includes('allow update: if false'));
  assert.ok(rx.includes('4 * 1024 * 1024'));
  assert.ok(rx.includes("image/(jpeg|png|webp)"));
  assert.ok(read('firebase.json').includes('"storage"'));
});

test('firestore.rules: pushSubscriptions are server-only for everyone', () => {
  const rules = read('firestore.rules');
  const block = rules.slice(rules.indexOf('match /pushSubscriptions/'));
  assert.ok(block.slice(0, 200).includes('allow read, write: if false;'));
});

test('staging clients fail closed outside staging and are not wired into UI', () => {
  for (const file of ['rxStorageStaging.ts', 'pushStaging.ts']) {
    const src = read(file);
    assert.ok(src.includes("appEnv === 'staging'"), file);
    assert.ok(src.includes('dawaya-staging-962ea'), file);
  }
  // No production UI imports them in this track (no visual change).
  for (const ui of ['App.tsx', 'AccountPage.tsx']) {
    assert.ok(!read(ui).includes('rxStorageStaging'), ui);
    assert.ok(!read(ui).includes('pushStaging'), ui);
  }
});
