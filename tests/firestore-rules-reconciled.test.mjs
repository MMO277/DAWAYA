// Adversarial Firestore rules tests for firestore.rules.reconciled.
// EMULATOR ONLY — never point this at staging/production projects.
// Requires: JDK 17+, firebase-tools, @firebase/rules-unit-testing, firebase.
// Run (from a checkout whose firestore.rules is the reconciled file):
//   firebase emulators:exec --only firestore,auth --project demo-dawaya-rules \
//     "node firestore.rules.reconciled.test.mjs"
// Status 2026-12-20: NOT RUN — no Java/firebase-tools in this environment and
// repo execution awaits Mostafa's explicit approval (execution-risk notice).
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds }
  from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs }
  from 'firebase/firestore';

const testEnv = await initializeTestEnvironment({
  projectId: 'demo-dawaya-rules',
  firestore: {
    rules: readFileSync(new URL('./firestore.rules.reconciled', import.meta.url), 'utf8'),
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
    ['roles/owner-x', { role: 'owner' }],
    ['roles/admin-x', { role: 'admin' }],
    ['roles/courier-x', { role: 'courier' }],
    ['commerceConfig/global', { salesSettings: {
      acceptingOrders: true, cashOnDeliveryEnabled: true,
      minimumOrderEgp: 0, deliveryFeeOverrideEgp: 20 } }],
    ['commercePharmacies/pharm-a', { deliveryFee: 20, verificationStatus: 'pending', partnershipStatus: 'pending' }],
    ['commercePharmacyPrivate/pharm-a', { inventories: {} }],
    ['commerceOrders/o-pending', order()],
    ['commerceOrders/o-awaiting', order({ status: 'awaiting_customer', deducted: true })],
    ['commerceOrders/o-ready', order({ status: 'ready', deducted: true, courierUid: 'courier-x' })],
    ['commerceOrderContacts/o-ready', { patientUid: 'patient-a', orderId: 'o-ready', pharmacyId: 'pharm-a', phone: '01000000000', address: 'x' }],
    ['commerceRxThreads/rx-1', { patientUid: 'patient-a', pharmacyId: 'pharm-a', messages: [] }],
    ['commerceInbox/m-1', { targetPatientUid: 'patient-a', pharmacyId: 'pharm-a', title: 't' }],
    ['partnerOrders/po-1', { userId: 'patient-a', partnerId: 'pharm-a', patientPhone: '01000000000', status: 'new_order' }],
  ];
  for (const [path, data] of seed) await setDoc(doc(db, path), data);
});

const as = (uid, email) =>
  testEnv.authenticatedContext(uid, email ? { email } : {}).firestore();
const patientA = as('patient-a'), patientB = as('patient-b');
const staffA = as('staff-a'), staffB = as('staff-b');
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

// Patient cannot forge server fields / discount / identity at create.
await ok(setDoc(doc(patientA, 'commerceOrders/o-new'), order()));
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

console.log(`All ${n} adversarial rules assertions passed.`);
await testEnv.cleanup();
