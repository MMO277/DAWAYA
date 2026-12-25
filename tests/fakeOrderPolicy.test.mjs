import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeEgyptianMobile, validateDeliveryContact, cancelPolicyForStatus,
  addressEditPolicyForStatus, validateFailedDeliveryInput,
  deliveryFeeResponsibility, refundStateFor, emptyTrust, applyTrustEvent,
  effectiveTrust, trustGateForOrder, levelForPoints, orderFingerprint,
  findDuplicateOrder, isPendingExpired, PENDING_TTL_MS,
} from '../functions/_fakeOrderPolicy.js';
import {
  planPatientCancel, planCancellationDecision, planAddressEdit,
  planFailedDelivery, planDisputeDelivery, planExpirePending,
  planRefundConfirm, handleOrderFlow, encodeFields, resetRateLimitsForTests,
} from '../functions/_orderFlowCore.js';
import {
  validateOrderCreateBody, planOrderCreate,
} from '../functions/_orderCreateCore.js';
import { planTrustReview, trustStatusFor } from '../functions/_trustReviewCore.js';
import { planTrustedAcceptance } from '../functions/api/pharmacy/orders/[orderId]/accept.js';

const now = 1700000000000;
const shelf = (tabs) => ({ shelfUnits: tabs, warehouseBoxes: 0, outOfStock: false });
const priv = (inventories) => ({ inventories, stockLedger: [] });

/* ---------- Egyptian mobile + contact ---------- */
test('mobile normalization: +20/0020/arabic digits/spaces; landline/short rejected', () => {
  assert.deepEqual(normalizeEgyptianMobile('01012345678'), { national: '01012345678', e164: '+201012345678' });
  assert.equal(normalizeEgyptianMobile('+20 111 234 5678').national, '01112345678');
  assert.equal(normalizeEgyptianMobile('00201212345678').national, '01212345678');
  assert.equal(normalizeEgyptianMobile('٠١٥١٢٣٤٥٦٧٨').national, '01512345678');
  assert.equal(normalizeEgyptianMobile('1012345678').national, '01012345678');
  for (const bad of ['0223456789', '0101234567', '01312345678', '010123456789', '', 'abc', '+441234567890'])
    assert.equal(normalizeEgyptianMobile(bad), null, bad);
});

test('contact validation: real address required, GPS inside Egypt, smuggled fields rejected', () => {
  const ok = validateDeliveryContact({ phone: '+201012345678', address: 'القاهرة، مدينة نصر، شارع مصطفى النحاس عمارة 5', gps: '30.05,31.34' });
  assert.equal(ok.phone, '01012345678');
  assert.throws(() => validateDeliveryContact({ phone: '01012345678', address: 'x' }), (e) => e.code === 'ADDRESS_INVALID');
  assert.throws(() => validateDeliveryContact({ phone: '01012345678', address: '1234567890' }), (e) => e.code === 'ADDRESS_INVALID');
  assert.throws(() => validateDeliveryContact({ phone: '123', address: 'القاهرة مدينة نصر شارع طويل' }), (e) => e.code === 'PHONE_INVALID');
  assert.throws(() => validateDeliveryContact({ phone: '01012345678', address: 'القاهرة مدينة نصر شارع طويل', gps: '51.5,-0.12' }), (e) => e.code === 'GPS_INVALID');
  assert.throws(() => validateDeliveryContact({ phone: '01012345678', address: 'القاهرة مدينة نصر شارع طويل', total: 1 }), (e) => e.code === 'INVALID_INPUT');
});

/* ---------- stage policies ---------- */
test('cancel/address policy by stage', () => {
  assert.equal(cancelPolicyForStatus('pending').action, 'cancel_free');
  assert.equal(cancelPolicyForStatus('seen').action, 'cancel_free');
  assert.equal(cancelPolicyForStatus('awaiting_customer').action, 'cancel_free');
  assert.equal(cancelPolicyForStatus('ready').action, 'cancellation_request');
  assert.equal(cancelPolicyForStatus('picked_up').feeResponsibility, 'patient');
  assert.equal(cancelPolicyForStatus('delivered').action, 'not_allowed');
  assert.equal(addressEditPolicyForStatus('ready').allowed, true);
  assert.equal(addressEditPolicyForStatus('picked_up').frozen, true);
  assert.equal(addressEditPolicyForStatus('delivered').allowed, false);
});

test('failed delivery reasons: evidence gate for patient fault, unknown codes rejected', () => {
  assert.throws(() => validateFailedDeliveryInput({ reasonCode: 'patient_unreachable', action: 'return' }),
    (e) => e.code === 'EVIDENCE_REQUIRED');
  const ok = validateFailedDeliveryInput({ reasonCode: 'patient_unreachable', action: 'return', callAttempts: 2 });
  assert.equal(ok.reason.fault, 'patient');
  assert.equal(ok.reason.points, 2);
  assert.throws(() => validateFailedDeliveryInput({ reasonCode: 'patient_refused', action: 'return' }),
    (e) => e.code === 'EVIDENCE_REQUIRED');
  assert.equal(validateFailedDeliveryInput({ reasonCode: 'courier_no_show', action: 'return' }).reason.points, 0);
  assert.throws(() => validateFailedDeliveryInput({ reasonCode: 'whatever', action: 'return', note: 'xxxxx' }),
    (e) => e.code === 'REASON_CODE_INVALID');
  assert.throws(() => validateFailedDeliveryInput({ reasonCode: 'other', action: 'return', note: 'xxxxx', total: 5 }),
    (e) => e.code === 'INVALID_INPUT');
});

test('delivery fee responsibility + refund states', () => {
  assert.equal(deliveryFeeResponsibility({ fault: 'patient', stage: 'dispatched' }), 'patient');
  assert.equal(deliveryFeeResponsibility({ fault: 'patient', stage: 'prepared' }), 'none');
  assert.equal(deliveryFeeResponsibility({ fault: 'pharmacy', stage: 'dispatched' }), 'pharmacy');
  const paid = { method: 'vodafone_cash', status: 'receipt_confirmed' };
  assert.deepEqual(
    refundStateFor({ payment: paid, total: 110, deliveryFee: 10, fault: 'patient', stage: 'dispatched', outcome: 'x' }),
    { state: 'refund_due_minus_delivery_fee', amount: 100, deliveryFeeKept: 10, outcome: 'x' });
  assert.equal(refundStateFor({ payment: paid, total: 110, deliveryFee: 10, fault: 'courier', stage: 'dispatched', outcome: 'x' }).amount, 110);
  assert.equal(refundStateFor({ payment: { method: 'cash', status: 'due_on_delivery' }, total: 110, deliveryFee: 10, fault: 'patient', stage: 'dispatched', outcome: 'x' }).state, 'none');
});

/* ---------- trust levels / gate ---------- */
const trustWithPoints = (points, extra = {}) => ({
  ...emptyTrust('pat1', now),
  events: points ? [{ at: now, state: 'counted', points, code: 'failed_delivery', orderId: 'o-old' }] : [],
  ...extra,
});

test('levels: warning/restricted/prepay/manual review; suspension manual only; points decay', () => {
  assert.equal(levelForPoints(0), 'normal');
  assert.equal(levelForPoints(2), 'warning');
  assert.equal(levelForPoints(4), 'restricted');
  assert.equal(levelForPoints(6), 'prepay');
  assert.equal(levelForPoints(10), 'manual_review');
  const old = trustWithPoints(9);
  old.events[0].at = now - 91 * 24 * 3600 * 1000;
  assert.equal(effectiveTrust(old, now).level, 'normal');
  const suspended = trustWithPoints(0, { manual: { level: 'suspended', until: 0, by: 'admin1', at: now } });
  assert.equal(effectiveTrust(suspended, now).suspended, true);
  assert.equal(effectiveTrust(trustWithPoints(50), now).suspended, false);
});

test('trust gate: active limits, unverified cap, prepay cash block, review/suspend block', () => {
  const gate = (trust, opts = {}) => trustGateForOrder(trust, {
    paymentMethod: 'cash', phoneVerified: true, activeCount: 0, hasRx: false, now, ...opts,
  });
  assert.equal(gate(trustWithPoints(0)).maxActive, 5);
  assert.equal(gate(trustWithPoints(0), { phoneVerified: false }).maxActive, 3);
  assert.throws(() => gate(trustWithPoints(0), { activeCount: 5 }), (e) => e.code === 'ACTIVE_ORDER_LIMIT');
  assert.equal(gate(trustWithPoints(4)).maxActive, 1);
  assert.throws(() => gate(trustWithPoints(6)), (e) => e.code === 'PREPAY_REQUIRED');
  assert.equal(gate(trustWithPoints(6), { paymentMethod: 'instapay' }).prepayRequired, true);
  // Restricted + Rx lines prepay even though plain restricted allows cash.
  assert.throws(() => gate(trustWithPoints(4), { hasRx: true }), (e) => e.code === 'PREPAY_REQUIRED');
  assert.equal(gate(trustWithPoints(4), { paymentMethod: 'vodafone_cash' }).prepayRequired, false);
  assert.throws(() => gate(trustWithPoints(10)), (e) => e.code === 'TRUST_REVIEW_REQUIRED');
  assert.throws(() => gate(trustWithPoints(0, { manual: { level: 'suspended', until: 0 } })),
    (e) => e.code === 'ACCOUNT_SUSPENDED');
  assert.match(gate(trustWithPoints(2)).notice, /تنبيه/);
});

test('duplicate fingerprint window', () => {
  const fp = orderFingerprint({ pharmacyId: 'ph1', items: [{ medId: 'a', unit: 'box', qty: 1 }], customItems: [] });
  const recent = [{ fingerprint: fp, orderId: 'o1', at: now - 60000 }];
  assert.equal(findDuplicateOrder(recent, fp, ['o1'], now).orderId, 'o1');
  assert.equal(findDuplicateOrder(recent, fp, [], now), null);
  assert.equal(findDuplicateOrder([{ fingerprint: fp, orderId: 'o1', at: now - 16 * 60000 }], fp, ['o1'], now), null);
});

/* ---------- planners ---------- */
const baseOrder = (extra = {}) => ({
  id: 'o1', pharmacyId: 'ph1', patientUid: 'pat1', status: 'pending',
  items: [{ medId: 'a', medName: 'أ', qty: 1, unit: 'box', unitPrice: 50, returnedQty: 0 }],
  subtotal: 50, discount: 0, deliveryFee: 10, total: 60, collectedCash: 60,
  payment: { method: 'cash', status: 'due_on_delivery' }, createdAt: now, ...extra,
});

test('patient cancel pending: cancelledBy patient + uid, zero totals, trust active removed', () => {
  const trust = { ...emptyTrust('pat1', now), activeOrderIds: ['o1', 'o2'] };
  const r = planPatientCancel({ order: baseOrder(), privateData: priv({}), publicPharmacy: null, reason: 'غيرت رأيي', trust, actorUid: 'pat1', now });
  assert.equal(r.remoteStatus, 'cancelled');
  assert.equal(r.orderPatch.cancelledBy, 'patient');
  assert.equal(r.orderPatch.cancelledByUid, 'pat1');
  assert.equal(r.orderPatch.total, 0);
  assert.deepEqual(r.trustDoc.activeOrderIds, ['o2']);
  const again = planPatientCancel({ order: baseOrder({ status: 'cancelled' }), privateData: priv({}), publicPharmacy: null, trust, actorUid: 'pat1', now });
  assert.equal(again.noop, true);
  assert.throws(() => planPatientCancel({ order: baseOrder({ status: 'delivered' }), privateData: priv({}), publicPharmacy: null, trust, actorUid: 'pat1', now }),
    (e) => e.code === 'INVALID_TRANSITION');
});

test('patient cancel after preparation = request; pharmacy approve restocks + 1 point; decline continues', () => {
  const ready = baseOrder({
    status: 'ready', deducted: true,
    items: [{ medId: 'a', medName: 'أ', qty: 1, unit: 'box', unitPrice: 50, availability: 'available', deducted: true, returnedQty: 0 }],
  });
  const req = planPatientCancel({ order: ready, privateData: priv({ a: shelf(80) }), publicPharmacy: null, reason: 'مش محتاجه', trust: emptyTrust('pat1', now), actorUid: 'pat1', now });
  assert.equal(req.remoteStatus, 'ready');
  assert.equal(req.orderPatch.cancellationRequest.state, 'pending');
  const withReq = { ...ready, ...req.orderPatch };
  const declined = planCancellationDecision({ order: withReq, privateData: priv({ a: shelf(80) }), publicPharmacy: null, decision: 'decline', reason: 'اتجهز خلاص', trust: emptyTrust('pat1', now), now });
  assert.equal(declined.orderPatch.cancellationRequest.state, 'declined');
  const approved = planCancellationDecision({ order: withReq, privateData: priv({ a: shelf(80) }), publicPharmacy: null, decision: 'approve', reason: '', trust: { ...emptyTrust('pat1', now), activeOrderIds: ['o1'] }, now });
  assert.equal(approved.remoteStatus, 'cancelled');
  assert.equal(approved.inventoryEntries.a.shelfUnits, 100); // 80 + 1 box (20 tabs)
  assert.equal(approved.trustDoc.points, 1);
  assert.deepEqual(approved.trustDoc.activeOrderIds, []);
});

test('address edit before dispatch versions contact; after dispatch frozen', () => {
  const contact = { orderId: 'o1', patientUid: 'pat1', pharmacyId: 'ph1', phone: '01012345678', address: 'عنوان قديم طويل كفاية', addressVersion: 1, createdAt: now };
  const newContact = validateDeliveryContact({ phone: '01112345678', address: 'القاهرة، المعادي، شارع 9 عمارة 3' });
  const r = planAddressEdit({ order: baseOrder({ status: 'ready', addressVersion: 1 }), contact, newContact, now });
  assert.equal(r.contactDoc.phone, '01112345678');
  assert.equal(r.contactDoc.addressVersion, 2);
  assert.equal(r.orderPatch.addressVersion, 2);
  assert.throws(() => planAddressEdit({ order: baseOrder({ status: 'picked_up' }), contact, newContact, now }),
    (e) => e.code === 'ADDRESS_FROZEN');
});

test('failed delivery return: restock once, fee owed, points; retry: back to ready, no points', () => {
  const picked = baseOrder({
    status: 'picked_up', deducted: true,
    payment: { method: 'vodafone_cash', status: 'receipt_confirmed' },
    items: [{ medId: 'a', medName: 'أ', qty: 1, unit: 'box', unitPrice: 50, availability: 'available', deducted: true, returnedQty: 0, restockedQty: 0 }],
  });
  const input = validateFailedDeliveryInput({ reasonCode: 'patient_unreachable', action: 'return', callAttempts: 3, waitedMinutes: 12 });
  const trust = { ...emptyTrust('pat1', now), activeOrderIds: ['o1'] };
  const r = planFailedDelivery({ order: picked, privateData: priv({ a: shelf(80) }), publicPharmacy: null, contact: { phone: '01012345678', addressVersion: 1 }, trust, input, actorRole: 'courier', now });
  assert.equal(r.remoteStatus, 'returned');
  assert.equal(r.inventoryEntries.a.shelfUnits, 100);
  assert.equal(r.orderPatch.deliveryFeeOwed, 10);
  assert.equal(r.orderPatch.payment.refund.state, 'refund_due_minus_delivery_fee');
  assert.equal(r.orderPatch.payment.refund.amount, 50);
  assert.equal(r.trustDoc.points, 2);
  assert.equal(r.orderPatch.deliveryFailure.contactPhoneLast4, '5678');
  // Duplicate finalization is a noop, never a second restock/points.
  const again = planFailedDelivery({
    order: { ...picked, ...r.orderPatch }, privateData: priv({ a: shelf(100) }),
    publicPharmacy: null, contact: null, trust: r.trustDoc, input, actorRole: 'courier', now,
  });
  assert.equal(again.noop, true);
  const retry = planFailedDelivery({
    order: picked, privateData: priv({ a: shelf(80) }), publicPharmacy: null,
    contact: null, trust,
    input: validateFailedDeliveryInput({ reasonCode: 'patient_unreachable', action: 'retry', callAttempts: 2 }),
    actorRole: 'pharmacy', now,
  });
  assert.equal(retry.remoteStatus, 'ready');
  assert.deepEqual(retry.inventoryEntries, {});
  assert.equal(retry.trustDoc, undefined);
  // Pharmacy fault: no points, full refund, no fee owed.
  const pharmFault = planFailedDelivery({
    order: picked, privateData: priv({ a: shelf(80) }), publicPharmacy: null,
    contact: null, trust,
    input: validateFailedDeliveryInput({ reasonCode: 'pharmacy_wrong_items', action: 'return' }),
    actorRole: 'pharmacy', now,
  });
  assert.equal(pharmFault.orderPatch.deliveryFeeOwed, 0);
  assert.equal(pharmFault.orderPatch.payment.refund.amount, 60);
  assert.equal(pharmFault.trustDoc.points, 0);
});

test('dispute holds points + opens review; manual review clears or upholds; suspend/reinstate', () => {
  const trust = applyTrustEvent(emptyTrust('pat1', now),
    { patientUid: 'pat1', orderId: 'o1', code: 'failed_delivery', points: 3, reasonCode: 'patient_refused' }, now);
  assert.equal(trust.points, 3);
  const order = baseOrder({
    status: 'returned',
    deliveryFailure: { reasonCode: 'patient_refused', fault: 'patient', finalizedAt: now, disputed: false, pointsApplied: 3 },
    payment: { method: 'instapay', status: 'receipt_confirmed', refund: { state: 'refund_due_minus_delivery_fee', amount: 50, at: now } },
  });
  const d = planDisputeDelivery({ order, trust, note: 'المندوب ما جاش أصلًا', now });
  assert.equal(d.trustDoc.points, 0);
  assert.equal(d.reviewDoc.state, 'pending_review');
  assert.equal(d.orderPatch.payment.refund.heldPendingReview, true);
  const cleared = planTrustReview({ trust: d.trustDoc, patientUid: 'pat1', decision: 'clear_dispute', orderId: 'o1', note: '', reviewerUid: 'admin1', now });
  assert.equal(cleared.points, 0);
  const upheld = planTrustReview({ trust: d.trustDoc, patientUid: 'pat1', decision: 'uphold_dispute', orderId: 'o1', note: '', reviewerUid: 'admin1', now });
  assert.equal(upheld.points, 3);
  const suspended = planTrustReview({ trust, patientUid: 'pat1', decision: 'suspend', orderId: '', note: 'مراجعة', reviewerUid: 'admin1', now });
  assert.equal(suspended.level, 'suspended');
  const reinstated = planTrustReview({ trust: suspended.trustDoc, patientUid: 'pat1', decision: 'reinstate', orderId: '', note: '', reviewerUid: 'admin1', now });
  assert.equal(reinstated.level, 'warning');
  assert.equal(trustStatusFor(trust, now).level, 'warning');
});

test('pending expiry: lazy, no points, refund; accept blocked after expiry', () => {
  const order = baseOrder({ expiresAt: now - 1000 });
  assert.equal(isPendingExpired(order, now), true);
  const r = planExpirePending({ order, trust: { ...emptyTrust('pat1', now), activeOrderIds: ['o1'] }, now });
  assert.equal(r.remoteStatus, 'expired');
  assert.equal(r.orderPatch.cancelledBy, 'system');
  assert.equal(r.trustDoc.points, 0);
  assert.throws(() => planExpirePending({ order: baseOrder({ expiresAt: now + PENDING_TTL_MS }), trust: null, now }),
    (e) => e.code === 'NOT_EXPIRED');
  assert.throws(() => planTrustedAcceptance({
    order: baseOrder({ expiresAt: now - 1000 }), privateData: priv({ a: shelf(100) }),
    publicPharmacy: null, mode: 'full', now, catalogue: {},
  }), (e) => e.code === 'ORDER_EXPIRED');
});

test('refund confirm: due -> refunded once; held refund blocked', () => {
  const order = baseOrder({
    status: 'returned',
    payment: { method: 'instapay', status: 'receipt_confirmed', refund: { state: 'refund_due', amount: 60, at: now } },
  });
  const r = planRefundConfirm({ order, now });
  assert.equal(r.orderPatch.payment.refund.state, 'refunded');
  assert.equal(planRefundConfirm({ order: { ...order, ...r.orderPatch }, now }).noop, true);
  const held = baseOrder({
    status: 'returned',
    payment: { method: 'instapay', status: 'receipt_confirmed', refund: { state: 'refund_due', amount: 60, heldPendingReview: true } },
  });
  assert.throws(() => planRefundConfirm({ order: held, now }), (e) => e.code === 'REFUND_HELD');
});

/* ---------- order creation policy stamps ---------- */
test('create body: contact/idempotency/rxConfirmed validated, smuggling rejected', () => {
  const body = {
    pharmacyId: 'ph1', items: [{ medId: 'a', unit: 'box', qty: 1 }],
    paymentMethod: 'cash',
    contact: { phone: '+201012345678', address: 'القاهرة مدينة نصر شارع النحاس عمارة 5' },
    idempotencyKey: 'checkout-abc123', rxConfirmed: true,
  };
  const input = validateOrderCreateBody(body);
  assert.equal(input.contact.phone, '01012345678');
  assert.equal(input.idempotencyKey, 'checkout-abc123');
  assert.throws(() => validateOrderCreateBody({ ...body, trustLevel: 'normal' }), (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validateOrderCreateBody({ ...body, contact: { phone: '123', address: 'عنوان طويل كفاية هنا' } }),
    (e) => e.code === 'PHONE_INVALID');
});

test('planOrderCreate stamps contact status, expiry, fingerprint, prepay, Rx confirmation', () => {
  const config = { salesSettings: { acceptingOrders: true, minimumOrderEgp: 0 }, featureFlags: {} };
  const commercePharmacy = {
    verificationStatus: 'verified', partnershipStatus: 'active', name: 'صيدلية',
    deliveryFee: 10, paymentMethods: { cash: true, instapay: true }, unitRules: {},
  };
  const catalogue = { a: { name: 'دواء', ingredient: 'pregabalin', price: 50, category: 'neurology_psychiatry' } };
  const input = validateOrderCreateBody({
    pharmacyId: 'ph1', items: [{ medId: 'a', unit: 'box', qty: 1 }],
    paymentMethod: 'instapay', rxConfirmed: true,
    contact: { phone: '01012345678', address: 'القاهرة مدينة نصر شارع النحاس عمارة 5' },
  });
  const { order } = planOrderCreate({
    uid: 'pat1', input, commercePharmacy, partner: null, config, catalogue,
    promo: null, paymentPrivate: { instapayId: 'pharmacy@instapay' },
    prescriptionThread: null, now, orderId: 'DW-1',
    contact: input.contact, phoneVerified: true,
    trustGate: { prepayRequired: true }, fingerprint: 'fp1',
  });
  assert.equal(order.contactStatus, 'saved');
  assert.equal(order.contactPhoneVerified, true);
  assert.equal(order.expiresAt, now + PENDING_TTL_MS);
  assert.equal(order.fingerprint, 'fp1');
  assert.equal(order.payment.prepayRequired, true);
  assert.equal(order.prescriptionReviewRequired, true);
  assert.equal(order.prescriptionConfirmation.patientConfirmedAt, now);
  // Contact never rides on the order document.
  assert.equal(order.phone, undefined);
  assert.equal(order.address, undefined);
});

/* ---------- handler authorization + atomic side writes ---------- */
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

test('handler: patient cancel own only; failed delivery pharmacy/courier only; trust+order atomic', async () => {
  resetRateLimitsForTests();
  const { pair, jwk, pem } = await makeKeys();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem, project_id: 'dawaya-staging-962ea',
    }),
  };
  const docs = {
    'commerceOrders/o1': baseOrder(),
    'commercePharmacyPrivate/ph1': priv({ a: shelf(80) }),
    'commercePharmacies/ph1': { unitRules: {} },
    'commercePatientTrust/pat1': { ...emptyTrust('pat1', now), activeOrderIds: ['o1'] },
    'commerceOrderContacts/o1': {
      orderId: 'o1', patientUid: 'pat1', pharmacyId: 'ph1',
      phone: '01012345678', address: 'القاهرة مدينة نصر شارع النحاس', addressVersion: 1,
    },
    'roles/pharm1': { role: 'pharmacist', pharmacyId: 'ph1' },
    'roles/admin1': { role: 'admin' },
    'roles/courier1': { role: 'courier' },
  };
  const commits = [];
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    const host = new URL(u).hostname;
    if (host === 'www.googleapis.com') return { ok: true, json: async () => ({ keys: [{ kid: 'test-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (host === 'oauth2.googleapis.com') return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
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
    const resp = await handleOrderFlow(kind, { request, env, params: { orderId: 'o1' } }, fetchFn);
    return { status: resp.status, data: await resp.json() };
  };

  // Wrong patient / pharmacy / admin cannot cancel the patient's order.
  for (const uid of ['pat2', 'pharm1', 'admin1'])
    assert.equal((await call('patient-cancel', uid, {})).status, 403, uid);
  assert.equal(commits.length, 0);
  const cancelled = await call('patient-cancel', 'pat1', { reason: 'غيرت رأيي' });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.status, 'cancelled');
  // Order + trust record committed atomically.
  assert.equal(commits[0].writes.length, 2);
  assert.match(commits[0].writes[1].update.name, /commercePatientTrust\/pat1/);

  // Failed delivery: patient/admin denied; assigned courier allowed.
  docs['commerceOrders/o1'] = baseOrder({
    status: 'picked_up', deducted: true, courierUid: 'courier1',
    items: [{ medId: 'a', medName: 'أ', qty: 1, unit: 'box', unitPrice: 50, availability: 'available', deducted: true, returnedQty: 0, restockedQty: 0 }],
  });
  const fdBody = { reasonCode: 'patient_unreachable', action: 'return', callAttempts: 2 };
  assert.equal((await call('failed-delivery', 'pat1', fdBody)).status, 403);
  assert.equal((await call('failed-delivery', 'admin1', fdBody)).status, 403);
  const fd = await call('failed-delivery', 'courier1', fdBody);
  assert.equal(fd.status, 200);
  assert.equal(fd.data.status, 'returned');
  const lastCommit = commits[commits.length - 1];
  const names = lastCommit.writes.map((w) => w.update.name);
  assert.ok(names.some((n) => n.includes('commerceOrders/o1')));
  assert.ok(names.some((n) => n.includes('commercePatientTrust/pat1')));
  assert.ok(names.some((n) => n.includes('commercePharmacyPrivate/ph1')));

  // Address edit after dispatch is frozen even for the own patient.
  const frozen = await call('address-edit', 'pat1', { phone: '01012345678', address: 'القاهرة المعادي شارع 9 عمارة 3' });
  assert.equal(frozen.status, 409);
  assert.equal(frozen.data.error, 'ADDRESS_FROZEN');
});
