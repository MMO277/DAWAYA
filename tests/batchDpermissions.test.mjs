// Batch D (2026-12-23): Dawaya Pharmacies permission matrix mirrored
// server-side — trusted-endpoint role gates + firestore.rules guards.
// Run: node --test tests/batchDpermissions.test.mjs
// Rules behaviour itself is exercised adversarially in
// tests/firestore-rules-reconciled.test.mjs (emulator only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  handleOrderFlow, encodeFields, resetRateLimitsForTests,
} from '../functions/_orderFlowCore.js';

const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const block = (start, end) => {
  const a = rules.indexOf(start); const b = rules.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `rules block ${start}`);
  return rules.slice(a, b);
};

test('rules: private doc strict-staff read, no courier/admin/list/delete, linking split out', () => {
  const priv = block('match /commercePharmacyPrivate/{pharmacyId}',
    '// ── Pharmacy-system linking');
  assert.match(priv, /allow get: if isPharmacyMemberStrict\(pharmacyId\)/);
  assert.match(priv, /!\('linking' in resource\.data\)/); // legacy linking owner-only
  assert.match(priv, /allow list: if false/);
  assert.match(priv, /allow delete: if false/);
  assert.doesNotMatch(priv, /courierEmails.*in resource|isAdmin\(\)\s*\n?\s*\|\| isPharmacyMember/);
  assert.match(priv, /isPharmacyManagerOrOwnerStrict\(pharmacyId\)/); // daily write
  assert.match(priv, /pharmacistClinicalInventoryUpdate\(\)/); // clinical-only
  const linking = block('match /commercePharmacyLinkingPrivate/{pharmacyId}',
    '// ── Payment account identifiers');
  assert.match(linking, /allow get: if isPharmacyOwnerStrict\(pharmacyId\)/);
  assert.match(linking, /allow create, update: if isPharmacyOwnerStrict\(pharmacyId\)/);
  assert.doesNotMatch(linking, /ManagerOrOwner|isAdmin/);
});

test('rules: commercePharmacies field categories + promos owner/manager + revocation', () => {
  const pharm = block('match /commercePharmacies/{pharmacyId}',
    '// ── Staff bindings');
  assert.match(pharm, /'operatingStatus', 'prepMinutes', 'updatedAt'/);
  assert.match(pharm, /isPharmacyDeciderStrict/);
  assert.match(pharm, /'deliveryFee'/);
  assert.match(rules, /d\.deliveryFee <= 500/);
  assert.match(rules, /!\('linking' in d\)/);
  const promos = block('match /commercePromos/{code}', 'match /commerceInbox');
  assert.match(promos, /isPharmacyManagerOrOwnerStrict\(request\.resource\.data\.scope\)/);
  assert.match(promos, /isPharmacyManagerOrOwnerStrict\(resource\.data\.scope\)/);
  assert.doesNotMatch(promos, /usedCount.*\+ 1/); // no client redeem increment
  assert.match(promos, /get\('usedCount', 0\) == resource\.data\.get\('usedCount', 0\)/);
  // Revocation + explicit roles + verified-email binding.
  assert.match(rules, /function isRevoked\(\)/);
  assert.match(rules, /get\('active', true\) == false/);
  assert.match(rules, /email_verified == true/);
  assert.match(rules, /function validExplicitRoleDoc/);
  const staff = block('match /commerceStaffRoles/{emailKey}',
    '// ── The pharmacy\'s own business data');
  assert.doesNotMatch(staff, /role in \['',/); // no empty-role binding
  // Rx pharmacy-app transaction shapes are rule-legal; employee may
  // not stamp pharmacistReadAt at all (view-only, 2026-12-25).
  const rx = block('match /commerceRxThreads/{rxId}',
    '// Per-user promo redemption');
  assert.match(rx, /'pharmacistLastReplyAt'/);
  assert.match(rx, /'pharmacistReadAt'/);
  assert.match(rx, /appendOnlyMessages\(resource\.data\.get\('messages', \[\]\),\s*\n?\s*request\.resource\.data\.messages, 'pharmacist'\)/);
  assert.doesNotMatch(rx, /\['employee', 'pharmacy_employee'\]/);
  // Atomic payment save: getAfter consistency both directions.
  assert.match(rules, /function paymentFlagsConsistentAfter/);
  assert.match(rules, /function paymentPrivateConsistentAfter/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/commercePharmacyPaymentPrivate/);
  assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/commercePharmacies/);
  // Employee order progress only.
  const upd = block('function pharmacyOrderUpdate()', 'function courierOrderUpdate()');
  assert.match(upd, /\['employee', 'pharmacy_employee'\]\)/);
  assert.match(upd, /hasOnly\(\['status', 'pickedUpAt', 'deliveredAt',/);
});

/* ---------- trusted endpoint role gates (fake Firestore, real RSA) ---------- */
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
async function harness() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem, project_id: 'dawaya-staging-962ea',
    }),
  };
  const docs = {};
  const commits = [];
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (new URL(u).hostname === 'www.googleapis.com') return { ok: true, json: async () => ({ keys: [{ kid: 'test-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (new URL(u).hostname === 'oauth2.googleapis.com') return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (u.endsWith(':commit')) { commits.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({}) }; }
    const path = decodeURIComponent(u.split('/documents/')[1] || '');
    if (docs[path]) return { ok: true, status: 200, json: async () => ({ name: `projects/x/documents/${path}`, updateTime: 't1', fields: encodeFields(docs[path]) }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const call = async (kind, uid, body = {}, claimsExtra = {}) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid: 'test-kid', typ: 'JWT' })));
    const payload = b64u(new TextEncoder().encode(JSON.stringify({
      sub: uid, aud: 'dawaya-staging-962ea',
      iss: 'https://securetoken.google.com/dawaya-staging-962ea',
      iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10, ...claimsExtra,
    })));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${payload}`));
    const request = new Request('https://dawaya-staging.pages.dev/api/x', {
      method: 'POST',
      headers: { Authorization: `Bearer ${head}.${payload}.${b64u(new Uint8Array(sig))}`, 'Content-Type': 'application/json', Origin: 'https://dawaya.online' },
      body: JSON.stringify(body),
    });
    const resp = await handleOrderFlow(kind, { request, env, params: { orderId: 'o2' } }, fetchFn);
    return resp.status;
  };
  return { docs, commits, call };
}

const readyOrder = (extra = {}) => ({
  id: 'o2', pharmacyId: 'ph1', patientUid: 'pat1', status: 'ready',
  deducted: true, items: [{ medId: 'a', medName: 'A', qty: 1, unit: 'box', unitPrice: 50, deducted: true, returnedQty: 0 }],
  subtotal: 50, discount: 0, deliveryFee: 10, total: 60, collectedCash: 60,
  payment: { method: 'vodafone_cash', status: 'transfer_reported' },
  ...extra,
});

test('endpoints: employee cannot cancel/return/confirm/verify; role matrix per kind', async () => {
  resetRateLimitsForTests();
  const { docs, commits, call } = await harness();
  docs['commercePharmacyPrivate/ph1'] = { inventories: { a: { shelfUnits: 80, warehouseBoxes: 0, outOfStock: false } }, stockLedger: [] };
  docs['commerceOrderPaymentProofs/o2'] = {
    orderId: 'o2', pharmacyId: 'ph1', patientUid: 'pat1', method: 'vodafone_cash',
    amountDue: 60, imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==/9k=',
    status: 'submitted', submittedAt: 1, updatedAt: 1,
  };
  docs['commercePharmacies/ph1'] = { unitRules: {} };
  docs['roles/emp1'] = { role: 'employee', pharmacyId: 'ph1' };
  docs['roles/emp2'] = { role: 'pharmacy_employee', pharmacyId: 'ph1' };
  docs['roles/pharm1'] = { role: 'pharmacist', pharmacyId: 'ph1' };
  docs['roles/mgr1'] = { role: 'pharmacy_manager', pharmacyId: 'ph1' };
  docs['roles/own1'] = { role: 'pharmacy_owner', pharmacyId: 'ph1' };
  docs['roles/dead1'] = { role: 'pharmacy_manager', pharmacyId: 'ph1', active: false };
  docs['roles/cour1'] = { role: 'courier', active: false };

  for (const uid of ['emp1', 'emp2', 'dead1']) {
    docs['commerceOrders/o2'] = readyOrder({ status: 'awaiting_customer' });
    assert.equal(await call('pharmacy-cancel', uid, { reason: 'x' }), 403, `cancel ${uid}`);
    docs['commerceOrders/o2'] = readyOrder();
    assert.equal(await call('pharmacy-return', uid, { reason: 'x' }), 403, `return ${uid}`);
    docs['commerceOrders/o2'] = readyOrder();
    assert.equal(await call('payment-confirm', uid), 403, `pay ${uid}`);
    docs['commerceOrders/o2'] = readyOrder({ status: 'pending', prescriptionReviewRequired: true });
    assert.equal(await call('prescription-verify', uid, { reason: 'x' }), 403, `rx ${uid}`);
  }
  assert.equal(commits.length, 0);

  // Pharmacist decides + verifies Rx, but never confirms payment.
  docs['commerceOrders/o2'] = readyOrder();
  assert.equal(await call('payment-confirm', 'pharm1'), 403);
  docs['commerceOrders/o2'] = readyOrder({ status: 'pending', prescriptionReviewRequired: true });
  assert.equal(await call('prescription-verify', 'pharm1', { reason: 'checked' }), 200);
  // Manager confirms payment, but has no verifyRx in the matrix.
  docs['commerceOrders/o2'] = readyOrder({ status: 'pending', prescriptionReviewRequired: true });
  assert.equal(await call('prescription-verify', 'mgr1', { reason: 'checked' }), 403);
  docs['commerceOrders/o2'] = readyOrder();
  assert.equal(await call('payment-confirm', 'mgr1'), 200);
  // Owner does both.
  docs['commerceOrders/o2'] = readyOrder({ status: 'pending', prescriptionReviewRequired: true });
  assert.equal(await call('prescription-verify', 'own1', { reason: 'checked' }), 200);
  // Verified-email staff binding with explicit manager role confirms;
  // unverified email and role-less binding grant nothing.
  docs['commerceStaffRoles/bound@test.local'] =
    { email: 'bound@test.local', role: 'pharmacy_manager', pharmacyId: 'ph1', active: true };
  docs['commerceStaffRoles/norole@test.local'] =
    { email: 'norole@test.local', pharmacyId: 'ph1', active: true };
  docs['commerceOrders/o2'] = readyOrder();
  assert.equal(await call('payment-confirm', 'bound-uid', {},
    { email: 'bound@test.local', email_verified: true }), 200);
  docs['commerceOrders/o2'] = readyOrder();
  assert.equal(await call('payment-confirm', 'bound-uid', {},
    { email: 'bound@test.local', email_verified: false }), 403);
  docs['commerceOrders/o2'] = readyOrder();
  assert.equal(await call('payment-confirm', 'norole-uid', {},
    { email: 'norole@test.local', email_verified: true }), 403);
  // Proof decision is owner/manager only, like payment confirmation.
  docs['commerceOrders/o2'] = readyOrder();
  assert.equal(await call('payment-proof-decision', 'emp1', { decision: 'reject', reason: 'x' }), 403);
  assert.equal(await call('payment-proof-decision', 'pharm1', { decision: 'reject', reason: 'x' }), 403);
  docs['commerceOrders/o2'] = readyOrder();
  assert.equal(await call('payment-proof-decision', 'mgr1', { decision: 'needs_clearer', reason: 'أوضح' }), 200);
  // Deactivated courier cannot record a return even when assigned.
  docs['commerceOrders/o2'] = readyOrder({ status: 'picked_up', courierUid: 'cour1' });
  assert.equal(await call('courier-return', 'cour1', { reason: 'x', lines: [{ index: 0, returnedQty: 1 }] }), 403);
});
