import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planCustomerDecision, planNotReceived, planPharmacyReturn, planPharmacyCancel,
  validateCustomerDecisionBody, validateReasonBody, handleOrderFlow,
  encodeFields, resetRateLimitsForTests, ingredientsMatch,
} from '../functions/_orderFlowCore.js';
import { planTrustedAcceptance, validateAcceptBody } from '../functions/api/pharmacy/orders/[orderId]/accept.js';
import { customerDecisionViaTrustedWorker, pharmacyReturnViaTrustedWorker } from '../trustedOrderAcceptClient.ts';

const now = 1700000000000;
const shelf = (tabs) => ({ shelfUnits: tabs, warehouseBoxes: 0, outOfStock: false });
const priv = (inventories) => ({ inventories, stockLedger: [] });

const catalogue = {
  a: { name: 'أصلي أ', ingredient: 'Paracetamol', price: 50, form: 'tablet', route: 'oral', strength: '500mg' },
  b: { name: 'بديل ب', ingredient: 'paracetamol', price: 65, form: 'tablet', route: 'oral', strength: '0.5 g' },
  c: { name: 'مختلف ج', ingredient: 'Ibuprofen', price: 40, form: 'tablet', route: 'oral', strength: '500mg' },
  d: { name: 'من غير مادة', ingredient: '', price: 30, form: 'tablet', route: 'oral', strength: '500mg' },
};

/* ---------- accept: alternative validation / pricing / no deduction ---------- */
const acceptOrder = (items, extra = {}) => ({
  id: 'o1', pharmacyId: 'ph1', status: 'pending', items,
  subtotal: 100, discount: 0, deliveryFee: 10, ...extra,
});

test('accept alternative: catalogue snapshot, price diff, NOT deducted/charged, provisional totals', () => {
  const items = [
    { medId: 'a', medName: 'أصلي أ', qty: 2, unit: 'box', unitPrice: 50 },
    { medId: 'x', medName: 'ناقص', qty: 1, unit: 'box', unitPrice: 20 },
  ];
  const r = planTrustedAcceptance({
    order: acceptOrder(items),
    privateData: priv({ a: shelf(100), b: shelf(100), x: shelf(100) }),
    publicPharmacy: null, mode: 'partial', now, catalogue,
    decisions: [
      { medId: 'a', availability: 'alternative', alternativeMedId: 'b' },
      { medId: 'x', availability: 'unavailable' },
    ],
  });
  assert.equal(r.remoteStatus, 'awaiting_customer');
  assert.equal(r.orderPatch.customerApproval, 'pending');
  // Alternative medicine b is NOT deducted; unavailable x is not either.
  assert.deepEqual(r.inventoryEntries, {});
  assert.equal(r.orderPatch.deducted, false);
  const line = r.orderPatch.items[0];
  assert.deepEqual(line.alternative, { medId: 'b', name: 'بديل ب', unitPrice: 65, qty: 2, unit: 'box', deducted: false, ingredient: 'paracetamol', form: 'tablet', route: 'oral', strength: '0.5 g' });
  assert.equal(line.alternativeName, 'بديل ب');
  assert.equal(line.unitPrice, 50); // original price kept for the diff
  assert.equal(line.deducted, false);
  // Provisional: 2x65 alternative + 10 delivery; available subtotal 0.
  assert.equal(r.orderPatch.totalsProvisional, true);
  assert.equal(r.orderPatch.availableSubtotal, 0);
  assert.equal(r.orderPatch.alternativeSubtotal, 130);
  assert.equal(r.orderPatch.subtotal, 130);
  assert.equal(r.orderPatch.provisionalTotal, 140);
  assert.equal(r.orderPatch.total, 140);
});

test('accept alternative: available lines still deduct, alternative does not', () => {
  const items = [
    { medId: 'a', medName: 'أصلي أ', qty: 1, unit: 'box', unitPrice: 50 },
    { medId: 'a', medName: 'أصلي أ', qty: 1, unit: 'box', unitPrice: 50 },
  ];
  const r = planTrustedAcceptance({
    order: acceptOrder(items),
    privateData: priv({ a: shelf(100), b: shelf(100) }),
    publicPharmacy: null, mode: 'partial', now, catalogue,
    decisions: [
      { medId: 'a', availability: 'available' },
      { medId: 'a', availability: 'alternative', alternativeMedId: 'b' },
    ],
  });
  assert.equal(r.inventoryEntries.a.shelfUnits, 80); // one box only
  assert.equal(r.inventoryEntries.b, undefined);
  assert.equal(r.orderPatch.items[0].deducted, true);
  assert.equal(r.orderPatch.items[1].deducted, false);
  assert.equal(r.orderPatch.availableSubtotal, 50);
  assert.equal(r.orderPatch.alternativeSubtotal, 65);
});

test('accept alternative: ingredient mismatch / unknown alt / free-text / tampered decision rejected', () => {
  const items = [{ medId: 'a', medName: 'أصلي أ', qty: 1, unit: 'box', unitPrice: 50 }];
  const base = { order: acceptOrder(items), privateData: priv({ a: shelf(100) }), publicPharmacy: null, mode: 'partial', now, catalogue };
  assert.throws(() => planTrustedAcceptance({ ...base, decisions: [{ availability: 'alternative', alternativeMedId: 'c' }] }),
    (e) => e.code === 'ALTERNATIVE_MISMATCH');
  assert.throws(() => planTrustedAcceptance({ ...base, decisions: [{ availability: 'alternative', alternativeMedId: 'zzz' }] }),
    (e) => e.code === 'ALTERNATIVE_NOT_FOUND');
  assert.throws(() => planTrustedAcceptance({ ...base, decisions: [{ availability: 'alternative', alternativeName: 'بديل ب' }] }),
    (e) => e.code === 'ALTERNATIVE_MED_ID_REQUIRED');
  assert.throws(() => planTrustedAcceptance({ ...base, decisions: [{ medId: 'other', availability: 'alternative', alternativeMedId: 'b' }] }),
    (e) => e.code === 'ORDER_CHANGED');
  assert.throws(() => validateAcceptBody({ decisions: [{ availability: 'alternative', alternativeMedId: 'b', qty: 99 }] }),
    (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validateAcceptBody({ decisions: [{ availability: 'alternative', alternativeMedId: 'b', unitPrice: 1 }] }),
    (e) => e.code === 'INVALID_INPUT');
  // Unknown ingredient/form/route/strength on either side: rejected
  // (fail closed — equivalence must be proven, not assumed).
  assert.throws(() => planTrustedAcceptance({ ...base, decisions: [{ availability: 'alternative', alternativeMedId: 'd' }] }),
    (e) => e.code === 'ALTERNATIVE_MISMATCH');
  assert.equal(ingredientsMatch('Paracetamol+Caffeine', 'caffeine + paracetamol'), true);
  assert.equal(ingredientsMatch('', 'paracetamol'), null);
});

/* ---------- customer decision ---------- */
const awaitingOrder = (extra = {}) => ({
  id: 'o2', pharmacyId: 'ph1', patientUid: 'pat1', status: 'awaiting_customer',
  customerApproval: 'pending', deducted: true,
  items: [
    { medId: 'a', medName: 'أ', qty: 1, unit: 'box', unitPrice: 50, availability: 'available', deducted: true, returnedQty: 0 },
    { medId: 'x', medName: 'س', qty: 1, unit: 'box', unitPrice: 50, availability: 'alternative', deducted: false, returnedQty: 0,
      alternativeName: 'بديل ب', alternative: { medId: 'b', name: 'بديل ب', unitPrice: 65, qty: 1, unit: 'box', deducted: false } },
    { medId: 'u', medName: 'ناقص', qty: 1, unit: 'box', unitPrice: 20, availability: 'unavailable', deducted: false, returnedQty: 0 },
  ],
  subtotal: 115, discount: 0, deliveryFee: 10, total: 125, collectedCash: 125,
  totalsProvisional: true, provisionalTotal: 125, ...extra,
});

test('approve deducts alternative exactly once, final totals incl. price diff', () => {
  const r = planCustomerDecision({
    order: awaitingOrder(), privateData: priv({ a: shelf(80), b: shelf(100) }),
    publicPharmacy: null, decision: 'approve', now,
  });
  assert.equal(r.remoteStatus, 'partial_ready'); // unavailable line remains
  assert.equal(r.inventoryEntries.b.shelfUnits, 80);
  assert.equal(r.inventoryEntries.a, undefined); // already deducted at accept
  assert.equal(r.orderPatch.items[1].alternative.deducted, true);
  assert.equal(r.orderPatch.customerApproval, 'approved');
  assert.equal(r.orderPatch.customerDecidedAt, now);
  assert.equal(r.orderPatch.totalsProvisional, false);
  assert.equal(r.orderPatch.subtotal, 115); // 50 available + 65 alternative
  assert.equal(r.orderPatch.total, 125);
  assert.equal(r.stockLedger[0].id, 'mv-srv-alt-approve-o2-b');
  // Duplicate approve after commit: already no-op, no second deduction.
  const after = { ...awaitingOrder(), ...r.orderPatch };
  const dup = planCustomerDecision({
    order: after, privateData: priv({ a: shelf(80), b: shelf(80) }),
    publicPharmacy: null, decision: 'approve', now: now + 1,
  });
  assert.equal(dup.noop, true);
  assert.deepEqual(dup.inventoryEntries, {});
  // Opposite decision afterwards: 409.
  assert.throws(() => planCustomerDecision({
    order: after, privateData: priv({}), publicPharmacy: null, decision: 'decline', now,
  }), (e) => e.code === 'ALREADY_DECIDED' && e.status === 409);
});

test('approve with all lines fulfilled goes ready; insufficient alt stock 409 fail-closed', () => {
  const order = awaitingOrder();
  order.items = order.items.slice(0, 2);
  const r = planCustomerDecision({
    order, privateData: priv({ a: shelf(80), b: shelf(100) }),
    publicPharmacy: null, decision: 'approve', now,
  });
  assert.equal(r.remoteStatus, 'ready');
  assert.throws(() => planCustomerDecision({
    order: awaitingOrder(), privateData: priv({ a: shelf(80), b: shelf(10) }),
    publicPharmacy: null, decision: 'approve', now,
  }), (e) => e.code === 'INSUFFICIENT_STOCK' && e.status === 409);
  assert.throws(() => planCustomerDecision({
    order: awaitingOrder(), privateData: priv({ a: shelf(80) }),
    publicPharmacy: null, decision: 'approve', now,
  }), (e) => e.code === 'INSUFFICIENT_STOCK');
});

test('decline restores deducted available lines exactly once, alternative untouched', () => {
  const r = planCustomerDecision({
    order: awaitingOrder(), privateData: priv({ a: shelf(80), b: shelf(100) }),
    publicPharmacy: null, decision: 'decline', now,
  });
  assert.equal(r.remoteStatus, 'customer_declined');
  assert.equal(r.inventoryEntries.a.shelfUnits, 100); // box back
  assert.equal(r.inventoryEntries.b, undefined);
  assert.equal(r.orderPatch.stockRestoreAppliedAt, now);
  assert.equal(r.orderPatch.total, 0);
  assert.equal(r.orderPatch.collectedCash, 0);
  assert.equal(r.orderPatch.provisionalTotal, 125);
  assert.equal(r.stockLedger[0].id, 'mv-srv-decline-o2-a');
  const after = { ...awaitingOrder(), ...r.orderPatch };
  const dup = planCustomerDecision({
    order: after, privateData: priv({ a: shelf(100) }),
    publicPharmacy: null, decision: 'decline', now: now + 1,
  });
  assert.equal(dup.noop, true);
  assert.deepEqual(dup.inventoryEntries, {});
});

test('decision body strict: tampered money/qty fields rejected', () => {
  assert.deepEqual(validateCustomerDecisionBody({ decision: 'approve' }), { decision: 'approve' });
  for (const body of [{ decision: 'approve', total: 1 }, { decision: 'approve', qty: 9 }, { decision: 'maybe' }, {}])
    assert.throws(() => validateCustomerDecisionBody(body), (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validateReasonBody({ reason: '  ' }), (e) => e.code === 'REASON_REQUIRED');
  assert.throws(() => validateReasonBody({ reason: 'x', unitPrice: 1 }), (e) => e.code === 'INVALID_INPUT');
});

/* ---------- not-received ---------- */
test('not-received records pending returnRequest, no stock change; duplicate noop; wrong status 409', () => {
  const order = { id: 'o3', pharmacyId: 'ph1', patientUid: 'pat1', status: 'delivered', items: [] };
  const r = planNotReceived({ order, reason: 'المندوب ما جاش', now });
  assert.deepEqual(r.orderPatch.returnRequest, { by: 'customer', reason: 'المندوب ما جاش', at: now, state: 'pending' });
  assert.deepEqual(r.inventoryEntries, {});
  const dup = planNotReceived({ order: { ...order, ...r.orderPatch }, reason: 'تاني', now: now + 1 });
  assert.equal(dup.noop, true);
  for (const status of ['pending', 'awaiting_customer', 'returned', 'cancelled'])
    assert.throws(() => planNotReceived({ order: { ...order, status }, reason: 'x', now }),
      (e) => e.code === 'INVALID_TRANSITION');
  for (const status of ['ready', 'partial_ready', 'picked_up', 'delivered'])
    assert.equal(planNotReceived({ order: { ...order, status }, reason: 'x', now }).noop, false);
});

/* ---------- pharmacy return ---------- */
const deliveredOrder = (extra = {}) => ({
  id: 'o4', pharmacyId: 'ph1', patientUid: 'pat1', status: 'delivered', deducted: true,
  items: [
    { medId: 'a', medName: 'أ', qty: 2, unit: 'box', unitPrice: 50, availability: 'available', deducted: true, returnedQty: 0 },
    { medId: 'x', medName: 'س', qty: 1, unit: 'box', unitPrice: 50, availability: 'alternative', deducted: false, returnedQty: 0,
      alternative: { medId: 'b', name: 'بديل ب', unitPrice: 65, qty: 1, unit: 'box', deducted: true } },
    { medId: 'u', medName: 'ناقص', qty: 1, unit: 'box', unitPrice: 20, availability: 'unavailable', deducted: false, returnedQty: 0 },
  ],
  subtotal: 165, discount: 0, deliveryFee: 10, total: 175, collectedCash: 175, ...extra,
});

test('pharmacy return restocks deducted fulfilled lines once, customer-visible reason', () => {
  const r = planPharmacyReturn({
    order: deliveredOrder({ returnRequest: { by: 'customer', reason: 'ما وصلش', at: now - 5, state: 'pending' } }),
    privateData: priv({ a: shelf(60), b: shelf(80) }),
    publicPharmacy: null, reason: 'العميل لم يستلم', now,
  });
  assert.equal(r.remoteStatus, 'returned');
  assert.equal(r.inventoryEntries.a.shelfUnits, 100); // 2 boxes back
  assert.equal(r.inventoryEntries.b.shelfUnits, 100); // alternative box back
  assert.equal(r.orderPatch.returnNote, 'العميل لم يستلم');
  assert.equal(r.orderPatch.returnReason, 'العميل لم يستلم');
  assert.equal(r.orderPatch.returnedAt, now);
  assert.equal(r.orderPatch.returnRequest.state, 'confirmed');
  assert.equal(r.orderPatch.collectedCash, 0);
  assert.deepEqual(r.stockLedger.map((e) => e.id).sort(), ['mv-srv-return-o4-a', 'mv-srv-return-o4-b']);
  const after = { ...deliveredOrder(), ...r.orderPatch };
  const dup = planPharmacyReturn({
    order: after, privateData: priv({ a: shelf(100), b: shelf(100) }),
    publicPharmacy: null, reason: 'تاني', now: now + 1,
  });
  assert.equal(dup.noop, true);
  assert.deepEqual(dup.inventoryEntries, {});
});

test('pharmacy return without prior customer request; cumulative delta after courier partial', () => {
  const r = planPharmacyReturn({
    order: deliveredOrder(), privateData: priv({ a: shelf(60), b: shelf(80) }),
    publicPharmacy: null, reason: 'مرتجع من الصيدلية', now,
  });
  assert.equal(r.remoteStatus, 'returned');
  // Courier partial return already restocked (stamp): confirming again is
  // a no-op — the units the customer kept never come back.
  const partial = deliveredOrder({ status: 'partial_return', stockReturnAppliedAt: now - 9 });
  partial.items[0] = { ...partial.items[0], returnedQty: 1 };
  const r2 = planPharmacyReturn({
    order: partial, privateData: priv({ a: shelf(80), b: shelf(80) }),
    publicPharmacy: null, reason: 'تأكيد المرتجع الجزئي', now,
  });
  assert.equal(r2.noop, true);
  assert.deepEqual(r2.inventoryEntries, {});
  // Partial return recorded but never restocked (no stamp): only the
  // recorded returnedQty comes back, status stays partial_return.
  const partial2 = deliveredOrder({ status: 'partial_return' });
  partial2.items[0] = { ...partial2.items[0], returnedQty: 1 };
  partial2.items[1] = { ...partial2.items[1], returnedQty: 0 };
  const r3 = planPharmacyReturn({
    order: partial2, privateData: priv({ a: shelf(60), b: shelf(80) }),
    publicPharmacy: null, reason: 'تأكيد المرتجع الجزئي', now,
  });
  assert.equal(r3.remoteStatus, 'partial_return');
  assert.equal(r3.inventoryEntries.a.shelfUnits, 80); // +1 returned box only
  assert.equal(r3.inventoryEntries.b, undefined);
});

test('pharmacy return rejects non-deducted and cancelled/awaiting orders', () => {
  const notDeducted = deliveredOrder({ deducted: false });
  notDeducted.items = notDeducted.items.map((it) => ({
    ...it, deducted: false,
    ...(it.alternative ? { alternative: { ...it.alternative, deducted: false } } : {}),
  }));
  assert.throws(() => planPharmacyReturn({
    order: notDeducted, privateData: priv({ a: shelf(100) }),
    publicPharmacy: null, reason: 'x', now,
  }), (e) => e.code === 'NOT_DEDUCTED' && e.status === 409);
  for (const status of ['cancelled', 'customer_declined', 'rejected', 'pending', 'awaiting_customer'])
    assert.throws(() => planPharmacyReturn({
      order: deliveredOrder({ status }), privateData: priv({ a: shelf(0) }),
      publicPharmacy: null, reason: 'x', now,
    }), (e) => e.code === 'INVALID_TRANSITION');
});

/* ---------- pharmacy cancel awaiting ---------- */
test('pharmacy cancel awaiting restores once with visible reason; duplicate noop; pending rejected', () => {
  const r = planPharmacyCancel({
    order: awaitingOrder(), privateData: priv({ a: shelf(80), b: shelf(100) }),
    publicPharmacy: null, reason: 'الصنف خلص من عندنا', now,
  });
  assert.equal(r.remoteStatus, 'cancelled');
  assert.equal(r.inventoryEntries.a.shelfUnits, 100);
  assert.equal(r.inventoryEntries.b, undefined);
  assert.equal(r.orderPatch.rejectionReason, 'الصنف خلص من عندنا');
  assert.equal(r.orderPatch.cancelReason, 'الصنف خلص من عندنا');
  assert.equal(r.orderPatch.cancelledBy, 'pharmacy');
  assert.equal(r.orderPatch.total, 0);
  const after = { ...awaitingOrder(), ...r.orderPatch };
  const dup = planPharmacyCancel({
    order: after, privateData: priv({ a: shelf(100) }),
    publicPharmacy: null, reason: 'تاني', now: now + 1,
  });
  assert.equal(dup.noop, true);
  assert.deepEqual(dup.inventoryEntries, {});
  assert.throws(() => planPharmacyCancel({
    order: { ...awaitingOrder(), status: 'pending' }, privateData: priv({}),
    publicPharmacy: null, reason: 'x', now,
  }), (e) => e.code === 'INVALID_TRANSITION');
});

/* ---------- client helpers ---------- */
test('client posts decision/return to trusted paths with bearer token only', async () => {
  const seen = [];
  const fetchFn = async (url, opts) => {
    seen.push({ url, opts });
    return { ok: true, status: 200, json: async () => ({ ok: true, status: 'partial_ready', message: 'تم' }) };
  };
  const r = await customerDecisionViaTrustedWorker({
    orderId: 'o/2', idToken: 'tok', decision: 'approve', baseUrl: 'https://s.example/', fetchFn,
  });
  assert.equal(r.ok, true);
  assert.equal(seen[0].url, 'https://s.example/api/orders/o%2F2/customer-decision');
  assert.deepEqual(JSON.parse(seen[0].opts.body), { decision: 'approve' });
  await pharmacyReturnViaTrustedWorker({
    orderId: 'o4', idToken: 'tok', reason: 'لم يستلم', baseUrl: 'https://s.example', fetchFn,
  });
  assert.equal(seen[1].url, 'https://s.example/api/pharmacy/orders/o4/return');
  assert.deepEqual(JSON.parse(seen[1].opts.body), { reason: 'لم يستلم' });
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

test('handler: wrong patient/pharmacy/owner/admin denied; own patient and assigned pharmacy allowed', async () => {
  resetRateLimitsForTests();
  const { pair, jwk, pem } = await makeKeys();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem, project_id: 'dawaya-staging-962ea',
    }),
  };
  const docs = {
    'commerceOrders/o2': awaitingOrder(),
    'commercePharmacyPrivate/ph1': priv({ a: shelf(80), b: shelf(100) }),
    'commercePharmacies/ph1': { unitRules: {} },
    'roles/pharm1': { role: 'pharmacist', pharmacyId: 'ph1' },
    'roles/pharm2': { role: 'pharmacist', pharmacyId: 'ph2' },
    'roles/admin1': { role: 'admin' },
    'roles/owner1': { role: 'owner' },
  };
  const commits = [];
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('securetoken@system')) return { ok: true, json: async () => ({ keys: [{ kid: 'test-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (u.includes('oauth2.googleapis.com')) return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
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
    const resp = await handleOrderFlow(kind, { request, env, params: { orderId: 'o2' } }, fetchFn);
    return { status: resp.status, data: await resp.json() };
  };

  // Wrong patient, pharmacy member, admin, owner: all denied on decision.
  for (const uid of ['pat2', 'pharm1', 'admin1', 'owner1']) {
    const r = await call('customer-decision', uid, { decision: 'approve' });
    assert.equal(r.status, 403, uid);
  }
  // Tampered body from the right patient: 400, nothing committed.
  const tampered = await call('customer-decision', 'pat1', { decision: 'approve', total: 1 });
  assert.equal(tampered.status, 400);
  assert.equal(commits.length, 0);
  // Own patient approves: commits order + private doc + permanent
  // stock-movement ledger entry atomically.
  const ok = await call('customer-decision', 'pat1', { decision: 'approve' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.status, 'partial_ready');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].writes.length, 3);
  assert.match(commits[0].writes[2].update.name, /commerceStockMovements\/ph1\/entries\//);
  assert.deepEqual(commits[0].writes[2].currentDocument, { exists: false });

  // Pharmacy cancel: wrong pharmacy / admin / owner / patient denied.
  for (const uid of ['pharm2', 'admin1', 'owner1', 'pat1']) {
    const r = await call('pharmacy-cancel', uid, { reason: 'سبب' });
    assert.equal(r.status, 403, uid);
  }
  const cancel = await call('pharmacy-cancel', 'pharm1', { reason: 'خلص الصنف' });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.status, 'cancelled');

  // Not-received: only own patient.
  docs['commerceOrders/o2'] = { ...awaitingOrder(), status: 'delivered', customerApproval: 'approved' };
  assert.equal((await call('not-received', 'admin1', { reason: 'x' })).status, 403);
  const nr = await call('not-received', 'pat1', { reason: 'ما وصلش' });
  assert.equal(nr.status, 200);
});

test('accept body: decisions without mode infer partial (pharmacy-app payload), bare body is full', () => {
  // Regression: pharmacy app sent {decisions} only; server defaulted to
  // 'full' and forced every line available, dropping alternatives.
  assert.equal(validateAcceptBody({ decisions: [{ medId: 'a', availability: 'alternative', alternativeMedId: 'b' }] }).mode, 'partial');
  assert.equal(validateAcceptBody({ decisions: [{ medId: 'a', availability: 'unavailable' }] }).mode, 'partial');
  assert.equal(validateAcceptBody({}).mode, 'full');
  assert.equal(validateAcceptBody({ mode: 'full', decisions: [{ medId: 'a', availability: 'available' }] }).mode, 'full');
});
