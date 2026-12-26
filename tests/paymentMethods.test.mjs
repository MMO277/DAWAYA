import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizePaymentMethods, enabledPaymentMethods, initialOrderPayment,
  orderPaymentOf, normalizeEgyptianMobile, normalizeInstapayId, referenceTail,
} from '../paymentMethods.ts';
import {
  planPaymentInstructions, planPaymentSent, planPaymentConfirm,
  planPaymentProofDecision, planDeliveryProgress,
  validateEmptyBody, validatePaymentSentBody, validatePaymentProofImage,
  validatePaymentProofDecisionBody,
  handleOrderFlow, encodeFields, resetRateLimitsForTests,
} from '../functions/_orderFlowCore.js';
import {
  paymentInstructionsViaTrustedWorker, paymentSentViaTrustedWorker,
  paymentConfirmViaTrustedWorker, paymentProofDecisionViaTrustedWorker,
} from '../trustedOrderAcceptClient.ts';

// Minimal JPEG: SOI + APP0 marker + EOI (server checks the markers).
const JPEG = 'data:image/jpeg;base64,' + Buffer.from(
  [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9],
).toString('base64');
const submittedProof = (over = {}) => ({
  orderId: 'o-pay', pharmacyId: 'ph1', patientUid: 'pat1',
  method: 'vodafone_cash', amountDue: 135, referenceLast: '456789',
  imageDataUrl: JPEG, status: 'submitted', submittedAt: now - 5, updatedAt: now - 5,
  ...over,
});

const now = 1700000000000;
const transferOrder = (over = {}) => ({
  id: 'o-pay', patientUid: 'pat1', pharmacyId: 'ph1', status: 'ready',
  total: 135, collectedCash: 135,
  payment: { method: 'vodafone_cash', status: 'awaiting_transfer', prepayRequired: true },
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
  const rejected = orderPaymentOf({ payment: {
    method: 'vodafone_cash', status: 'proof_rejected', prepayRequired: true,
    proofStatus: 'rejected', proofDecisionReason: 'المبلغ مش باين', proofDecidedAt: now,
    imageDataUrl: JPEG,
  } });
  assert.equal(rejected.status, 'proof_rejected');
  assert.equal(rejected.proofDecisionReason, 'المبلغ مش باين');
  assert.equal(rejected.prepayRequired, true);
  assert.equal(rejected.imageDataUrl, undefined);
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

test('proof image: mandatory, JPEG only, hard-capped', () => {
  assert.equal(validatePaymentProofImage(JPEG), JPEG);
  for (const bad of ['', 'data:image/png;base64,iVBORw0KGgo=', 'hello',
    'data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,!!!',
    'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64')]) {
    assert.throws(() => validatePaymentProofImage(bad), (e) => e.code === 'INVALID_INPUT', bad.slice(0, 40));
  }
  const oversize = 'data:image/jpeg;base64,' + 'A'.repeat(400001);
  assert.throws(() => validatePaymentProofImage(oversize), (e) => e.code === 'INVALID_INPUT');
  // Mandatory at submission time.
  assert.throws(() => planPaymentSent({ order: transferOrder(), reference: '', imageDataUrl: '', now }),
    (e) => e.code === 'PAYMENT_PROOF_REQUIRED' && e.status === 400);
  assert.throws(() => validatePaymentSentBody({ reference: 'x', imageDataUrl: 'data:image/png;base64,AAAA' }),
    (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validatePaymentSentBody({ imageDataUrl: JPEG, total: 1 }),
    (e) => e.code === 'INVALID_INPUT');
});

test('patient uploads proof once; atomic proof doc; no replace while submitted; re-upload after rejection', () => {
  const r = planPaymentSent({ order: transferOrder(), reference: '456789', imageDataUrl: JPEG, now });
  assert.deepEqual(r.orderPatch.payment, {
    method: 'vodafone_cash', status: 'transfer_reported', prepayRequired: true,
    reportedAt: now, proofStatus: 'submitted', proofSubmittedAt: now, referenceLast: '456789',
  });
  assert.equal(r.orderPatch.payment.imageDataUrl, undefined);
  assert.deepEqual(r.paymentProofDoc, {
    orderId: 'o-pay', pharmacyId: 'ph1', patientUid: 'pat1', method: 'vodafone_cash',
    amountDue: 135, referenceLast: '456789', imageDataUrl: JPEG,
    status: 'submitted', submittedAt: now, updatedAt: now,
  });
  assert.ok(r.paymentProofDeleteFields.includes('decisionReason'));
  assert.equal(r.pushEvent.kind, 'payment-proof-submitted');
  // Duplicate while under review: noop, screenshot never replaced.
  const reported = transferOrder({ payment: r.orderPatch.payment });
  const dup = planPaymentSent({ order: reported, reference: '999999', imageDataUrl: JPEG, paymentProof: submittedProof(), now: now + 1 });
  assert.equal(dup.noop, true);
  assert.equal(dup.paymentProofDoc, undefined);
  // Legacy transfer_reported with no proof doc may still upload.
  const legacy = planPaymentSent({ order: reported, reference: '', imageDataUrl: JPEG, paymentProof: null, now: now + 1 });
  assert.equal(legacy.noop, false);
  assert.equal(legacy.paymentProofDoc.status, 'submitted');
  // Re-upload after rejection / needs-clearer clears the old decision.
  for (const status of ['proof_rejected', 'proof_needs_clearer']) {
    const again = planPaymentSent({
      order: transferOrder({ payment: {
        method: 'vodafone_cash', status, prepayRequired: true,
        proofStatus: status === 'proof_rejected' ? 'rejected' : 'needs_clearer',
        proofDecisionReason: 'سبب قديم', proofDecidedAt: now - 9, referenceLast: '111111',
      } }),
      reference: '', imageDataUrl: JPEG,
      paymentProof: submittedProof({ status: 'rejected', imageDataUrl: undefined }),
      now: now + 2,
    });
    assert.equal(again.orderPatch.payment.status, 'transfer_reported');
    assert.equal(again.orderPatch.payment.proofDecisionReason, undefined);
    assert.equal(again.orderPatch.payment.referenceLast, undefined);
    assert.equal(again.orderPatch.payment.prepayRequired, true);
    assert.ok(again.paymentProofDeleteFields.includes('referenceLast'));
  }
  assert.throws(() => planPaymentSent({ order: transferOrder({ status: 'pending' }), reference: '', imageDataUrl: JPEG, now }),
    (e) => e.code === 'PAYMENT_NOT_READY');
  assert.deepEqual(validatePaymentSentBody({ reference: 'TXN-123456789', imageDataUrl: JPEG }),
    { reference: '456789', imageDataUrl: JPEG });
  assert.throws(() => validateEmptyBody({ amount: 1 }), (e) => e.code === 'INVALID_INPUT');
});

test('proof decision: reject / needs-clearer deletes image atomically, reason required', () => {
  const reported = transferOrder({ payment: {
    method: 'vodafone_cash', status: 'transfer_reported', prepayRequired: true,
    reportedAt: now - 5, proofStatus: 'submitted', proofSubmittedAt: now - 5, referenceLast: '456789',
  } });
  for (const [decision, paymentStatus, proofStatus] of [
    ['reject', 'proof_rejected', 'rejected'],
    ['needs_clearer', 'proof_needs_clearer', 'needs_clearer'],
  ]) {
    const r = planPaymentProofDecision({
      order: reported, paymentProof: submittedProof(), decision, reason: 'المبلغ مش واضح', now,
    });
    assert.equal(r.orderPatch.payment.status, paymentStatus);
    assert.equal(r.orderPatch.payment.proofDecisionReason, 'المبلغ مش واضح');
    assert.equal(r.orderPatch.payment.prepayRequired, true);
    assert.equal(r.paymentProofDoc.status, proofStatus);
    assert.equal(r.paymentProofDoc.decidedByRole, 'pharmacy');
    assert.equal(r.paymentProofDoc.imageDataUrl, undefined);
    assert.ok(r.paymentProofDeleteFields.includes('imageDataUrl'), 'image deleted in same commit');
    assert.equal(r.pushEvent.kind, `payment-proof-${proofStatus}`);
  }
  // No submitted proof / wrong state / cash: fail closed.
  assert.throws(() => planPaymentProofDecision({
    order: transferOrder(), paymentProof: null, decision: 'reject', reason: 'x', now,
  }), (e) => e.code === 'PAYMENT_PROOF_NOT_SUBMITTED');
  assert.throws(() => planPaymentProofDecision({
    order: reported, paymentProof: submittedProof({ pharmacyId: 'ph2' }),
    decision: 'reject', reason: 'x', now,
  }), (e) => e.code === 'PAYMENT_PROOF_NOT_SUBMITTED');
  assert.throws(() => validatePaymentProofDecisionBody({ decision: 'reject', reason: '  ' }),
    (e) => e.code === 'REASON_REQUIRED');
  assert.throws(() => validatePaymentProofDecisionBody({ decision: 'approve', reason: 'x' }),
    (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validatePaymentProofDecisionBody({ decision: 'reject', reason: 'x', imageDataUrl: JPEG }),
    (e) => e.code === 'INVALID_INPUT');
});

test('confirm: transfer requires submitted proof; stamps expiry; courier cash only; duplicate noop', () => {
  const reported = transferOrder({ payment: {
    method: 'vodafone_cash', status: 'transfer_reported', prepayRequired: true,
    reportedAt: now - 5, proofStatus: 'submitted', proofSubmittedAt: now - 5, referenceLast: '456789',
  } });
  // No proof doc, rejected proof, and awaiting state all refuse.
  for (const [order, proof] of [
    [reported, null],
    [reported, submittedProof({ status: 'rejected', imageDataUrl: undefined })],
    [transferOrder(), submittedProof()],
  ]) {
    assert.throws(() => planPaymentConfirm({ order, actorRole: 'pharmacy', paymentProof: proof, now }),
      (e) => e.code === 'PAYMENT_PROOF_REQUIRED' && e.status === 409);
  }
  const r = planPaymentConfirm({ order: reported, actorRole: 'pharmacy', paymentProof: submittedProof(), now });
  assert.deepEqual(r.orderPatch.payment, {
    method: 'vodafone_cash', status: 'receipt_confirmed', prepayRequired: true,
    reportedAt: now - 5, proofStatus: 'confirmed', proofSubmittedAt: now - 5,
    referenceLast: '456789', confirmedAt: now, confirmedByRole: 'pharmacy', amountConfirmed: 135,
  });
  assert.equal(r.paymentProofDoc.status, 'confirmed');
  assert.equal(r.paymentProofDoc.confirmedAt, now);
  assert.equal(r.paymentProofDoc.expiresAt, now + 24 * 60 * 60 * 1000);
  assert.equal(r.pushEvent.kind, 'payment-proof-confirmed');
  const dup = planPaymentConfirm({ order: transferOrder({ payment: r.orderPatch.payment }), actorRole: 'pharmacy', paymentProof: submittedProof({ status: 'confirmed' }), now: now + 1 });
  assert.equal(dup.noop, true);
  // Courier: cash only — a transfer confirm is forbidden even when assigned,
  // and even as a duplicate probe after the pharmacy confirmed.
  assert.throws(() => planPaymentConfirm({ order: reported, actorRole: 'courier', paymentProof: submittedProof(), now }),
    (e) => e.code === 'FORBIDDEN' && e.status === 403);
  assert.throws(() => planPaymentConfirm({ order: transferOrder({ payment: r.orderPatch.payment }), actorRole: 'courier', now }),
    (e) => e.code === 'FORBIDDEN');
  assert.throws(() => planPaymentConfirm({ order: transferOrder({ status: 'pending' }), actorRole: 'pharmacy', paymentProof: submittedProof(), now }),
    (e) => e.code === 'PAYMENT_NOT_READY');
  const cash = planPaymentConfirm({
    order: transferOrder({ status: 'picked_up', payment: { method: 'cash', status: 'due_on_delivery' } }),
    actorRole: 'courier', now,
  });
  assert.equal(cash.orderPatch.payment.confirmedByRole, 'courier');
  assert.equal(cash.paymentProofDoc, undefined);
});

test('dispatch gate: transfer blocked until receipt confirmed; cash and picked_up unaffected', () => {
  const base = { id: 'o-pay', pharmacyId: 'ph1', patientUid: 'pat1', status: 'ready', total: 135 };
  for (const status of ['awaiting_transfer', 'transfer_reported', 'proof_rejected', 'proof_needs_clearer']) {
    const order = { ...base, payment: { method: 'instapay', status } };
    assert.throws(() => planDeliveryProgress({ order, stage: 'picked_up', actorRole: 'pharmacy', now }),
      (e) => e.code === 'PAYMENT_NOT_CONFIRMED', status);
    assert.throws(() => planDeliveryProgress({ order, stage: 'delivered', actorRole: 'pharmacy', now }),
      (e) => e.code === 'PAYMENT_NOT_CONFIRMED', status);
  }
  const confirmed = { ...base, payment: { method: 'instapay', status: 'receipt_confirmed' } };
  assert.equal(planDeliveryProgress({ order: confirmed, stage: 'picked_up', actorRole: 'pharmacy', now }).remoteStatus, 'picked_up');
  const cash = { ...base, payment: { method: 'cash', status: 'due_on_delivery' } };
  assert.equal(planDeliveryProgress({ order: cash, stage: 'picked_up', actorRole: 'courier', now }).remoteStatus, 'picked_up');
  // Already dispatched: delivered stays allowed even if unconfirmed.
  const dispatched = { ...base, status: 'picked_up', deliveryStage: 'picked_up',
    payment: { method: 'vodafone_cash', status: 'transfer_reported' } };
  assert.equal(planDeliveryProgress({ order: dispatched, stage: 'delivered', actorRole: 'courier', now }).remoteStatus, 'delivered');
  // Prepay keeps its own error code.
  const prepay = { ...base, payment: { method: 'instapay', status: 'transfer_reported', prepayRequired: true } };
  assert.throws(() => planDeliveryProgress({ order: prepay, stage: 'picked_up', actorRole: 'pharmacy', now }),
    (e) => e.code === 'PREPAY_REQUIRED');
});

test('refund state: needs-clearer counts as reported money, rejected does not', async () => {
  const { refundStateFor } = await import('../functions/_fakeOrderPolicy.js');
  const args = { total: 135, deliveryFee: 15, fault: 'pharmacy', stage: 'before_dispatch', outcome: 'cancelled' };
  assert.equal(refundStateFor({ ...args, payment: { method: 'instapay', status: 'proof_needs_clearer' } }).state, 'refund_due');
  assert.equal(refundStateFor({ ...args, payment: { method: 'instapay', status: 'proof_rejected' } }).state, 'none');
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
  await paymentSentViaTrustedWorker({ orderId: 'o1', idToken: 'tok', reference: '123456', imageDataUrl: JPEG, baseUrl: 'https://s.example', fetchFn });
  assert.deepEqual(seen[1], { url: 'https://s.example/api/orders/o1/payment-sent', body: { reference: '123456', imageDataUrl: JPEG } });
  await paymentConfirmViaTrustedWorker({ orderId: 'o1', idToken: 'tok', baseUrl: 'https://s.example', fetchFn });
  assert.deepEqual(seen[2], { url: 'https://s.example/api/orders/o1/payment-confirm', body: {} });
  await paymentProofDecisionViaTrustedWorker({ orderId: 'o1', idToken: 'tok', decision: 'needs_clearer', reason: 'الصورة مهزوزة', baseUrl: 'https://s.example', fetchFn });
  assert.deepEqual(seen[3], { url: 'https://s.example/api/orders/o1/payment-proof-decision', body: { decision: 'needs_clearer', reason: 'الصورة مهزوزة' } });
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
  // Proof screenshot: get only for own patient / assigned owner-manager,
  // no list, no client write; dispatch gate covers every transfer.
  assert.match(rules, /match \/commerceOrderPaymentProofs\/\{orderId\}/);
  assert.match(rules, /resource\.data\.get\('patientUid', ''\) == request\.auth\.uid/);
  assert.match(rules, /isPharmacyManagerOrOwnerStrict\(resource\.data\.get\('pharmacyId', ''\)\)/);
  assert.match(rules, /function transferDispatchOk\(\)/);
  assert.match(rules, /p\.get\('method', 'cash'\) in \['vodafone_cash', 'instapay'\]/);
  const decisionRoute = readFileSync(
    new URL('../functions/api/orders/[orderId]/payment-proof-decision.js', import.meta.url), 'utf8');
  assert.match(decisionRoute, /makeOrderFlowHandlers\('payment-proof-decision'\)/);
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
    'roles/emp1': { role: 'employee', pharmacyId: 'ph1' },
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

  // Proof upload: image mandatory, own patient only.
  const noImage = await call('payment-sent', 'pat1', { reference: 'TXN123456' });
  assert.equal(noImage.status, 400);
  assert.equal(noImage.data.error, 'PAYMENT_PROOF_REQUIRED');
  const badImage = await call('payment-sent', 'pat1', { imageDataUrl: 'data:image/png;base64,AAAA' });
  assert.equal(badImage.status, 400);
  for (const uid of ['pat2', 'pharm1', 'mgr1', 'admin1', 'courier1']) {
    assert.equal((await call('payment-sent', uid, { imageDataUrl: JPEG })).status, 403, `sent ${uid}`);
  }
  const sent = await call('payment-sent', 'pat1', { reference: 'TXN123456', imageDataUrl: JPEG });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.paymentStatus, 'transfer_reported');
  assert.equal(sent.data.imageDataUrl, undefined, 'image never echoed back');
  const sentCommit = commits.at(-1);
  assert.equal(sentCommit.writes.length, 2, 'order + proof commit atomically');
  const proofWrite = sentCommit.writes.find((w) => w.update.name.endsWith('commerceOrderPaymentProofs/o-pay'));
  assert.ok(proofWrite);
  assert.deepEqual(proofWrite.currentDocument, { exists: false });
  assert.equal(proofWrite.update.fields.imageDataUrl.stringValue, JPEG);
  assert.equal(proofWrite.update.fields.status.stringValue, 'submitted');
  const orderWrite = sentCommit.writes.find((w) => w.update.name.endsWith('commerceOrders/o-pay'));
  assert.equal(JSON.stringify(orderWrite).includes('imageDataUrl'), false, 'image never on the order');

  // From here the stored state is: transfer_reported + submitted proof.
  docs['commerceOrders/o-pay'] = { ...transferOrder(), courierUid: 'courier1', payment: {
    method: 'vodafone_cash', status: 'transfer_reported', prepayRequired: true,
    reportedAt: now, proofStatus: 'submitted', proofSubmittedAt: now, referenceLast: '456789',
  } };
  docs['commerceOrderPaymentProofs/o-pay'] = submittedProof({ submittedAt: now, updatedAt: now });

  // Duplicate upload while submitted: noop, no new commit.
  const commitsBeforeDup = commits.length;
  const dupSent = await call('payment-sent', 'pat1', { imageDataUrl: JPEG });
  assert.equal(dupSent.status, 200);
  assert.equal(dupSent.data.already, true);
  assert.equal(commits.length, commitsBeforeDup);

  // Decision: owner/manager of the assigned pharmacy only.
  for (const uid of ['pat1', 'pharm1', 'emp1', 'pharm2', 'admin1', 'owner1', 'courier1']) {
    assert.equal((await call('payment-proof-decision', uid, { decision: 'reject', reason: 'x' })).status,
      403, `decision ${uid}`);
  }
  assert.equal((await call('payment-proof-decision', 'mgr1', { decision: 'reject', reason: '' })).status, 400);
  const clearer = await call('payment-proof-decision', 'mgr1', { decision: 'needs_clearer', reason: 'الصورة مهزوزة' });
  assert.equal(clearer.status, 200);
  assert.equal(clearer.data.paymentStatus, 'proof_needs_clearer');
  const decisionProofWrite = commits.at(-1).writes
    .find((w) => w.update.name.endsWith('commerceOrderPaymentProofs/o-pay'));
  assert.ok(decisionProofWrite.updateMask.fieldPaths.includes('imageDataUrl'),
    'image deleted in the decision commit');
  assert.equal(decisionProofWrite.update.fields.imageDataUrl, undefined);
  assert.equal(decisionProofWrite.update.fields.status.stringValue, 'needs_clearer');
  assert.deepEqual(decisionProofWrite.currentDocument, { updateTime: 't1' });

  // After needs-clearer, confirm refuses until a new proof is submitted.
  docs['commerceOrders/o-pay'] = { ...docs['commerceOrders/o-pay'], payment: {
    ...docs['commerceOrders/o-pay'].payment, status: 'proof_needs_clearer', proofStatus: 'needs_clearer',
  } };
  const { imageDataUrl: _gone, ...proofNoImage } = docs['commerceOrderPaymentProofs/o-pay'];
  docs['commerceOrderPaymentProofs/o-pay'] = { ...proofNoImage, status: 'needs_clearer' };
  const confirmTooEarly = await call('payment-confirm', 'mgr1', {});
  assert.equal(confirmTooEarly.status, 409);
  assert.equal(confirmTooEarly.data.error, 'PAYMENT_PROOF_REQUIRED');

  // Patient re-uploads; then confirm matrix applies.
  const resent = await call('payment-sent', 'pat1', { imageDataUrl: JPEG });
  assert.equal(resent.status, 200);
  docs['commerceOrders/o-pay'] = { ...docs['commerceOrders/o-pay'], payment: {
    ...docs['commerceOrders/o-pay'].payment, status: 'transfer_reported', proofStatus: 'submitted',
  } };
  docs['commerceOrderPaymentProofs/o-pay'] = submittedProof();

  // Confirm: patient, pharmacist (Batch D: owner/manager only), employee,
  // other pharmacy, admin, owner, other courier denied.
  for (const uid of ['pat1', 'pharm1', 'emp1', 'pharm2', 'admin1', 'owner1', 'courier2']) {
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
  const confirmProofWrite = commits.at(-1).writes
    .find((w) => w.update.name.endsWith('commerceOrderPaymentProofs/o-pay'));
  assert.equal(confirmProofWrite.update.fields.status.stringValue, 'confirmed');
  assert.ok(Number(confirmProofWrite.update.fields.expiresAt.integerValue) > Date.now(),
    'image expiry stamped ~24h after confirmation');
});
