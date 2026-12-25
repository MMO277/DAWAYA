import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePharmacyControlBody, aggregatePharmacyOrders,
  mergePharmacyRegistry, planPharmacyControl,
} from '../functions/_adminPharmacyControlCore.js';

const partner = {
  nameAr: 'صيدلية النور', ownerUid: 'owner-1', verificationStatus: 'verified',
  partnershipStatus: 'active', publicationStatus: 'published',
  visibilityStatus: 'visible', visibility: { showOnWebsite: true },
};
const commerce = {
  name: 'صيدلية النور', verificationStatus: 'verified',
  partnershipStatus: 'active', operatingStatus: 'open',
};

test('summary validation bounds the follow-up window', () => {
  assert.deepEqual(validatePharmacyControlBody({ action: 'summary' }), { action: 'summary', days: 30 });
  assert.throws(() => validatePharmacyControlBody({ action: 'summary', days: 365 }), /90/);
  assert.throws(() => validatePharmacyControlBody({ action: 'summary', chat: true }), /غير مسموح/);
});

test('aggregate revenue uses delivered and partial orders only', () => {
  const metrics = aggregatePharmacyOrders([
    { pharmacyId: 'p1', status: 'delivered', collectedCash: 500, createdAt: 10, deliveredAt: 20 },
    { pharmacyId: 'p1', status: 'partial_return', collectedCash: 200, createdAt: 30, deliveredAt: 40 },
    { pharmacyId: 'p1', status: 'pending', total: 999, createdAt: 50 },
    { pharmacyId: 'p1', status: 'returned', collectedCash: 300, createdAt: 60 },
    { pharmacyId: 'p2', status: 'cancelled', total: 100, createdAt: 70 },
  ]);
  assert.equal(metrics.get('p1').revenueEgp, 700);
  assert.equal(metrics.get('p1').activeOrders, 1);
  assert.equal(metrics.get('p1').averageDeliveredEgp, 350);
  assert.equal(metrics.get('p2').cancelledOrders, 1);
});

test('registry merge does not let stale active commerce hide suspension', () => {
  const rows = mergePharmacyRegistry(
    [{ id: 'p1', ...partner, partnershipStatus: 'suspended' }],
    [{ id: 'p1', ...commerce }],
    new Map(),
  );
  assert.equal(rows[0].partnershipStatus, 'suspended');
});

test('suspend stops new orders on both records but keeps staff for active orders', () => {
  const plan = planPharmacyControl({
    pharmacyId: 'p1', decision: 'suspend', reason: 'شكاوى جودة متكررة',
    partner, commerce, activeOrderCount: 2, actorUid: 'admin-1', now: 1000,
  });
  assert.equal(plan.patches.partner.partnershipStatus, 'suspended');
  assert.equal(plan.patches.commerce.partnershipStatus, 'suspended');
  assert.equal(plan.patches.commerce.operatingStatus, 'closed');
  assert.equal(plan.revokeStaffAccess, false);
});

test('remove trial is blocked by active orders and exact-name confirmation', () => {
  assert.throws(() => planPharmacyControl({
    pharmacyId: 'p1', decision: 'remove_trial', reason: 'انتهت التجربة',
    confirmName: 'صيدلية النور', partner, commerce,
    activeOrderCount: 1, actorUid: 'admin-1', now: 1000,
  }), /طلب شغال/);
  assert.throws(() => planPharmacyControl({
    pharmacyId: 'p1', decision: 'remove_trial', reason: 'انتهت التجربة',
    confirmName: 'غلط', partner, commerce,
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  }), /بالظبط/);
});

test('remove trial soft-removes, revokes ownerUid and staff, retains audit', () => {
  const plan = planPharmacyControl({
    pharmacyId: 'p1', decision: 'remove_trial', reason: 'الصيدلية اختارت تنهي التجربة',
    confirmName: 'صيدلية النور',
    partner: { ...partner, partnershipStatus: 'suspended' },
    commerce: { ...commerce, partnershipStatus: 'suspended', operatingStatus: 'closed' },
    activeOrderCount: 0, actorUid: 'admin-1', actorRole: 'owner', now: 1000,
  });
  assert.equal(plan.patches.partner.partnershipStatus, 'archived');
  assert.equal(plan.patches.partner.ownerUid, '');
  assert.equal(plan.patches.partner.revokedOwnerUid, 'owner-1');
  assert.equal(plan.patches.pharmacyRecord.ownerUid, '');
  assert.equal(plan.revokeStaffAccess, true);
  assert.match(plan.audit.summaryAr, /إنهاء تجربة/);
});

test('reactivate requires a verified pharmacy', () => {
  assert.throws(() => planPharmacyControl({
    pharmacyId: 'p1', decision: 'reactivate', reason: 'تم حل المشكلة',
    partner: { ...partner, verificationStatus: 'unverified' },
    commerce: { ...commerce, verificationStatus: 'unverified' },
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  }), /مش موثقة/);
});

test('pharmacy-only trial record appears in admin registry and can be removed', () => {
  const rec = { id: 'trial-1', name: 'صيدلية تجريبية', city: 'المنصورة', status: 'approved', verificationStatus: 'verified', ownerUid: 'owner-trial' };
  const rows = mergePharmacyRegistry([], [], new Map(), [rec]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'صيدلية تجريبية');
  assert.equal(rows[0].partnershipStatus, 'active');
  assert.equal(rows[0].hasPharmacyRecord, true);
  const plan = planPharmacyControl({
    pharmacyId: 'trial-1', decision: 'remove_trial', reason: 'انتهت التجربة',
    confirmName: 'صيدلية تجريبية', partner: null, commerce: null,
    pharmacyRecord: { ...rec, status: 'suspended' }, activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  });
  assert.equal(plan.patches.pharmacyRecord.status, 'trial_ended');
  assert.equal(plan.patches.partner.revokedOwnerUid, 'owner-trial');
  assert.equal(plan.revokeStaffAccess, true);
});


test('lifecycle cannot remove an active pharmacy or reactivate a removed one', () => {
  assert.throws(() => planPharmacyControl({
    pharmacyId: 'p1', decision: 'archive', reason: 'إنهاء التعاون',
    confirmName: 'صيدلية النور', partner, commerce,
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  }), /أوقف الصيدلية مؤقتًا الأول/);
  assert.throws(() => planPharmacyControl({
    pharmacyId: 'p1', decision: 'reactivate', reason: 'رجوع',
    partner: { ...partner, partnershipStatus: 'archived', ownerUid: '', revokedOwnerUid: 'owner-1' },
    commerce: { ...commerce, partnershipStatus: 'archived', operatingStatus: 'closed' },
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  }), /صلاحيات فريقها اتلغت/);
  const plan = planPharmacyControl({
    pharmacyId: 'p1', decision: 'reactivate', reason: 'تم حل المشكلة',
    partner: { ...partner, partnershipStatus: 'suspended' },
    commerce: { ...commerce, partnershipStatus: 'suspended', operatingStatus: 'closed' },
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  });
  assert.equal(plan.patches.commerce.partnershipStatus, 'active');
  assert.equal(plan.patches.commerce.operatingStatus, 'closed');
});
