// Adversarial Firestore rules tests for the repo firestore.rules.
// EMULATOR ONLY — never point this at staging/production projects.
// Requires: JDK 17+, firebase-tools, @firebase/rules-unit-testing, firebase.
// Run:
//   firebase emulators:exec --only firestore,auth --project demo-dawaya-rules \
//     "node tests/firestore-rules-reconciled.test.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds }
  from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs }
  from 'firebase/firestore';

const testEnv = await initializeTestEnvironment({
  projectId: 'demo-dawaya-rules',
  firestore: {
    rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
    host: '127.0.0.1', port: 8080,
  },
});

const order = (over = {}) => ({
  patientUid: 'patient-a', uid: 'patient-a', pharmacyId: 'pharm-a',
  status: 'pending', items: [{ medId: 'eg-2', qty: 1, unit: 'box' }],
  subtotal: 100, discount: 0, deliveryFee: 20, total: 120, chat: [],
  createdAt: 1, updatedAt: 1, ...over,
});

await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const seed = [
    ['roles/patient-a', { role: 'customer' }],
    ['roles/patient-b', { role: 'customer' }],
    ['roles/staff-a', { role: 'pharmacist', pharmacyId: 'pharm-a' }],
    ['roles/staff-b', { role: 'pharmacist', pharmacyId: 'pharm-b' }],
    ['roles/manager-a', { role: 'pharmacy_manager', pharmacyId: 'pharm-a' }],
    ['roles/owner-x', { role: 'owner' }],
    ['roles/admin-x', { role: 'admin' }],
    ['roles/courier-x', { role: 'courier' }],
    ['commerceConfig/global', { salesSettings: {
      acceptingOrders: true, cashOnDeliveryEnabled: true,
      minimumOrderEgp: 0, deliveryFeeOverrideEgp: 20 } }],
    ['commercePharmacies/pharm-a', { deliveryFee: 20, verificationStatus: 'pending', partnershipStatus: 'pending',
      paymentMethods: { cash: true, vodafone_cash: true, instapay: false } }],
    ['commercePharmacyPaymentPrivate/pharm-a', { pharmacyId: 'pharm-a', vodafoneCashNumber: '01012345678', instapayId: '', accountName: 'Pharmacy A' }],
    ['commerceOrderPayments/o-ready', { orderId: 'o-ready', pharmacyId: 'pharm-a', patientUid: 'patient-a', method: 'vodafone_cash', identifier: '01012345678' }],
    ['commercePharmacyPrivate/pharm-a', { inventories: {} }],
    ['commerceOrders/o-pending', order()],
    ['commerceOrders/o-awaiting', order({ status: 'awaiting_customer', deducted: true })],
    ['commerceOrders/o-ready', order({ status: 'ready', deducted: true, courierUid: 'courier-x' })],
    ['commerceOrderContacts/o-ready', { patientUid: 'patient-a', orderId: 'o-ready', pharmacyId: 'pharm-a', phone: '01000000000', address: 'x' }],
    ['commerceRxThreads/rx-1', { patientUid: 'patient-a', pharmacyId: 'pharm-a', messages: [] }],
    ['commerceInbox/m-1', { targetPatientUid: 'patient-a', pharmacyId: 'pharm-a', title: 't' }],
    ['partnerOrders/po-1', { userId: 'patient-a', partnerId: 'pharm-a', patientPhone: '01000000000', status: 'new_order' }],
    // partners/settings read tightening (2026-12-23 allowlists).
    ['partners/pharm-a', { nameAr: 'A', nameEn: 'A', ownerUid: 'someone-else',
      partnershipStatus: 'pending', publicationStatus: 'draft', visibilityStatus: 'hidden',
      verificationStatus: 'pending' }],
    ['partners/pharm-published', { nameAr: 'P', nameEn: 'P', ownerUid: 'someone-else',
      partnershipStatus: 'active', publicationStatus: 'published', visibilityStatus: 'visible',
      verificationStatus: 'verified' }],
    ['partners/pharm-hidden', { nameAr: 'H', nameEn: 'H', ownerUid: 'someone-else',
      partnershipStatus: 'active', publicationStatus: 'published', visibilityStatus: 'hidden',
      verificationStatus: 'verified' }],
    ['pharmacies/pharm-a', { status: 'pending', ownerUid: 'someone-else', licenseNumber: 'L1' }],
    ['partnerBranches/branch-a', { partnerId: 'pharm-a', published: true }],
    ['settings/public', { showUnreviewed: false }],
    ['settings/ai_config', { provider: 'x' }],
    ['system_config/app_update', { version: '1' }],
    ['system_config/ai_settings', { keys: 'secret' }],
    ['system_config/ai_secrets', { keys: 'secret' }],
    ['systemSettings/drug_images_overrides', {}],
    ['systemSettings/egypt_geography_hierarchy', {}],
    ['systemSettings/ai_runtime', { keys: 'secret' }],
    ['systemSettings/verified_accounts_index', {}],
    ['platform_settings/pricing_and_promos', {}],
    ['platform_settings/internal_costs', {}],
  ];
  for (const [path, data] of seed) await setDoc(doc(db, path), data);
});

const as = (uid, email) =>
  testEnv.authenticatedContext(uid, email ? { email } : {}).firestore();
const patientA = as('patient-a'), patientB = as('patient-b');
const staffA = as('staff-a'), staffB = as('staff-b'), managerA = as('manager-a');
const owner = as('owner-x'), admin = as('admin-x'), courier = as('courier-x');
const anon = testEnv.unauthenticatedContext().firestore();

let n = 0; const ok = async (p) => { n++; await assertSucceeds(p); };
const no = async (p) => { n++; await assertFails(p); };

// Trusted-accept only: no direct acceptance/reprice/stamps for anyone.
for (const db of [staffA, owner, admin, patientA])
  await no(updateDoc(doc(db, 'commerceOrders/o-pending'), { status: 'ready' }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-pending'), { status: 'awaiting_customer' }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-pending'), { total: 1 }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-pending'), { deducted: true }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-pending'), { rating: { stars: 5 } }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-awaiting'), { status: 'partial_ready' }));
await no(updateDoc(doc(patientA, 'commerceOrders/o-awaiting'), { status: 'partial_ready', customerApproval: 'approved' }));
await no(updateDoc(doc(patientA, 'commerceOrders/o-awaiting'), { status: 'customer_declined' }));
await no(updateDoc(doc(courier, 'commerceOrders/o-ready'), { status: 'returned', stockReturnAppliedAt: 2 }));
await no(updateDoc(doc(courier, 'commerceOrders/o-ready'), { items: [] }));
await no(updateDoc(doc(courier, 'commerceOrders/o-ready'), { collectedCash: 9999 }));

// Legitimate direct paths still work.
await ok(updateDoc(doc(staffA, 'commerceOrders/o-pending'), { status: 'seen', seenAt: 2 }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-pending'), { status: 'rejected' })); // no reason
await ok(updateDoc(doc(staffA, 'commerceOrders/o-pending'),
  { status: 'rejected', rejectionReason: 'out of stock' }));
await ok(updateDoc(doc(staffA, 'commerceOrders/o-ready'), { status: 'picked_up' }));
await ok(updateDoc(doc(patientA, 'commerceOrders/o-ready'),
  { returnRequest: { by: 'customer', reason: 'never arrived', at: 2, state: 'pending' }, updatedAt: 2 }));
await no(updateDoc(doc(owner, 'commerceOrders/o-ready'),
  { returnRequest: { by: 'customer', reason: 'x', at: 2, state: 'pending' } }));

// Owner/admin cannot read or delete orders/chat/Rx/contacts/inbox/legacy.
for (const db of [owner, admin]) {
  await no(getDoc(doc(db, 'commerceOrders/o-pending')));
  await no(getDocs(collection(db, 'commerceOrders')));
  await no(getDoc(doc(db, 'commerceRxThreads/rx-1')));
  await no(getDoc(doc(db, 'commerceOrderContacts/o-ready')));
  await no(getDoc(doc(db, 'commerceInbox/m-1')));
  await no(getDoc(doc(db, 'partnerOrders/po-1')));
  await no(deleteDoc(doc(db, 'commerceOrders/o-pending')));
  await no(deleteDoc(doc(db, 'commerceRxThreads/rx-1')));
}
// Parties can; other patient / other pharmacy / anon cannot.
await ok(getDoc(doc(patientA, 'commerceOrders/o-pending')));
await ok(getDoc(doc(staffA, 'commerceOrders/o-pending')));
await ok(getDoc(doc(staffA, 'commerceRxThreads/rx-1')));
await ok(getDoc(doc(staffA, 'commerceOrderContacts/o-ready'))); // after accept
await no(getDoc(doc(patientB, 'commerceOrders/o-pending')));
await no(getDoc(doc(staffB, 'commerceOrders/o-pending')));
await no(getDoc(doc(staffB, 'commerceRxThreads/rx-1')));
await no(getDoc(doc(anon, 'commerceOrders/o-pending')));
await no(updateDoc(doc(staffB, 'commerceOrders/o-pending'), { status: 'seen' }));

// Order creation is server-only (POST /api/orders): even a well-formed
// patient order cannot be created directly from a client.
await no(setDoc(doc(patientA, 'commerceOrders/o-new'), order()));
for (const forge of [
  { deducted: true }, { stockDeductedAt: 1 }, { acceptedVia: 'x' },
  { customerApproval: 'approved' }, { courierUid: 'courier-x' },
  { rating: { stars: 5 } }, { archivedAt: 1 }, { locationRevealed: true },
  { totalsProvisional: true }, { chat: [{ from: 'pharmacy', text: 'hi' }] },
  { discount: 100, total: 20 }, { uid: 'patient-b' },
  { patientUid: 'patient-b' }, { status: 'ready' },
]) await no(setDoc(doc(patientA, 'commerceOrders/o-forge'), order(forge)));
await no(setDoc(doc(admin, 'commerceOrders/o-admin'), order())); // no admin-as-patient

// Patient update bounds.
await no(updateDoc(doc(patientA, 'commerceOrders/o-ready'), { rating: { stars: 9 } }));
await no(updateDoc(doc(patientA, 'commerceOrders/o-pending'), { total: 0 }));
await no(updateDoc(doc(patientA, 'commerceOrders/o-pending'),
  { status: 'cancelled', cancelledBy: 'patient-b' }));

// Rx / contacts / inbox forge + scope.
await no(setDoc(doc(patientA, 'commerceRxThreads/rx-forge'),
  { patientUid: 'patient-a', pharmacyId: 'pharm-a', quotedTotalEgp: 1 }));
await no(updateDoc(doc(patientA, 'commerceRxThreads/rx-1'), { quotedTotalEgp: 1 }));
await no(updateDoc(doc(staffA, 'commerceRxThreads/rx-1'), { patientUid: 'patient-b' }));
await no(setDoc(doc(patientA, 'commerceOrderContacts/o-pending'),
  { patientUid: 'patient-a', orderId: 'o-pending', pharmacyId: 'pharm-b', phone: '01000000000', address: 'x' }));
await no(updateDoc(doc(admin, 'commerceInbox/m-1'), { title: 'edited' }));

// Staging-proven registry/config/staff guards.
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'), { verificationStatus: 'verified' }));
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'), { partnershipStatus: 'active' }));
await no(setDoc(doc(staffA, 'commerceStaffRoles/staff-a@test.local'),
  { email: 'staff-a@test.local', role: 'owner', pharmacyId: 'pharm-a' }));
await no(updateDoc(doc(staffB, 'commercePharmacyPrivate/pharm-a'), { inventories: {} }));

// Manual payments: identifiers strict-private, flags public-safe,
// order payment choice validated at create, server-owned afterwards.
await ok(getDoc(doc(managerA, 'commercePharmacyPaymentPrivate/pharm-a')));
for (const db of [patientA, staffA, staffB, owner, admin, courier, anon]) {
  await no(getDoc(doc(db, 'commercePharmacyPaymentPrivate/pharm-a')));
  await no(getDoc(doc(db, 'commerceOrderPayments/o-ready')));
  await no(setDoc(doc(db, 'commerceOrderPayments/o-forge'),
    { orderId: 'o-forge', identifier: '01012345678' }));
}
await no(updateDoc(doc(patientA, 'commercePharmacyPaymentPrivate/pharm-a'),
  { vodafoneCashNumber: '01112345678' }));
await no(updateDoc(doc(admin, 'commercePharmacyPaymentPrivate/pharm-a'),
  { vodafoneCashNumber: '01112345678' }));
await no(updateDoc(doc(staffA, 'commercePharmacyPaymentPrivate/pharm-a'),
  { vodafoneCashNumber: '01112345678' })); // pharmacist cannot re-point payments
await no(updateDoc(doc(managerA, 'commercePharmacyPaymentPrivate/pharm-a'),
  { vodafoneCashNumber: '123' }));
await no(updateDoc(doc(managerA, 'commercePharmacyPaymentPrivate/pharm-a'),
  { instapayId: 'https://evil.example/x' }));
await ok(updateDoc(doc(managerA, 'commercePharmacyPaymentPrivate/pharm-a'),
  { instapayId: 'pharmacy@instapay' }));
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'),
  { paymentMethods: { cash: false, vodafone_cash: true, instapay: true } }));
// Identifier can never be smuggled onto readable documents.
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'),
  { vodafoneCashNumber: '01012345678' }));
await no(updateDoc(doc(staffA, 'commercePharmacyPrivate/pharm-a'),
  { instapayId: 'pharmacy@instapay' }));
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'),
  { paymentMethods: { cash: true, card: true } }));
// Order create: enabled transfer with identifier on file is allowed;
// disabled method, forged confirmed status and identifier fields are not.
await no(setDoc(doc(patientA, 'commerceOrders/o-pay-vodafone'),
  order({ payment: { method: 'vodafone_cash', status: 'awaiting_transfer' } })));
await no(setDoc(doc(patientA, 'commerceOrders/o-pay-cash'),
  order({ payment: { method: 'cash', status: 'due_on_delivery' } })));
await no(setDoc(doc(patientA, 'commerceOrders/o-pay-instapay-off'),
  order({ payment: { method: 'instapay', status: 'awaiting_transfer' } })));
await no(setDoc(doc(patientA, 'commerceOrders/o-pay-forged'),
  order({ payment: { method: 'vodafone_cash', status: 'receipt_confirmed' } })));
await no(setDoc(doc(patientA, 'commerceOrders/o-pay-ident'),
  order({ payment: { method: 'vodafone_cash', status: 'awaiting_transfer', identifier: '01012345678' } })));
await no(setDoc(doc(patientA, 'commerceOrders/o-pay-card'),
  order({ payment: { method: 'card', status: 'awaiting_transfer' } })));
// Nobody edits payment after creation — confirmation is server-only.
for (const db of [patientA, staffA, admin, courier])
  await no(updateDoc(doc(db, 'commerceOrders/o-pay-vodafone'),
    { payment: { method: 'vodafone_cash', status: 'receipt_confirmed' } }));

// Partners: only published+active+visible is public; draft/hidden are
// admin / own-manager only. Settings collections are allowlist-read.
await ok(getDoc(doc(anon, 'partners/pharm-published')));
await ok(getDoc(doc(patientA, 'partners/pharm-published')));
for (const db of [anon, patientA, staffB, courier]) {
  await no(getDoc(doc(db, 'partners/pharm-a')));      // draft/pending/hidden
  await no(getDoc(doc(db, 'partners/pharm-hidden'))); // active but hidden
}
await ok(getDoc(doc(managerA, 'partners/pharm-a')));  // own pharmacy manager
await ok(getDoc(doc(admin, 'partners/pharm-a')));
await ok(getDoc(doc(anon, 'settings/public')));
await ok(getDoc(doc(anon, 'system_config/app_update')));
await ok(getDoc(doc(anon, 'systemSettings/drug_images_overrides')));
await ok(getDoc(doc(anon, 'systemSettings/egypt_geography_hierarchy')));
await ok(getDoc(doc(anon, 'platform_settings/pricing_and_promos')));
for (const db of [anon, patientA, staffA, courier]) {
  await no(getDoc(doc(db, 'settings/ai_config')));
  await no(getDoc(doc(db, 'system_config/ai_settings')));
  await no(getDoc(doc(db, 'system_config/ai_secrets')));
  await no(getDoc(doc(db, 'systemSettings/ai_runtime')));
  await no(getDoc(doc(db, 'systemSettings/verified_accounts_index')));
  await no(getDoc(doc(db, 'platform_settings/internal_costs')));
}
await ok(getDoc(doc(admin, 'settings/ai_config')));
await ok(getDoc(doc(admin, 'system_config/ai_settings')));
await no(getDoc(doc(admin, 'system_config/ai_secrets')));       // nobody, client-side
await ok(getDoc(doc(admin, 'systemSettings/ai_runtime')));
await no(getDoc(doc(admin, 'systemSettings/verified_accounts_index')));
await ok(getDoc(doc(admin, 'platform_settings/internal_costs')));
// Payment identifiers cannot be smuggled onto any public/readable doc,
// not even by admin.
await no(updateDoc(doc(admin, 'partners/pharm-published'), { vodafoneCashNumber: '01012345678' }));
await no(updateDoc(doc(admin, 'partners/pharm-published'), { instapayId: 'pharmacy@instapay' }));
await no(updateDoc(doc(admin, 'pharmacies/pharm-a'), { vodafoneCashNumber: '01012345678' }));
await no(updateDoc(doc(admin, 'partnerBranches/branch-a'), { instapayId: 'pharmacy@instapay' }));
await no(setDoc(doc(admin, 'partners/pharm-new'),
  { nameAr: 'N', nameEn: 'N', vodafoneCashNumber: '01012345678' }));

console.log(`All ${n} adversarial rules assertions passed.`);
await testEnv.cleanup();
