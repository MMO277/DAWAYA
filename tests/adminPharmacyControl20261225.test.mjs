import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePharmacyControlBody, aggregatePharmacyOrders,
  mergePharmacyRegistry, planPharmacyControl, handleAdminPharmacyControl,
  resetAdminPharmacySummaryCacheForTests,
} from '../functions/_adminPharmacyControlCore.js';
import { encodeFields, decodeFields, resetRateLimitsForTests } from '../functions/_orderFlowCore.js';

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
  assert.deepEqual(validatePharmacyControlBody({ action: 'summary' }), { action: 'summary', days: 30, refresh: false });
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
  assert.equal(plan.patches.pharmacyRecord, null); // missing records are never fabricated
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
  assert.equal(plan.patches.pharmacyRecord.status, 'archived');
  assert.equal(plan.patches.partner, null);
  assert.equal(plan.patches.pharmacyRecord.revokedOwnerUid, 'owner-trial');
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


test('strict validation, trimmed shared name, and no silent reason truncation', () => {
  assert.throws(() => validatePharmacyControlBody({ action: 'summary', days: '30' }), /رقمًا صحيحًا/);
  assert.throws(() => validatePharmacyControlBody({ action: 'summary', pharmacyId: 'p1' }), /غير مسموح/);
  assert.throws(() => validatePharmacyControlBody({
    action: 'set_status', pharmacyId: 'p1', decision: 'suspend', reason: 'x'.repeat(301),
  }), /300/);
  const plan = planPharmacyControl({
    pharmacyId: 'p1', decision: 'archive', reason: 'إنهاء <b>التعاون</b>',
    confirmName: '  صيدلية النور  ',
    partner: { ...partner, nameAr: '  صيدلية النور  ', partnershipStatus: 'suspended' },
    commerce: { ...commerce, partnershipStatus: 'suspended', operatingStatus: 'closed' },
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  });
  assert.equal(plan.name, 'صيدلية النور');
  assert.doesNotMatch(plan.audit.summaryAr, /[<>]/);
});

test('reactivate never manufactures verification/publication and archive preserves audit stamps', () => {
  const plan = planPharmacyControl({
    pharmacyId: 'p1', decision: 'reactivate', reason: 'تم حل المشكلة',
    partner: { ...partner, partnershipStatus: 'suspended', publicationStatus: 'draft' },
    commerce: { ...commerce, partnershipStatus: 'suspended', operatingStatus: 'closed' },
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  });
  assert.equal(plan.patches.partner.verificationStatus, undefined);
  assert.equal(plan.patches.commerce.verificationStatus, undefined);
  assert.equal(plan.patches.partner.publicationStatus, 'hidden');
  assert.equal(plan.patches.partner.visibility.showOnWebsite, false);
  assert.throws(() => planPharmacyControl({
    pharmacyId: 'p1', decision: 'suspend', reason: 'تكرار',
    partner: { ...partner, partnershipStatus: 'suspended' }, commerce,
    activeOrderCount: 0, actorUid: 'admin-1', now: 1000,
  }), /موقوفة أصلًا/);
  assert.throws(() => planPharmacyControl({
    pharmacyId: 'p1', decision: 'archive', reason: 'إنهاء', confirmName: 'صيدلية النور',
    partner: { ...partner, partnershipStatus: 'suspended' },
    commerce: { ...commerce, partnershipStatus: 'suspended' },
    activeOrderCount: 0, activeRxCount: 1, actorUid: 'admin-1', now: 1000,
  }), /روشتة مفتوحة/);
});

test('canonical commerce id merges once and orphan order metrics do not create ghost pharmacies', () => {
  const rows = mergePharmacyRegistry(
    [{ id: 'p1', ...partner }],
    [{ id: 'commerce-doc-9', canonicalPharmacyId: 'p1', ...commerce }],
    new Map([
      ['p1', { ...aggregatePharmacyOrders([]).get('p1'), activeOrders: 2, revenueEgp: 10 }],
      ['ghost', { activeOrders: 99, revenueEgp: 999 }],
    ]),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pharmacyId, 'p1');
  assert.equal(rows[0].hasCommerceRecord, true);
  assert.equal(rows[0].metrics.activeOrders, 2);
});

test('revenue excludes unconfirmed transfer and subtracts refund due; failure uses masked state', () => {
  const metrics = aggregatePharmacyOrders([
    { pharmacyId: 'p1', status: 'delivered', collectedCash: 500, payment: { method: 'vodafone_cash', status: 'awaiting_transfer' } },
    { pharmacyId: 'p1', status: 'partial_return', collectedCash: 300, payment: { method: 'instapay', status: 'receipt_confirmed', refund: { state: 'refund_due', amount: 50 } } },
    { pharmacyId: 'p1', status: 'returned', deliveryFailure: { state: 'returned' } },
  ]);
  assert.equal(metrics.get('p1').revenueEgp, 250);
  assert.equal(metrics.get('p1').failedDeliveryOrders, 1);
});

/* Handler authorization/privacy/revocation with fake Firestore + RSA tokens. */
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
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid: 'admin-test-kid', typ: 'JWT' })));
  const body = b64u(new TextEncoder().encode(JSON.stringify({
    sub: uid, aud: 'dawaya-staging-962ea',
    iss: 'https://securetoken.google.com/dawaya-staging-962ea',
    iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10,
  })));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
}

test('handler: patient/pharmacy 403, admin summary masked, archive revokes tenant staff only', async () => {
  resetRateLimitsForTests();
  resetAdminPharmacySummaryCacheForTests();
  const { pair, jwk, pem } = await makeKeys();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_WEB_API_KEY: 'test-web-key',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem, project_id: 'dawaya-staging-962ea',
    }),
  };
  const docs = {
    'roles/admin1': { role: 'owner', pharmacyId: 'p1' },
    'roles/patient1': { role: 'patient' },
    'roles/pharm1': { role: 'pharmacist', pharmacyId: 'p1' },
    'roles/owner1': { role: 'pharmacy_owner', pharmacyId: 'p1' },
    'partners/p1': { ...partner, partnershipStatus: 'suspended', publicationStatus: 'hidden' },
    'commercePharmacies/commerce-doc-9': {
      ...commerce, canonicalPharmacyId: 'p1', partnershipStatus: 'suspended', operatingStatus: 'closed',
    },
    'pharmacies/p1': { name: 'صيدلية النور', status: 'suspended', ownerUid: 'owner1', verificationStatus: 'verified' },
  };
  const queryRows = {
    partners: [{ id: 'p1', data: docs['partners/p1'] }],
    commercePharmacies: [{ id: 'commerce-doc-9', data: docs['commercePharmacies/commerce-doc-9'] }],
    pharmacies: [{ id: 'p1', data: docs['pharmacies/p1'] }],
    commerceOrders: [{ id: 'o1', data: { pharmacyId: 'p1', status: 'delivered', collectedCash: 100, createdAt: Date.now() } }],
    commerceRxThreads: [],
    pharmacyApplications: [{ id: 'app1', data: { approvedPharmacyId: 'p1', status: 'suspended' } }],
    partnerBranches: [{ id: 'branch1', data: { partnerId: 'p1', published: true, branchStatus: 'active' } }],
    commerceStaffRoles: [
      { id: 'staff@test.local', data: { pharmacyId: 'p1', role: 'pharmacist', active: true, uid: 'staff1' } },
      { id: 'admin@test.local', data: { pharmacyId: 'p1', role: 'admin', active: true, uid: 'admin1' } },
      { id: 'chain@test.local', data: { pharmacyId: 'p1', role: 'chain_owner', active: true, uid: 'chain1' } },
      { id: 'courier@test.local', data: { pharmacyId: 'p1', role: 'courier', active: true, uid: 'courier1' } },
    ],
    roles: [
      { id: 'admin1', data: docs['roles/admin1'] },
      { id: 'owner1', data: docs['roles/owner1'] },
      { id: 'pharm1', data: docs['roles/pharm1'] },
    ],
    pharmacyEmployees: [{ id: 'emp1', data: { pharmacyId: 'p1', role: 'employee', active: true, uid: 'emp1' } }],
  };
  const queries = [];
  const commits = [];
  let commitFailures = 1;
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    const parsed = new URL(u);
    if (parsed.hostname === 'www.googleapis.com') return { ok: true, json: async () => ({ keys: [{ kid: 'admin-test-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (parsed.hostname === 'oauth2.googleapis.com') return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (parsed.hostname === 'identitytoolkit.googleapis.com') {
      const token = JSON.parse(opts.body).idToken;
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      return { ok: true, json: async () => ({ users: [{ localId: payload.sub, validSince: '0' }] }) };
    }
    if (u.endsWith(':runQuery')) {
      const query = JSON.parse(opts.body).structuredQuery;
      queries.push(query);
      const collection = query.from[0].collectionId;
      const rows = collection === 'commerceOrders' && !query.orderBy ? [] : (queryRows[collection] || []);
      return {
        ok: true, status: 200,
        json: async () => rows.map((row) => ({ document: {
          name: `projects/dawaya-staging-962ea/databases/(default)/documents/${collection}/${row.id}`,
          updateTime: '2026-12-25T00:00:00Z', fields: encodeFields(row.data),
        } })),
      };
    }
    if (u.endsWith(':commit')) {
      commits.push(JSON.parse(opts.body));
      if (commitFailures > 0) { commitFailures -= 1; return { ok: false, status: 412, json: async () => ({}) }; }
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const path = decodeURIComponent(u.split('/documents/')[1] || '');
    if (docs[path]) return { ok: true, status: 200, json: async () => ({
      name: `projects/dawaya-staging-962ea/databases/(default)/documents/${path}`,
      updateTime: '2026-12-25T00:00:00Z', fields: encodeFields(docs[path]),
    }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const call = async (uid, body) => {
    const token = uid ? await signToken(pair, uid) : '';
    const request = new Request('https://dawaya-staging.pages.dev/api/admin/pharmacy-control', {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json', Origin: 'https://dawaya.online',
      },
      body: JSON.stringify(body),
    });
    const resp = await handleAdminPharmacyControl({ request, env }, fetchFn);
    return { status: resp.status, data: await resp.json() };
  };

  assert.equal((await call('', { action: 'summary', days: 30 })).status, 401);
  assert.equal((await call('patient1', { action: 'summary', days: 30 })).status, 403);
  assert.equal((await call('pharm1', { action: 'summary', days: 30 })).status, 403);
  const summary = await call('admin1', { action: 'summary', days: 30 });
  assert.equal(summary.status, 200);
  assert.equal(summary.data.pharmacies.length, 1);
  assert.equal(summary.data.pharmacies[0].metrics.revenueEgp, 100);
  const selectedFields = queries.flatMap((q) => (q.select?.fields || []).map((f) => f.fieldPath));
  for (const forbidden of ['chat', 'messages', 'prescriptionImageUrl', 'patientUid', 'patientName', 'items', 'contact', 'inventories', 'costPrice'])
    assert.equal(selectedFields.includes(forbidden), false, forbidden);

  const archived = await call('admin1', {
    action: 'set_status', pharmacyId: 'p1', decision: 'archive',
    reason: 'إنهاء التعاون بعد الإيقاف', confirmName: 'صيدلية النور',
  });
  assert.equal(archived.status, 200);
  assert.equal(commits.length, 2); // 412 conflict replanned once
  const writes = commits[1].writes;
  const writeNames = writes.map((w) => w.update.name);
  assert.ok(writeNames.some((name) => name.endsWith('/commercePharmacies/commerce-doc-9')));
  assert.ok(writeNames.some((name) => name.endsWith('/partnerBranches/branch1')));
  assert.ok(writeNames.some((name) => name.endsWith('/pharmacyEmployees/emp1')));
  assert.ok(writeNames.some((name) => name.endsWith('/roles/owner1')));
  assert.ok(writeNames.some((name) => name.endsWith('/roles/pharm1')));
  assert.equal(writeNames.some((name) => name.endsWith('/roles/admin1')), false);
  assert.equal(writeNames.some((name) => name.includes('chain@test.local')), false);
  assert.equal(writeNames.some((name) => name.includes('courier@test.local')), false);
  const auditWrite = writes.find((w) => w.update.name.includes('/adminAuditLogs/'));
  const audit = decodeFields(auditWrite.update.fields);
  assert.equal(audit.action, 'partner_archived');
  assert.ok(audit.id);
  assert.equal(typeof audit.timestamp, 'number');
});
