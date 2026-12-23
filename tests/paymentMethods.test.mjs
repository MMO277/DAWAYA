import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizePaymentMethods, enabledPaymentMethods, initialOrderPayment,
  orderPaymentOf, normalizeEgyptianMobile, normalizeInstapayId, referenceTail,
} from '../paymentMethods.ts';
import {
  planPaymentInstructions, planPaymentSent, planPaymentConfirm,
  validateEmptyBody, validatePaymentSentBody,
  handleOrderFlow, encodeFields, resetRateLimitsForTests,
} from '../functions/_orderFlowCore.js';
import {
  paymentInstructionsViaTrustedWorker, paymentSentViaTrustedWorker,
  paymentConfirmViaTrustedWorker,
} from '../trustedOrderAcceptClient.ts';

const now = 1700000000000;
const transferOrder = (over = {}) => ({
  id: 'o-pay', patientUid: 'pat1', pharmacyId: 'ph1', status: 'ready',
  total: 135, collectedCash: 135,
  payment: { method: 'vodafone_cash', status: 'awaiting_transfer' },
  ...over,
});
const privatePayment = {
  pharmacyId: 'ph1', vodafoneCashNumber: '01012345678',
  instapayId: 'pharmacy@instapay', accountName: 'صيدلية النور',
};

/* ---------- pure helpers ---------- */

test('legacy pharmacy defaults to cash only; flags normalize strictly', () => {
  assert.deepEqual(normalizePaymentMethods(null), { cash: true, vodafone_cash: false, instapay: false });
  assert.deepEqual(normalizePaymentMethods({ cash: false, vodafone_cash: true, instapay: 'yes' }),
    { cash: false, vodafone_cash: true, instapay: false });
  assert.deepEqual(enabledPaymentMethods({ cash: true, instapay: true }, true), ['cash', 'instapay']);
  // Platform cash switch kills cash only, never a pharmacy transfer method.
  assert.deepEqual(enabledPaymentMethods({ cash: true, vodafone_cash: true }, false), ['vodafone_cash']);
  assert.deepEqual(enabledPaymentMethods({ cash: false }, true), []);
});

test('initial payment + legacy order inference carry no identifier', () => {
  assert.deepEqual(initialOrderPayment('cash'), { method: 'cash', status: 'due_on_delivery' });
  assert.deepEqual(initialOrderPayment('instapay'), { method: 'instapay', status: 'awaiting_transfer' });
  assert.deepEqual(orderPaymentOf({}), { method: 'cash', status: 'due_on_delivery' });
  const forged = orderPaymentOf({ payment: { method: 'instapay', status: 'receipt_confirmed', identifier: '01012345678' } });
  assert.equal(forged.identifier, undefined);
});

test('identifier validation: Egyptian mobile + InstaPay id', () => {
  assert.equal(normalizeEgyptianMobile('+20 101 234 5678'), '01012345678');
  assert.equal(normalizeEgyptianMobile('00201112345678'), '01112345678');
  assert.equal(normalizeEgyptianMobile('01312345678'), '');
  assert.equal(normalizeEgyptianMobile('010123'), '');
  assert.equal(normalizeInstapayId('pharmacy@instapay'), 'pharmacy@instapay');
  assert.equal(normalizeInstapayId('01012345678'), '01012345678');
  assert.equal(normalizeInstapayId('https://evil.example/x'), '');
  assert.equal(normalizeInstapayId('a b'), '');
  assert.equal(referenceTail('TXN-123456789'), '456789');
});

/* ---------- planners ---------- */

test('instructions: only after acceptance, snapshot on first reveal, amount is final total', () => {
  assert.throws(
    () => planPaymentInstructions({ order: transferOrder({ status: 'pending' }), privatePayment, orderPaymentSnapshot: null, now }),
    (e) => e.code === 'PAYMENT_NOT_READY');
  assert.throws(
    () => planPaymentInstructions({ order: transferOrder({ status: 'awaiting_customer' }), privatePayment, orderPaymentSnapshot: null, now }),
    (e) => e.code === 'PAYMENT_NOT_READY');
  // Accepted status but provisional total is not a final price.
  assert.throws(
    () => planPaymentInstructions({ order: transferOrder({ totalsProvisional: true }), privatePayment, orderPaymentSnapshot: null, now }),
    (e) => e.code === 'PAYMENT_NOT_READY');
  const r = planPaymentInstructions({ order: transferOrder(), privatePayment, orderPaymentSnapshot: null, now });
  assert.equal(r.response.identifier, '01012345678');
  assert.equal(r.response.accountName, 'صيدلية النور');
  assert.equal(r.response.amountDue, 135);
  assert.equal(r.paymentSnapshot.identifier, '01012345678');
  assert.deepEqual(r.orderPatch, {});
  // Snapshot wins over a later settings change.
  const r2 = planPaymentInstructions({
    order: transferOrder(),
    privatePayment: { ...privatePayment, vodafoneCashNumber: '01199999999' },
    orderPaymentSnapshot: r.paymentSnapshot, now: now + 1,
  });
  assert.equal(r2.response.identifier, '01012345678');
  assert.equal(r2.noop, true);
  assert.equal(r2.paymentSnapshot, undefined);
});

test('instructions: cash, missing account, and already-confirmed never reveal', () => {
  assert.throws(
    () => planPaymentInstructions({ order: transferOrder({ payment: { method: 'cash', status: 'due_on_delivery' } }), privatePayment, orderPaymentSnapshot: null, now }),
    (e) => e.code === 'PAYMENT_CASH');
  assert.throws(
    () => planPaymentInstructions({ order: transferOrder(), privatePayment: null, orderPaymentSnapshot: null, now }),
    (e) => e.code === 'PAYMENT_NOT_CONFIGURED');
  const done = planPaymentInstructions({
    order: transferOrder({ payment: { method: 'vodafone_cash', status: 'receipt_confirmed' } }),
    privatePayment, orderPaymentSnapshot: null, now,
  });
  assert.equal(done.response.identifier, undefined);
});

test('patient reports transfer once; reference tail only', () => {
  const r = planPaymentSent({ order: transferOrder(), reference: '456789', now });
  assert.deepEqual(r.orderPatch.payment, {
    method: 'vodafone_cash', status: 'transfer_reported', reportedAt: now, referenceLast: '456789',
  });
  const dup = planPaymentSent({ order: transferOrder({ payment: r.orderPatch.payment }), reference: '999999', now: now + 1 });
  assert.equal(dup.noop, true);
  assert.throws(() => planPaymentSent({ order: transferOrder({ status: 'pending' }), reference: '', now }),
    (e) => e.code === 'PAYMENT_NOT_READY');
  assert.deepEqual(validatePaymentSentBody({ reference: 'TXN-123456789' }), { reference: '456789' });
  assert.throws(() => validatePaymentSentBody({ reference: 'x', total: 1 }), (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validateEmptyBody({ amount: 1 }), (e) => e.code === 'INVALID_INPUT');
});

test('confirm: pharmacy stamps transfer, courier cash only; duplicate noop; pre-acceptance denied', () => {
  const reported = transferOrder({
    payment: { method: 'vodafone_cash', status: 'transfer_reported', reportedAt: now - 5, referenceLast: '456789' },
  });
  const r = planPaymentConfirm({ order: reported, actorRole: 'pharmacy', now });
  assert.deepEqual(r.orderPatch.payment, {
    method: 'vodafone_cash', status: 'receipt_confirmed', reportedAt: now - 5,
    referenceLast: '456789', confirmedAt: now, confirmedByRole: 'pharmacy', amountConfirmed: 135,
  });
  const dup = planPaymentConfirm({ order: transferOrder({ payment: r.orderPatch.payment }), actorRole: 'pharmacy', now: now + 1 });
  assert.equal(dup.noop, true);
  // Courier: cash only — a transfer confirm is forbidden even when assigned,
  // and even as a duplicate probe after the pharmacy confirmed.
  assert.throws(() => planPaymentConfirm({ order: reported, actorRole: 'courier', now }),
    (e) => e.code === 'FORBIDDEN' && e.status === 403);
  assert.throws(() => planPaymentConfirm({ order: transferOrder({ payment: r.orderPatch.payment }), actorRole: 'courier', now }),
    (e) => e.code === 'FORBIDDEN');
  assert.throws(() => planPaymentConfirm({ order: transferOrder({ status: 'pending' }), actorRole: 'pharmacy', now }),
    (e) => e.code === 'PAYMENT_NOT_READY');
  const cash = planPaymentConfirm({
    order: transferOrder({ status: 'picked_up', payment: { method: 'cash', status: 'due_on_delivery' } }),
    actorRole: 'courier', now,
  });
  assert.equal(cash.orderPatch.payment.confirmedByRole, 'courier');
});

/* ---------- client helpers ---------- */

test('client posts payment actions to trusted paths with empty/whitelisted bodies', async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    seen.push({ url, body: JSON.parse(opts.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, message: 'تم', identifier: '01012345678', amountDue: 135 }) };
  };
  const instr = await paymentInstructionsViaTrustedWorker({ orderId: 'o/1', idToken: 'tok', baseUrl: 'https://s.example/', fetchFn });
  assert.equal(instr.identifier, '01012345678');
  assert.deepEqual(seen[0], { url: 'https://s.example/api/orders/o%2F1/payment-instructions', body: {} });
  await paymentSentViaTrustedWorker({ orderId: 'o1', idToken: 'tok', reference: '123456', baseUrl: 'https://s.example', fetchFn });
  assert.deepEqual(seen[1], { url: 'https://s.example/api/orders/o1/payment-sent', body: { reference: '123456' } });
  await paymentConfirmViaTrustedWorker({ orderId: 'o1', idToken: 'tok', baseUrl: 'https://s.example', fetchFn });
  assert.deepEqual(seen[2], { url: 'https://s.example/api/orders/o1/payment-confirm', body: {} });
});

/* ---------- rules source guards (emulator suite covers behaviour) ---------- */

test('firestore.rules: identifiers private, payment server-owned, create server-only', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /match \/commercePharmacyPaymentPrivate\/\{pharmacyId\}/);
  assert.match(rules, /allow get: if isPharmacyManagerOrOwnerStrict\(pharmacyId\);/);
  assert.match(rules, /match \/commerceOrderPayments\/\{orderId\} \{\s*allow read, write: if false;/);
  // Order creation (incl. payment-method validation) is server-only now.
  assert.match(rules, /match \/commerceOrders\/\{orderId\} \{[\s\S]*?allow create: if false;/);
  const createCore = readFileSync(new URL('../functions/_orderCreateCore.js', import.meta.url), 'utf8');
  assert.match(createCore, /PAYMENT_METHOD_DISABLED/);
  assert.match(rules, /noPaymentIdentifiers\(request\.resource\.data\)/);
  assert.match(rules, /'availableSubtotal', 'alternativeSubtotal', 'payment'/);
});

/* ---------- handler authorization (fake Firestore + real RSA tokens) ---------- */

const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
async function makeKeys() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;
  return { pair, jwk, pem };
}
async function signToken(pair, uid) {
  const nowSec = Math.floor(Date.now() / 1000);
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid: 'test-kid', typ: 'JWT' })));
  const body = b64u(new TextEncoder().encode(JSON.stringify({
    sub: uid, aud: 'dawaya-staging-962ea',
    iss: 'https://securetoken.google.com/dawaya-staging-962ea',
    iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10,
  })));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
}

test('handler: identifier only to own patient; transfer confirm pharmacy-only, courier cash-only', async () => {
  resetRateLimitsForTests();
  const { pair, jwk, pem } = await makeKeys();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem, project_id: 'dawaya-staging-962ea',
    }),
  };
  const docs = {
    'commerceOrders/o-pay': { ...transferOrder(), courierUid: 'courier1' },
    'commercePharmacyPaymentPrivate/ph1': privatePayment,
    'roles/pharm1': { role: 'pharmacist', pharmacyId: 'ph1' },
    'roles/mgr1': { role: 'pharmacy_manager', pharmacyId: 'ph1' },
    'roles/pharm2': { role: 'pharmacist', pharmacyId: 'ph2' },
    'roles/admin1': { role: 'admin' },
    'roles/owner1': { role: 'owner' },
    'roles/courier1': { role: 'courier' },
    'roles/courier2': { role: 'courier' },
  };
  const commits = [];
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    const parsed = new URL(u);
    if (parsed.hostname === 'www.googleapis.com' && parsed.pathname.includes('securetoken@system')) return { ok: true, json: async () => ({ keys: [{ kid: 'test-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (parsed.hostname === 'oauth2.googleapis.com') return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (u.endsWith(':commit')) { commits.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({}) }; }
    const path = decodeURIComponent(u.split('/documents/')[1] || '');
    if (docs[path]) return { ok: true, status: 200, json: async () => ({ name: `projects/x/documents/${path}`, updateTime: 't1', fields: encodeFields(docs[path]) }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const call = async (kind, uid, body) => {
    const token = await signToken(pair, uid);
    const request = new Request('https://dawaya-staging.pages.dev/api/x', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Origin: 'https://dawaya.online' },
      body: JSON.stringify(body),
    });
    const resp = await handleOrderFlow(kind, { request, env, params: { orderId: 'o-pay' } }, fetchFn);
    return { status: resp.status, data: await resp.json() };
  };

  // Identifier reveal: nobody but the order's own patient.
  for (const uid of ['pat2', 'pharm1', 'admin1', 'owner1', 'courier1']) {
    const r = await call('payment-instructions', uid, {});
    assert.equal(r.status, 403, uid);
    assert.equal(r.data.identifier, undefined, uid);
  }
  const instr = await call('payment-instructions', 'pat1', {});
  assert.equal(instr.status, 200);
  assert.equal(instr.data.identifier, '01012345678');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].writes[0].update.name,
    'projects/dawaya-staging-962ea/databases/(default)/documents/commerceOrderPayments/o-pay');
  assert.deepEqual(commits[0].writes[0].currentDocument, { exists: false });

  // Smuggled fields rejected before any commit.
  const tampered = await call('payment-confirm', 'pharm1', { amount: 1 });
  assert.equal(tampered.status, 400);
  assert.equal(commits.length, 1);

  // Confirm: patient, pharmacist (Batch D: owner/manager only), other
  // pharmacy, admin, owner, other courier denied.
  for (const uid of ['pat1', 'pharm1', 'pharm2', 'admin1', 'owner1', 'courier2']) {
    const r = await call('payment-confirm', uid, {});
    assert.equal(r.status, 403, uid);
  }
  // Assigned courier: cash only, never a transfer confirm, no identifier.
  const courierTransfer = await call('payment-confirm', 'courier1', {});
  assert.equal(courierTransfer.status, 403);
  assert.equal(courierTransfer.data.identifier, undefined);
  const pharmConfirmed = await call('payment-confirm', 'mgr1', {});
  assert.equal(pharmConfirmed.status, 200);
  assert.equal(pharmConfirmed.data.paymentStatus, 'receipt_confirmed');

  // Patient reports transfer; pharmacy cannot report for them.
  const sent = await call('payment-sent', 'pat1', { reference: 'TXN123456' });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.paymentStatus, 'transfer_reported');
  assert.equal((await call('payment-sent', 'pharm1', {})).status, 403);
});
