// Adversarial Firestore rules tests for the repo firestore.rules.
// EMULATOR ONLY — never point this at staging/production projects.
// Requires: JDK 17+, firebase-tools, @firebase/rules-unit-testing, firebase.
// Run:
//   firebase emulators:exec --only firestore,auth --project demo-dawaya-rules \
//     "node tests/firestore-rules-reconciled.test.mjs"
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds }
  from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, writeBatch, serverTimestamp, deleteField, runTransaction }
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

// ── Batch A (2026-12-23): passport / family / escalation / chat / public writes ──
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const seed = [
    ['roles/regional-x', { role: 'regional_manager' }],
    ['passportShares/patient-a', { expiresAt: Date.now() + 3600e3, revoked: false,
      sharedProfile: { bloodType: 'O+' } }],
    ['passportPinSecrets/patient-a', { salt: 's', hash: 'h', failedCount: 0 }],
    ['family_link_invites/12345678', { code: '12345678', patientUid: 'patient-a',
      patientName: 'Patient A', patientEmail: '', allowRemoteEdit: true,
      expiresAtMs: Date.now() + 600e3 }],
    ['family_link_invites/87654321', { code: '87654321', patientUid: 'patient-a',
      patientName: 'Patient A', patientEmail: '', allowRemoteEdit: false,
      expiresAtMs: Date.now() - 1000 }],
    ['commerceOrders/o-chat', order({ status: 'ready', deducted: true, courierUid: 'courier-x' })],
    ['commerceOrders/o-legacy-chat', order({ status: 'pending' })],
    ['commerceOrderChats/o-chat', { orderId: 'o-chat', patientUid: 'patient-a',
      pharmacyId: 'pharm-a', createdAt: 1, updatedAt: 2,
      chatExpiresAt: Date.now() + 3600e3, messages: [
      { id: 'm1', sender: 'patient', text: 'hi', time: 'now', sentAt: 1 },
      { id: 'm2', sender: 'pharmacist', text: 'hello', time: 'now', sentAt: 2 }] }],
    ['commerceRxThreads/rx-chat', { patientUid: 'patient-a', pharmacyId: 'pharm-a',
      status: 'quoted', quotedTotalEgp: 100, items: [], messages: [
      { sender: 'patient', text: 'rx please', time: 'now', sentAt: 1 }] }],
  ];
  for (const [path, data] of seed) await setDoc(doc(db, path), data);
});
const regional = as('regional-x');

// 1. Passport profile/PIN never publicly readable; owner only; no client PIN.
for (const db of [anon, patientB, staffA, admin, owner]) {
  await no(getDoc(doc(db, 'passportShares/patient-a')));
  await no(getDoc(doc(db, 'passportPinSecrets/patient-a')));
}
await ok(getDoc(doc(patientA, 'passportShares/patient-a')));
await no(getDoc(doc(patientA, 'passportPinSecrets/patient-a')));
await no(updateDoc(doc(patientA, 'passportShares/patient-a'), { pin: '1234' }));
await no(setDoc(doc(anon, 'passportShares/patient-a/accessLogs/x'),
  { accessedAt: 1, note: 'passport_viewed' }));

// 2. Family link requires a live invite granting exactly what's claimed.
await no(setDoc(doc(patientB, 'family_links/patient-b_patient-a'), {
  caregiverUid: 'patient-b', caregiverName: 'B', patientUid: 'patient-a',
  patientName: 'Patient A', patientEmail: '', relation: 'son',
  allowRemoteEdit: true, inviteCode: '00000000', createdAtIso: 'x' }));
await no(setDoc(doc(patientB, 'family_links/patient-b_patient-a'), {
  caregiverUid: 'patient-b', caregiverName: 'B', patientUid: 'patient-a',
  patientName: 'Patient A', patientEmail: '', relation: 'son',
  allowRemoteEdit: false, inviteCode: '87654321', createdAtIso: 'x' })); // expired
await no(setDoc(doc(patientB, 'family_links/patient-b_patient-a'), {
  caregiverUid: 'patient-b', caregiverName: 'B', patientUid: 'patient-a',
  patientName: 'Patient A', patientEmail: '', relation: 'son',
  allowRemoteEdit: false, inviteCode: '12345678', createdAtIso: 'x' })); // grant mismatch
{ // legit claim consumes the invite in the same batch
  const batch = writeBatch(patientB);
  batch.set(doc(patientB, 'family_links/patient-b_patient-a'), {
    caregiverUid: 'patient-b', caregiverName: 'B', patientUid: 'patient-a',
    patientName: 'Patient A', patientEmail: '', relation: 'son',
    allowRemoteEdit: true, inviteCode: '12345678', createdAtIso: 'x',
    createdAt: serverTimestamp() });
  batch.delete(doc(patientB, 'family_link_invites/12345678'));
  await ok(batch.commit());
}
await no(getDoc(doc(admin, 'family_links/patient-b_patient-a'))); // no admin read
// Caregiver with remote-edit may add a dose; a stranger may not.
await ok(setDoc(doc(patientB, 'family_med_schedules/med-1'), {
  linkId: 'patient-b_patient-a', patientUid: 'patient-a', caregiverUid: 'patient-b',
  drugName: 'Metformin', dosage: '500mg', timeSlot: '08:00', mealNote: '',
  takenTodayDate: '', addedByName: 'B' }));
await no(setDoc(doc(staffA, 'family_med_schedules/med-2'), {
  linkId: 'patient-b_patient-a', patientUid: 'patient-a', caregiverUid: 'staff-a',
  drugName: 'X', dosage: '', timeSlot: '', mealNote: '', takenTodayDate: '' }));
await no(updateDoc(doc(patientB, 'family_med_schedules/med-1'), { patientUid: 'patient-b' }));
await ok(updateDoc(doc(patientA, 'family_med_schedules/med-1'), { takenTodayDate: '2026-12-23' }));
await no(updateDoc(doc(patientA, 'family_med_schedules/med-1'), { drugName: 'Changed' }));
// Patient revokes remote edit -> caregiver writes stop immediately.
await ok(updateDoc(doc(patientA, 'family_links/patient-b_patient-a'), { allowRemoteEdit: false }));
await no(updateDoc(doc(patientB, 'family_med_schedules/med-1'), { dosage: '1000mg' }));
await no(deleteDoc(doc(patientB, 'family_med_schedules/med-1')));

// 3. Admin/regional cannot self-escalate to pharmacy owner.
await no(updateDoc(doc(admin, 'roles/admin-x'), { role: 'pharmacy_owner', pharmacyId: 'pharm-a' }));
await no(deleteDoc(doc(admin, 'roles/admin-x')));
await no(setDoc(doc(regional, 'pharmacies/pharm-self'),
  { status: 'approved', ownerUid: 'regional-x', licenseNumber: 'L9' }));
await no(updateDoc(doc(regional, 'pharmacies/pharm-a'), { ownerUid: 'regional-x' }));
await no(updateDoc(doc(admin, 'partners/pharm-published'), { ownerUid: 'admin-x' }));
await no(setDoc(doc(admin, 'partners/pharm-self'),
  { nameAr: 'S', nameEn: 'S', ownerUid: 'admin-x' }));
await no(setDoc(doc(as('admin-x', 'admin@example.com'), 'commerceStaffRoles/admin@example.com'),
  { email: 'admin@example.com', role: 'pharmacy_owner', pharmacyId: 'pharm-a' }));
await ok(updateDoc(doc(admin, 'roles/patient-b'), { role: 'customer' })); // others still fine

// 4. Order chat separation (2026-12-27): messages live in
// commerceOrderChats/{orderId}. The assigned courier reads the order
// document but never the chat; owner/admin neither. Append-only,
// sender-bound, no rewrite/delete/forge; no chat writes on the order.
const chat = [
  { id: 'm1', sender: 'patient', text: 'hi', time: 'now', sentAt: 1 },
  { id: 'm2', sender: 'pharmacist', text: 'hello', time: 'now', sentAt: 2 }];
await ok(getDoc(doc(patientA, 'commerceOrderChats/o-chat')));
await ok(getDoc(doc(staffA, 'commerceOrderChats/o-chat')));
await ok(getDoc(doc(courier, 'commerceOrders/o-chat'))); // delivery doc only
await no(getDoc(doc(courier, 'commerceOrderChats/o-chat')));
await no(getDocs(collection(courier, 'commerceOrderChats')));
for (const db of [owner, admin, patientB, staffB, anon])
  await no(getDoc(doc(db, 'commerceOrderChats/o-chat')));
await no(updateDoc(doc(courier, 'commerceOrderChats/o-chat'),
  { messages: [...chat, { id: 'm9', sender: 'patient', text: 'x', time: 'now', sentAt: 9 }] }));
await no(deleteDoc(doc(patientA, 'commerceOrderChats/o-chat')));
await ok(updateDoc(doc(patientA, 'commerceOrderChats/o-chat'),
  { messages: [...chat, { id: 'm3', sender: 'patient', text: 'thanks', time: 'now', sentAt: 3 }] }));
await no(updateDoc(doc(patientA, 'commerceOrderChats/o-chat'), { messages: [] })); // delete
await no(updateDoc(doc(patientA, 'commerceOrderChats/o-chat'),
  { messages: [chat[0], { ...chat[1], text: 'forged' },
           { id: 'm4', sender: 'patient', text: 'x', time: 'now', sentAt: 4 },
           { id: 'm5', sender: 'patient', text: 'y', time: 'now', sentAt: 5 }] })); // rewrite
await no(updateDoc(doc(patientA, 'commerceOrderChats/o-chat'),
  { messages: [...chat, { id: 'm3', sender: 'patient', text: 'thanks', time: 'now', sentAt: 3 },
           { id: 'm6', sender: 'pharmacist', text: 'fake pharmacist', time: 'now', sentAt: 6 }] }));
await no(updateDoc(doc(staffA, 'commerceOrderChats/o-chat'),
  { messages: [...chat, { id: 'm3', sender: 'patient', text: 'thanks', time: 'now', sentAt: 3 },
           { id: 'm7', sender: 'patient', text: 'fake patient', time: 'now', sentAt: 7 }] }));
await no(updateDoc(doc(patientA, 'commerceOrderChats/o-chat'), { patientUid: 'patient-b' }));
// Chat can never be written back onto the courier-readable order doc.
await no(updateDoc(doc(patientA, 'commerceOrders/o-chat'),
  { chat: [...chat, { id: 'm3', sender: 'patient', text: 'thanks', time: 'now', sentAt: 3 }] }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-chat'),
  { chat: [...chat, { id: 'm8', sender: 'pharmacist', text: 'x', time: 'now', sentAt: 8 }] }));
await no(updateDoc(doc(patientA, 'commerceOrders/o-chat'), { chatClearedAt: Date.now() }));
// Legacy order without a chat doc: bound create with exactly one own
// message works; forged history / wrong binding / courier create fail.
const legacyChatDoc = (over = {}) => ({
  orderId: 'o-legacy-chat', patientUid: 'patient-a', pharmacyId: 'pharm-a',
  messages: [{ id: 'm1', sender: 'patient', text: 'hi', time: 'now', sentAt: Date.now() }],
  chatExpiresAt: Date.now() + 3600e3, createdAt: Date.now(), updatedAt: Date.now(), ...over });
await no(setDoc(doc(courier, 'commerceOrderChats/o-legacy-chat'), legacyChatDoc()));
await no(setDoc(doc(patientB, 'commerceOrderChats/o-legacy-chat'), legacyChatDoc()));
await no(setDoc(doc(patientA, 'commerceOrderChats/o-legacy-chat'),
  legacyChatDoc({ pharmacyId: 'pharm-b' })));
await no(setDoc(doc(patientA, 'commerceOrderChats/o-legacy-chat'),
  legacyChatDoc({ messages: [
    { id: 'm1', sender: 'pharmacist', text: 'forged', time: 'now', sentAt: Date.now() }] })));
await ok(setDoc(doc(patientA, 'commerceOrderChats/o-legacy-chat'), legacyChatDoc()));
const rxMsgs = [{ sender: 'patient', text: 'rx please', time: 'now', sentAt: 1 }];
await ok(updateDoc(doc(patientA, 'commerceRxThreads/rx-chat'), { status: 'approved' }));
await no(updateDoc(doc(patientA, 'commerceRxThreads/rx-chat'), { quotedTotalEgp: 1 }));
await no(updateDoc(doc(staffA, 'commerceRxThreads/rx-chat'), { messages: [] }));
await no(updateDoc(doc(staffA, 'commerceRxThreads/rx-chat'),
  { messages: [...rxMsgs, { sender: 'patient', text: 'fake', time: 'now', sentAt: 2 }] }));
await no(updateDoc(doc(admin, 'commerceInbox/m-1'), { title: 'rewritten' }));
await ok(updateDoc(doc(patientA, 'commerceInbox/m-1'), { read: true }));

// 6. Unauthenticated writes: server endpoint only for public research.
// surveyResponses / assessmentPairs / learningAnalytics direct client
// creates (and assessment updates) are denied for everyone; the
// rate-limited POST /api/public-write endpoint is the only write path.
await no(setDoc(doc(anon, 'subscription_requests/r1'),
  { uid: 'guest', status: 'pending_verification' }));
await no(setDoc(doc(anon, 'quizResults/q1'), { uid: 'patient-a', score: 10, total: 10 }));
await no(setDoc(doc(anon, 'researchResponses/r1'), { anything: true }));
await no(setDoc(doc(anon, 'surveyResponses/s1'), { name: 'X', admin: true }));
await no(setDoc(doc(anon, 'surveyResponses/s2'), {
  createdMs: Date.now(), name: 'Test User', age: 30, phase: 'p1',
  answers: { 0: 1 }, lang: 'ar', createdAt: serverTimestamp() }));
await no(setDoc(doc(patientA, 'surveyResponses/s3'), {
  createdMs: Date.now(), name: 'Test User', age: 30, phase: 'p1',
  answers: { 0: 1 }, lang: 'ar', createdAt: serverTimestamp() }));
await no(setDoc(doc(anon, 'learningAnalytics/l1'),
  { eventType: 'lesson_start', topicId: 't', createdMs: Date.now(), timestamp: serverTimestamp() }));
await no(setDoc(doc(anon, 'assessmentPairs/a1'), {
  topicId: 't1', createdMs: Date.now(), preScore: 2, preTotal: 10,
  status: 'started', timestamp: serverTimestamp(),
  pairSecret: 'a'.repeat(48) }));
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'assessmentPairs/a-seeded'), {
    topicId: 't1', createdMs: Date.now(), preScore: 2, preTotal: 10,
    status: 'started', pairSecret: 'a'.repeat(48) });
  await setDoc(doc(ctx.firestore(), 'commercePharmacyCostPrivate/pharm-a'), {
    pharmacyId: 'pharm-a', costs: { med1: { costPrice: 40 } }, updatedAt: 1 });
  await setDoc(doc(ctx.firestore(), 'commerceWarehouseOrders/po-a'), {
    pharmacyId: 'pharm-a', warehouseId: 'wh-1', status: 'sent',
    items: [{ medId: 'med1', boxes: 2, netUnitCostEgp: 39 }], totalNetEgp: 78 });
  await setDoc(doc(ctx.firestore(), 'roles/pharm-owner-a'),
    { role: 'pharmacy_owner', pharmacyId: 'pharm-a' });
  await setDoc(doc(ctx.firestore(), 'roles/employee-a'),
    { role: 'employee', pharmacyId: 'pharm-a' });
});
await no(updateDoc(doc(anon, 'assessmentPairs/a-seeded'), {
  pairSecret: 'a'.repeat(48), postScore: 9, postTotal: 10, scoreDelta: 7,
  improved: true, completedMs: Date.now(), status: 'completed',
  updatedAt: serverTimestamp() }));
await no(getDoc(doc(anon, 'surveyResponses/s2')));
await ok(getDoc(doc(admin, 'assessmentPairs/a-seeded')));

// Cost-price separation: owner/manager of pharm-a only. Pharmacist,
// employee, courier, patient, platform owner/admin and anon denied.
const costOwnerA = as('pharm-owner-a'), costEmployeeA = as('employee-a');
await ok(getDoc(doc(costOwnerA, 'commercePharmacyCostPrivate/pharm-a')));
await ok(getDoc(doc(managerA, 'commercePharmacyCostPrivate/pharm-a')));
for (const db of [staffA, costEmployeeA, courier, patientA, owner, admin, anon])
  await no(getDoc(doc(db, 'commercePharmacyCostPrivate/pharm-a')));
await no(getDocs(collection(managerA, 'commercePharmacyCostPrivate')));
await ok(setDoc(doc(managerA, 'commercePharmacyCostPrivate/pharm-a'),
  { pharmacyId: 'pharm-a', costs: { med1: { costPrice: 41 } }, updatedAt: 2 }));
await no(setDoc(doc(staffA, 'commercePharmacyCostPrivate/pharm-a'),
  { pharmacyId: 'pharm-a', costs: { med1: { costPrice: 1 } }, updatedAt: 3 }));
await no(setDoc(doc(managerA, 'commercePharmacyCostPrivate/pharm-a'),
  { pharmacyId: 'pharm-a', costs: {}, updatedAt: 4, extra: true }));
await no(deleteDoc(doc(managerA, 'commercePharmacyCostPrivate/pharm-a')));
// Warehouse PO net cost: manager/owner only (warehouse role aside).
await ok(getDoc(doc(managerA, 'commerceWarehouseOrders/po-a')));
await ok(getDoc(doc(costOwnerA, 'commerceWarehouseOrders/po-a')));
for (const db of [staffA, costEmployeeA, courier, patientA, owner, admin, anon])
  await no(getDoc(doc(db, 'commerceWarehouseOrders/po-a')));
await no(setDoc(doc(staffA, 'commerceWarehouseOrders/po-b'),
  { pharmacyId: 'pharm-a', warehouseId: 'wh-1', status: 'sent', items: [], totalNetEgp: 0 }));

// ── Batch D (2026-12-23): pharmacy permission matrix server-side ──
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const inv = {
    med1: { medName: 'A', boxPrice: 50, costPrice: 40, warehouseBoxes: 10, rxOnly: false, minShelfBoxes: 3 },
    med2: { medName: 'B', boxPrice: 80, costPrice: 60, warehouseBoxes: 5, rxOnly: true, minShelfBoxes: 2 },
  };
  const seed = [
    ['roles/pharm-owner-a', { role: 'pharmacy_owner', pharmacyId: 'pharm-a' }],
    ['roles/employee-a', { role: 'employee', pharmacyId: 'pharm-a' }],
    ['roles/employee2-a', { role: 'pharmacy_employee', pharmacyId: 'pharm-a' }],
    ['roles/dead-manager', { role: 'pharmacy_manager', pharmacyId: 'pharm-a', active: false }],
    ['roles/dead-admin', { role: 'admin', active: false }],
    ['commerceStaffRoles/bound@test.local',
      { email: 'bound@test.local', role: 'pharmacy_manager', pharmacyId: 'pharm-a', active: true }],
    ['commerceStaffRoles/unverified@test.local',
      { email: 'unverified@test.local', role: 'pharmacy_manager', pharmacyId: 'pharm-a', active: true }],
    ['commerceStaffRoles/norole@test.local',
      { email: 'norole@test.local', pharmacyId: 'pharm-a', active: true }],
    ['commerceStaffRoles/inactive@test.local',
      { email: 'inactive@test.local', role: 'pharmacy_manager', pharmacyId: 'pharm-a', active: false }],
    // Legacy private doc still carrying linking: owner-only readable.
    ['commercePharmacyPrivate/pharm-a', { pharmacyId: 'pharm-a', inventories: inv,
      courierEmails: ['courier@test.local'], courierUids: ['courier-x'],
      linking: { method: 'api', keyHash: 'a'.repeat(64), keyLast4: '1234' } }],
    ['commerceOrders/o-emp', order({ status: 'ready', deducted: true })],
    ['commerceOrders/o-emp2', order()],
    ['commerceRxThreads/rx-2', { patientUid: 'patient-a', pharmacyId: 'pharm-a',
      status: 'waiting_pharmacist', messages: [
      { id: 'p1', sender: 'patient', text: 'rx', time: 'now', sentAt: 1 }] }],
    ['commerceRxThreads/rx-approved', { patientUid: 'patient-a', pharmacyId: 'pharm-a',
      status: 'approved', quotedTotalEgp: 100, messages: [
      { id: 'p1', sender: 'patient', text: 'rx', time: 'now', sentAt: 1 }] }],
    ['commercePromos/KEEP10', { code: 'KEEP10', scope: 'pharm-a', ownerLabel: 'A',
      discountPct: 10, maxUsesPerUser: 1, usedCount: 5, active: true, createdAt: 1, updatedAt: 1 }],
  ];
  for (const [path, data] of seed) await setDoc(doc(db, path), data);
});
const pharmOwner = as('pharm-owner-a');
const employeeA = as('employee-a'), employee2A = as('employee2-a');
const deadManager = as('dead-manager'), deadAdmin = as('dead-admin');
const asVerified = (uid, email) =>
  testEnv.authenticatedContext(uid, { email, email_verified: true }).firestore();
const boundManager = asVerified('bound-uid', 'bound@test.local');
const unverifiedBound = as('unverified-uid', 'unverified@test.local');
const noRoleBound = asVerified('norole-uid', 'norole@test.local');
const inactiveBound = asVerified('inactive-uid', 'inactive@test.local');
const courierByEmail = asVerified('courier-x', 'courier@test.local');

// Legacy linking in private doc: only owner reads; courier/admin/manager/
// pharmacist/employee all denied. Owner removes it, then staff read works.
for (const db of [managerA, staffA, employeeA, admin, owner, courier, courierByEmail, patientA])
  await no(getDoc(doc(db, 'commercePharmacyPrivate/pharm-a')));
await ok(getDoc(doc(pharmOwner, 'commercePharmacyPrivate/pharm-a')));
await no(updateDoc(doc(managerA, 'commercePharmacyPrivate/pharm-a'), { linking: deleteField() }));
await ok(updateDoc(doc(pharmOwner, 'commercePharmacyPrivate/pharm-a'),
  { linking: deleteField(), updatedAt: 2 }));
for (const db of [managerA, staffA, employeeA, employee2A, pharmOwner, boundManager])
  await ok(getDoc(doc(db, 'commercePharmacyPrivate/pharm-a')));
for (const db of [admin, owner, courier, courierByEmail, patientA, staffB,
                  deadManager, unverifiedBound, noRoleBound, inactiveBound])
  await no(getDoc(doc(db, 'commercePharmacyPrivate/pharm-a')));
await no(getDocs(collection(managerA, 'commercePharmacyPrivate')));
await no(getDocs(collection(admin, 'commercePharmacyPrivate')));

// Linking split: owner only, validated shape.
const linkingDoc = { pharmacyId: 'pharm-a', updatedAt: 2, linking: {
  method: 'api', apiBaseUrl: 'https://pharmacy.example.com/api', webhookUrl: '',
  keyHash: 'b'.repeat(64), keyLast4: 'wxyz', keyCreatedAt: 2, lastSync: '' } };
for (const db of [managerA, staffA, employeeA, admin, owner, courier, boundManager]) {
  await no(getDoc(doc(db, 'commercePharmacyLinkingPrivate/pharm-a')));
  await no(setDoc(doc(db, 'commercePharmacyLinkingPrivate/pharm-a'), linkingDoc));
}
await ok(setDoc(doc(pharmOwner, 'commercePharmacyLinkingPrivate/pharm-a'), linkingDoc));
await ok(getDoc(doc(pharmOwner, 'commercePharmacyLinkingPrivate/pharm-a')));
await no(setDoc(doc(pharmOwner, 'commercePharmacyLinkingPrivate/pharm-a'),
  { ...linkingDoc, linking: { ...linkingDoc.linking, keyHash: 'plaintext-key' } }));
await no(setDoc(doc(pharmOwner, 'commercePharmacyLinkingPrivate/pharm-a'),
  { ...linkingDoc, linking: { ...linkingDoc.linking, apiBaseUrl: 'https://192.168.1.5/api' } }));
await no(setDoc(doc(pharmOwner, 'commercePharmacyLinkingPrivate/pharm-a'),
  { ...linkingDoc, linking: { ...linkingDoc.linking, apiKey: 'dwk_secret' } }));
await no(deleteDoc(doc(pharmOwner, 'commercePharmacyLinkingPrivate/pharm-a')));

// Private writes by role: manager daily, pharmacist clinical-only,
// employee read-only, admin/courier nothing, delete nobody.
const invNow = {
  med1: { medName: 'A', boxPrice: 50, costPrice: 40, warehouseBoxes: 10, rxOnly: false, minShelfBoxes: 3 },
  med2: { medName: 'B', boxPrice: 80, costPrice: 60, warehouseBoxes: 5, rxOnly: true, minShelfBoxes: 2 },
};
await no(updateDoc(doc(employeeA, 'commercePharmacyPrivate/pharm-a'),
  { inventories: invNow, updatedAt: 3 }));
await no(updateDoc(doc(admin, 'commercePharmacyPrivate/pharm-a'),
  { inventories: invNow, updatedAt: 3 }));
await no(updateDoc(doc(courierByEmail, 'commercePharmacyPrivate/pharm-a'),
  { inventories: invNow, updatedAt: 3 }));
// Pharmacist clinical transaction shape (pharmacy app): one entry, rxOnly.
await ok(runTransaction(staffA, async (tx) => {
  const ref = doc(staffA, 'commercePharmacyPrivate/pharm-a');
  const snap = await tx.get(ref);
  const inventories = { ...snap.data().inventories };
  inventories.med1 = { ...inventories.med1, rxOnly: true, updatedAt: 3 };
  tx.set(ref, { pharmacyId: 'pharm-a', inventories, updatedAt: 3 },
    { mergeFields: ['pharmacyId', 'inventories', 'updatedAt'] });
}));
invNow.med1 = { ...invNow.med1, rxOnly: true, updatedAt: 3 };
// Pharmacist price / qty / cost / two-entry edits all denied.
await no(updateDoc(doc(staffA, 'commercePharmacyPrivate/pharm-a'),
  { inventories: { ...invNow, med1: { ...invNow.med1, boxPrice: 1 } }, updatedAt: 4 }));
await no(updateDoc(doc(staffA, 'commercePharmacyPrivate/pharm-a'),
  { inventories: { ...invNow, med1: { ...invNow.med1, warehouseBoxes: 999 } }, updatedAt: 4 }));
await no(updateDoc(doc(staffA, 'commercePharmacyPrivate/pharm-a'),
  { inventories: { ...invNow, med1: { ...invNow.med1, costPrice: 1 } }, updatedAt: 4 }));
await no(updateDoc(doc(staffA, 'commercePharmacyPrivate/pharm-a'),
  { inventories: { med1: { ...invNow.med1, rxOnly: false },
                   med2: { ...invNow.med2, rxOnly: false } }, updatedAt: 4 }));
await no(updateDoc(doc(staffA, 'commercePharmacyPrivate/pharm-a'),
  { unitRules: { med1: { boxPrice: 1 } }, updatedAt: 4 }));
// Manager sheet shape + unitRules mirror shape work; linking re-add denied.
await ok(runTransaction(managerA, async (tx) => {
  const ref = doc(managerA, 'commercePharmacyPrivate/pharm-a');
  const snap = await tx.get(ref);
  const inventories = { ...snap.data().inventories };
  inventories.med1 = { ...inventories.med1, boxPrice: 55, price: 55,
    warehouseBoxes: 9, qty: 9, outOfStock: false, updatedAt: 5 };
  tx.set(ref, { pharmacyId: 'pharm-a', inventories, updatedAt: 5 },
    { mergeFields: ['pharmacyId', 'inventories', 'updatedAt'] });
}));
await ok(setDoc(doc(managerA, 'commercePharmacyPrivate/pharm-a'),
  { pharmacyId: 'pharm-a', unitRules: { med1: { stripsPerBox: 2, tabsPerStrip: 10 } } },
  { mergeFields: ['pharmacyId', 'unitRules'] }));
await no(updateDoc(doc(managerA, 'commercePharmacyPrivate/pharm-a'),
  { linking: { keyHash: 'c'.repeat(64) }, updatedAt: 6 }));
for (const db of [pharmOwner, managerA, staffA, employeeA, admin])
  await no(deleteDoc(doc(db, 'commercePharmacyPrivate/pharm-a')));

// commercePharmacies field categories.
await ok(setDoc(doc(staffA, 'commercePharmacies/pharm-a'),
  { operatingStatus: 'busy', prepMinutes: 30, updatedAt: 7 }, { merge: true }));
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'), { deliveryFee: 5 }));
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'),
  { paymentMethods: { cash: true, vodafone_cash: false, instapay: false } }));
await no(updateDoc(doc(staffA, 'commercePharmacies/pharm-a'),
  { unitRules: { med1: { boxPrice: 1 } } }));
await no(updateDoc(doc(employeeA, 'commercePharmacies/pharm-a'),
  { operatingStatus: 'open' }));
await ok(setDoc(doc(managerA, 'commercePharmacies/pharm-a'),
  { deliveryFee: 25, updatedAt: 8 }, { mergeFields: ['deliveryFee', 'updatedAt'] }));
await ok(setDoc(doc(boundManager, 'commercePharmacies/pharm-a'),
  { deliveryFee: 20, updatedAt: 8 }, { mergeFields: ['deliveryFee', 'updatedAt'] }));
await no(updateDoc(doc(managerA, 'commercePharmacies/pharm-a'), { deliveryFee: 501 }));
await no(updateDoc(doc(managerA, 'commercePharmacies/pharm-a'), { deliveryFee: -1 }));
await no(updateDoc(doc(managerA, 'commercePharmacies/pharm-a'), { prepMinutes: 241 }));
await no(updateDoc(doc(managerA, 'commercePharmacies/pharm-a'), { operatingStatus: 'weird' }));
await no(updateDoc(doc(pharmOwner, 'commercePharmacies/pharm-a'),
  { linking: { keyHash: 'd'.repeat(64) } }));
await no(updateDoc(doc(deadManager, 'commercePharmacies/pharm-a'), { deliveryFee: 5 }));
await no(updateDoc(doc(deadAdmin, 'commercePharmacies/pharm-a'), { deliveryFee: 5 }));
await no(getDoc(doc(deadAdmin, 'settings/ai_config'))); // revoked admin

// Promos owner/manager only; usedCount server-owned.
await ok(setDoc(doc(managerA, 'commercePromos/MGR10'),
  { code: 'MGR10', scope: 'pharm-a', ownerLabel: 'A', discountPct: 10,
    maxUsesPerUser: 1, usedCount: 0, active: true, createdAt: 2, updatedAt: 2 }));
for (const db of [staffA, employeeA, courier, patientA])
  await no(setDoc(doc(db, 'commercePromos/NOPE10'),
    { code: 'NOPE10', scope: 'pharm-a', ownerLabel: 'A', discountPct: 10,
      maxUsesPerUser: 1, usedCount: 0, active: true, createdAt: 2, updatedAt: 2 }));
await no(setDoc(doc(managerA, 'commercePromos/BIG50'),
  { code: 'BIG50', scope: 'pharm-a', ownerLabel: 'A', discountPct: 50,
    maxUsesPerUser: 1, usedCount: 0, active: true, createdAt: 2, updatedAt: 2 }));
await ok(updateDoc(doc(managerA, 'commercePromos/KEEP10'), { active: false, updatedAt: 9 }));
await no(updateDoc(doc(managerA, 'commercePromos/KEEP10'), { usedCount: 0 }));
await no(updateDoc(doc(patientA, 'commercePromos/KEEP10'), { usedCount: 6, updatedAt: 9 }));
await no(updateDoc(doc(staffA, 'commercePromos/KEEP10'), { active: true, updatedAt: 9 }));
await no(deleteDoc(doc(staffA, 'commercePromos/MGR10')));
await ok(deleteDoc(doc(managerA, 'commercePromos/MGR10')));

// Employee progress only on orders; pharmacist chat still append-only.
await ok(updateDoc(doc(employeeA, 'commerceOrders/o-emp'),
  { status: 'picked_up', pickedUpAt: 10, updatedAt: 10 }));
await ok(updateDoc(doc(employee2A, 'commerceOrders/o-emp'),
  { status: 'delivered', deliveredAt: 11, deliveredBy: 'pharmacy', updatedAt: 11 }));
await no(updateDoc(doc(employeeA, 'commerceOrders/o-emp2'), { status: 'seen', seenAt: 10 }));
await no(updateDoc(doc(employeeA, 'commerceOrders/o-emp2'),
  { status: 'rejected', rejectionReason: 'no' }));
await no(updateDoc(doc(employeeA, 'commerceOrders/o-emp'),
  { chat: [{ id: 'e1', sender: 'pharmacist', text: 'hi', time: 'now', sentAt: 10 }] }));

// Rx: pharmacy-app send/read-stamp shapes work for pharmacist+;
// employee view-only and may NOT stamp pharmacistReadAt (2026-12-25);
// approved thread stays approved.
const rx2Msgs = [{ id: 'p1', sender: 'patient', text: 'rx', time: 'now', sentAt: 1 }];
await ok(runTransaction(staffA, async (tx) => {
  const ref = doc(staffA, 'commerceRxThreads/rx-2');
  const snap = await tx.get(ref);
  tx.update(ref, {
    messages: [...snap.data().messages,
      { id: 'm-2', sender: 'pharmacist', text: 'متوفر', time: 'الآن', sentAt: 2 }],
    updatedAt: 2, pharmacistLastReplyAt: 2,
  });
}));
await no(updateDoc(doc(employeeA, 'commerceRxThreads/rx-2'), {
  messages: [...rx2Msgs,
    { id: 'm-3', sender: 'pharmacist', text: 'x', time: 'now', sentAt: 3 },
    { id: 'm-4', sender: 'pharmacist', text: 'y', time: 'now', sentAt: 4 }],
  updatedAt: 4, pharmacistLastReplyAt: 4 }));
await no(updateDoc(doc(employeeA, 'commerceRxThreads/rx-2'), { pharmacistReadAt: 5 }));
await no(updateDoc(doc(employee2A, 'commerceRxThreads/rx-2'), { pharmacistReadAt: 5 }));
await ok(updateDoc(doc(staffA, 'commerceRxThreads/rx-2'), { pharmacistReadAt: 5 }));
await no(updateDoc(doc(employeeA, 'commerceRxThreads/rx-2'),
  { quotedTotalEgp: 1, pharmacistReadAt: 6 }));
await ok(updateDoc(doc(staffA, 'commerceRxThreads/rx-approved'), {
  messages: [...rx2Msgs,
    { id: 'm-5', sender: 'pharmacist', text: 'تمام', time: 'الآن', sentAt: 5 }],
  updatedAt: 5, pharmacistLastReplyAt: 5 }));
await no(updateDoc(doc(staffA, 'commerceRxThreads/rx-approved'),
  { status: 'quoted', quotedTotalEgp: 1 }));

// Explicit staff roles on write.
await no(setDoc(doc(admin, 'commerceStaffRoles/norole2@test.local'),
  { email: 'norole2@test.local', pharmacyId: 'pharm-a', active: true }));
await no(setDoc(doc(admin, 'commerceStaffRoles/nopharmacy@test.local'),
  { email: 'nopharmacy@test.local', role: 'pharmacist', active: true }));
await ok(setDoc(doc(admin, 'commerceStaffRoles/newpharm@test.local'),
  { email: 'newpharm@test.local', role: 'pharmacist', pharmacyId: 'pharm-a', active: true }));
await no(setDoc(doc(admin, 'roles/no-role-user'), { pharmacyId: 'pharm-a' }));
await no(setDoc(doc(admin, 'roles/no-pharmacy-user'), { role: 'pharmacist' }));


// Atomic payment save (2026-12-25, getAfter): flags and identifiers
// must agree after the commit, first save included.
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'roles/manager-new'),
    { role: 'pharmacy_manager', pharmacyId: 'pharm-new' });
});
const managerNew = as('manager-new');
// First save enabling a transfer method with no identifier doc: denied.
await no(setDoc(doc(managerNew, 'commercePharmacies/pharm-new'),
  { paymentMethods: { cash: true, vodafone_cash: true, instapay: false },
    updatedAt: 1 }, { mergeFields: ['paymentMethods', 'updatedAt'] }));
// First save as one batch (identifiers + flags): allowed.
await ok((async () => {
  const batch = writeBatch(managerNew);
  batch.set(doc(managerNew, 'commercePharmacyPaymentPrivate/pharm-new'),
    { pharmacyId: 'pharm-new', vodafoneCashNumber: '01012345678',
      instapayId: '', accountName: 'New', updatedAt: 1 }, { merge: true });
  batch.set(doc(managerNew, 'commercePharmacies/pharm-new'),
    { paymentMethods: { cash: true, vodafone_cash: true, instapay: false },
      updatedAt: 1 }, { mergeFields: ['paymentMethods', 'updatedAt'] });
  await batch.commit();
})());
// Clearing the identifier while the method stays enabled: denied,
// alone and inside a batch that keeps it enabled.
await no(updateDoc(doc(managerNew, 'commercePharmacyPaymentPrivate/pharm-new'),
  { vodafoneCashNumber: '', updatedAt: 2 }));
await no((async () => {
  const batch = writeBatch(managerNew);
  batch.set(doc(managerNew, 'commercePharmacyPaymentPrivate/pharm-new'),
    { pharmacyId: 'pharm-new', vodafoneCashNumber: '', instapayId: '',
      accountName: 'New', updatedAt: 2 }, { merge: true });
  batch.set(doc(managerNew, 'commercePharmacies/pharm-new'),
    { paymentMethods: { cash: true, vodafone_cash: true, instapay: false },
      updatedAt: 2 }, { mergeFields: ['paymentMethods', 'updatedAt'] });
  await batch.commit();
})());
// Disabling + clearing in one batch: allowed. Re-enabling alone after
// the identifier is gone: denied. Operating-only update still works.
await ok((async () => {
  const batch = writeBatch(managerNew);
  batch.set(doc(managerNew, 'commercePharmacyPaymentPrivate/pharm-new'),
    { pharmacyId: 'pharm-new', vodafoneCashNumber: '', instapayId: '',
      accountName: 'New', updatedAt: 3 }, { merge: true });
  batch.set(doc(managerNew, 'commercePharmacies/pharm-new'),
    { paymentMethods: { cash: true, vodafone_cash: false, instapay: false },
      updatedAt: 3 }, { mergeFields: ['paymentMethods', 'updatedAt'] });
  await batch.commit();
})());
await no(setDoc(doc(managerNew, 'commercePharmacies/pharm-new'),
  { paymentMethods: { cash: true, vodafone_cash: true, instapay: false },
    updatedAt: 4 }, { mergeFields: ['paymentMethods', 'updatedAt'] }));
await ok(setDoc(doc(managerNew, 'commercePharmacies/pharm-new'),
  { operatingStatus: 'open', updatedAt: 4 }, { merge: true }));


// Fake-order policy (2026-12-25): server-only cancel/trust, frozen
// contact after dispatch, prepay dispatch gate.
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'commerceOrders/o-cancel'), order());
  await setDoc(doc(db, 'commerceOrders/o-prepay'), order({
    status: 'ready', deducted: true, courierUid: 'courier-x',
    payment: { method: 'instapay', status: 'awaiting_transfer', prepayRequired: true },
  }));
  await setDoc(doc(db, 'commerceOrders/o-prepay-paid'), order({
    status: 'ready', deducted: true, courierUid: 'courier-x',
    payment: { method: 'instapay', status: 'receipt_confirmed', prepayRequired: true },
  }));
  await setDoc(doc(db, 'commerceOrders/o-dispatched'), order({ status: 'picked_up', courierUid: 'courier-x' }));
  await setDoc(doc(db, 'commerceOrderContacts/o-dispatched'),
    { patientUid: 'patient-a', orderId: 'o-dispatched', pharmacyId: 'pharm-a', phone: '01012345678', address: 'addr' });
  await setDoc(doc(db, 'commerceOrderContacts/o-cancel'),
    { patientUid: 'patient-a', orderId: 'o-cancel', pharmacyId: 'pharm-a', phone: '01012345678', address: 'addr' });
  await setDoc(doc(db, 'commercePatientTrust/patient-a'), { patientUid: 'patient-a', points: 3, level: 'warning' });
  await setDoc(doc(db, 'commerceTrustReviews/o-cancel'), { orderId: 'o-cancel', patientUid: 'patient-a', state: 'pending_review' });
});
// Patient cancel is server-only now (both cancelledBy spellings denied).
await no(updateDoc(doc(patientA, 'commerceOrders/o-cancel'),
  { status: 'cancelled', cancelledAt: 2, cancelledBy: 'patient', updatedAt: 2 }));
await no(updateDoc(doc(patientA, 'commerceOrders/o-cancel'),
  { status: 'cancelled', cancelledAt: 2, cancelledBy: 'patient-a', updatedAt: 2 }));
// Policy stamps are server-only for pharmacy/patient/admin alike.
for (const db of [staffA, patientA, admin]) {
  await no(updateDoc(doc(db, 'commerceOrders/o-cancel'), { deliveryFailure: { reasonCode: 'x' } }));
  await no(updateDoc(doc(db, 'commerceOrders/o-cancel'), { cancellationRequest: { state: 'approved' } }));
  await no(updateDoc(doc(db, 'commerceOrders/o-cancel'), { expiresAt: 9999999999999 }));
}
// Trust record + review tasks: no direct client access for anyone.
for (const db of [patientA, staffA, admin, owner, courier, anon]) {
  await no(getDoc(doc(db, 'commercePatientTrust/patient-a')));
  await no(setDoc(doc(db, 'commercePatientTrust/patient-a'), { points: 0 }, { merge: true }));
  await no(getDoc(doc(db, 'commerceTrustReviews/o-cancel')));
}
// Contact edits: allowed pre-dispatch, frozen after picked_up.
await ok(updateDoc(doc(patientA, 'commerceOrderContacts/o-cancel'),
  { address: 'new address', updatedAt: 2 }));
await no(updateDoc(doc(patientA, 'commerceOrderContacts/o-dispatched'),
  { address: 'moved address', updatedAt: 2 }));
await no(updateDoc(doc(patientA, 'commerceOrderContacts/o-dispatched'),
  { phone: '01112345678', updatedAt: 2 }));
// Prepay gate: no dispatch/direct-deliver until receipt confirmed.
await no(updateDoc(doc(staffA, 'commerceOrders/o-prepay'), { status: 'picked_up' }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-prepay'), { status: 'delivered' }));
await no(updateDoc(doc(courier, 'commerceOrders/o-prepay'), { status: 'picked_up' }));
await no(updateDoc(doc(admin, 'commerceOrders/o-prepay'), { status: 'picked_up' }));
await ok(updateDoc(doc(staffA, 'commerceOrders/o-prepay-paid'), { status: 'picked_up' }));

// Payment proof (2026-12-26): screenshot readable only by the own
// patient and the assigned pharmacy owner/manager; server-written
// only; every transfer order dispatch-blocked until receipt confirmed.
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'commerceOrders/o-transfer'), order({
    status: 'ready', deducted: true, courierUid: 'courier-x',
    payment: { method: 'vodafone_cash', status: 'transfer_reported' },
  }));
  await setDoc(doc(db, 'commerceOrders/o-transfer-paid'), order({
    status: 'ready', deducted: true, courierUid: 'courier-x',
    payment: { method: 'vodafone_cash', status: 'receipt_confirmed' },
  }));
  await setDoc(doc(db, 'commerceOrders/o-cash-ready'), order({
    status: 'ready', deducted: true, courierUid: 'courier-x',
    payment: { method: 'cash', status: 'due_on_delivery' },
  }));
  await setDoc(doc(db, 'commerceOrderPaymentProofs/o-transfer'), {
    orderId: 'o-transfer', pharmacyId: 'pharm-a', patientUid: 'patient-a',
    method: 'vodafone_cash', amountDue: 120, status: 'submitted',
    imageDataUrl: 'data:image/jpeg;base64,AAAA', submittedAt: 1, updatedAt: 1,
  });
});
await ok(getDoc(doc(patientA, 'commerceOrderPaymentProofs/o-transfer')));
await ok(getDoc(doc(managerA, 'commerceOrderPaymentProofs/o-transfer')));
for (const db of [patientB, staffA, staffB, employeeA, admin, owner, courier, anon]) {
  await no(getDoc(doc(db, 'commerceOrderPaymentProofs/o-transfer')));
}
await no(getDocs(collection(managerA, 'commerceOrderPaymentProofs')));
await no(getDocs(collection(patientA, 'commerceOrderPaymentProofs')));
for (const db of [patientA, managerA, admin]) {
  await no(setDoc(doc(db, 'commerceOrderPaymentProofs/o-transfer'), { status: 'confirmed' }, { merge: true }));
  await no(deleteDoc(doc(db, 'commerceOrderPaymentProofs/o-transfer')));
}
// Transfer dispatch gate (no prepayRequired needed any more).
await no(updateDoc(doc(staffA, 'commerceOrders/o-transfer'), { status: 'picked_up' }));
await no(updateDoc(doc(staffA, 'commerceOrders/o-transfer'), { status: 'delivered' }));
await no(updateDoc(doc(courier, 'commerceOrders/o-transfer'), { status: 'picked_up' }));
await no(updateDoc(doc(admin, 'commerceOrders/o-transfer'), { status: 'picked_up' }));
await ok(updateDoc(doc(staffA, 'commerceOrders/o-transfer-paid'), { status: 'picked_up' }));
await ok(updateDoc(doc(courier, 'commerceOrders/o-cash-ready'), { status: 'picked_up' }));

// Promo codes (2026-12-26): no enumeration. A customer may get only the
// single code they typed; listing is admin or own-scope owner/manager.
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'commercePromos/SAVE10'),
    { code: 'SAVE10', scope: 'pharm-a', ownerLabel: 'A', discountPct: 10, maxUsesPerUser: 1, usedCount: 0, active: true });
  await setDoc(doc(db, 'commercePromos/ALL5'),
    { code: 'ALL5', scope: 'all', ownerLabel: 'admin', discountPct: 5, maxUsesPerUser: 1, usedCount: 0, active: true });
});
await ok(getDoc(doc(patientA, 'commercePromos/SAVE10'))); // typed code preview
await no(getDoc(doc(anon, 'commercePromos/SAVE10')));
await no(getDocs(collection(patientA, 'commercePromos'))); // no enumeration
await no(getDocs(collection(staffA, 'commercePromos')));
await no(getDocs(query(collection(managerA, 'commercePromos'), where('scope', '==', 'pharm-b'))));
await ok(getDocs(query(collection(managerA, 'commercePromos'), where('scope', '==', 'pharm-a'))));
await ok(getDocs(collection(admin, 'commercePromos')));

console.log(`All ${n} adversarial rules assertions passed.`);
await testEnv.cleanup();
