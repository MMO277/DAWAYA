import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePharmacyTeamBody,
  handlePharmacyTeam,
} from '../functions/_accountRolesCore.js';
import {
  encodeFields, decodeFields, resetRateLimitsForTests,
} from '../functions/_orderFlowCore.js';

test('team body validation: only contract roles, strict fields', () => {
  assert.deepEqual(
    validatePharmacyTeamBody({ action: 'assign', code: '123456', role: 'manager' }),
    { action: 'assign', code: 'DW-123456', role: 'manager', pharmacyId: '' },
  );
  for (const role of ['owner', 'admin', 'warehouse', 'pharmacy_owner',
    'super_admin', 'warehouse_owner', 'pharmacy_manager', 'customer']) {
    assert.throws(
      () => validatePharmacyTeamBody({ action: 'assign', code: 'DW-123456', role }),
      (e) => e.code === 'ROLE_INVALID' && e.status === 400,
      `granting ${role} must be rejected`,
    );
  }
  assert.throws(() => validatePharmacyTeamBody({ action: 'lookup', code: 'nope' }),
    (e) => e.code === 'CODE_INVALID');
  assert.throws(() => validatePharmacyTeamBody({ action: 'list', uid: 'x' }),
    (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validatePharmacyTeamBody({ action: 'suspend', uid: '../x' }),
    (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validatePharmacyTeamBody({ action: 'promote' }),
    (e) => e.code === 'INVALID_INPUT');
});

/* ---------- handler with an in-memory Firestore REST fake ---------- */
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
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid: 'team-kid', typ: 'JWT' })));
  const body = b64u(new TextEncoder().encode(JSON.stringify({
    sub: uid, aud: 'dawaya-staging-962ea',
    iss: 'https://securetoken.google.com/dawaya-staging-962ea',
    iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10,
    email: `${uid}@example.test`, email_verified: true, name: `User ${uid}`,
  })));
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
}

test('pharmacy team: owner-only list/lookup/assign/suspend/remove with adversarial denials', async () => {
  resetRateLimitsForTests();
  const { pair, jwk, pem } = await makeKeys();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem,
      project_id: 'dawaya-staging-962ea',
    }),
  };

  const docs = new Map();
  const person = (uid, name, code, roleDoc, staffDoc) => {
    docs.set(`customerProfiles/${uid}`, { uid, email: `${uid}@example.test`, displayName: name });
    if (code) {
      docs.set(`accountCodes/${code}`, { code, uid, active: true });
      docs.set(`accountCodeByUid/${uid}`, { code, uid, active: true });
    }
    if (roleDoc) docs.set(`roles/${uid}`, { email: `${uid}@example.test`, displayName: name, shortCode: code || '', ...roleDoc });
    if (staffDoc) docs.set(`commerceStaffRoles/${uid}@example.test`, { name, email: `${uid}@example.test`, uid, shortCode: code || '', ...staffDoc });
  };
  docs.set('commercePharmacies/ph1', { id: 'ph1', name: 'صيدلية واحدة' });
  docs.set('commercePharmacies/ph2', { id: 'ph2', name: 'صيدلية اتنين' });
  docs.set('pharmacies/ph1', { id: 'ph1', ownerUid: 'owner1' });
  docs.set('pharmacies/ph2', { id: 'ph2', ownerUid: 'owner2' });
  docs.set('commercePharmacyPrivate/ph1', {
    pharmacyId: 'ph1', inventories: {},
    couriers: [{ id: 'courier-x', uid: 'courier1', email: 'courier1@example.test', name: 'Courier One', active: true }],
    courierUids: ['courier1'], courierEmails: ['courier1@example.test'],
  });

  person('owner1', 'Owner One', 'DW-AAAAA-AAAAA',
    { role: 'pharmacy_owner', pharmacyId: 'ph1', active: true },
    { role: 'pharmacy_owner', pharmacyId: 'ph1', active: true });
  person('owner2', 'Owner Two', 'DW-BBBBB-BBBBB',
    { role: 'pharmacy_owner', pharmacyId: 'ph2', active: true }, null);
  person('coowner1', 'Co Owner', 'DW-CCCCC-CCCCC',
    { role: 'pharmacy_owner', pharmacyId: 'ph1', active: true }, null);
  person('manager1', 'Manager One', 'DW-DDDDD-DDDDD',
    { role: 'pharmacy_manager', pharmacyId: 'ph1', active: true },
    { role: 'pharmacy_manager', pharmacyId: 'ph1', active: true });
  person('employee1', 'Employee One', 'DW-EEEEE-EEEEE',
    { role: 'employee', pharmacyId: 'ph1', active: true },
    { role: 'employee', pharmacyId: 'ph1', active: true });
  person('courier1', 'Courier One', 'DW-FFFFF-FFFFF',
    { role: 'courier', pharmacyId: 'ph1', active: true },
    { role: 'courier', pharmacyId: 'ph1', active: true });
  person('suspended1', 'Suspended One', 'DW-GGGGG-GGGGG',
    { role: 'employee', pharmacyId: 'ph1', active: false },
    { role: 'employee', pharmacyId: 'ph1', active: false });
  person('staffonly1', 'Staff Only', 'DW-HHHHH-HHHHH', null,
    { role: 'pharmacist', pharmacyId: 'ph1', active: true });
  person('other1', 'Other Pharmacist', 'DW-JJJJJ-JJJJJ',
    { role: 'pharmacist', pharmacyId: 'ph2', active: true },
    { role: 'pharmacist', pharmacyId: 'ph2', active: true });
  person('suspendedother1', 'Suspended Other', 'DW-KKKKK-KKKKK',
    { role: 'employee', pharmacyId: 'ph2', active: false },
    { role: 'employee', pharmacyId: 'ph2', active: false });
  person('candidate1', 'Candidate One', 'DW-123456', null, null);
  person('candidate2', 'Candidate Two', 'DW-MMMMM-MMMMM', null, null);
  person('admin1', 'Platform Admin', 'DW-NNNNN-NNNNN',
    { role: 'admin', pharmacyId: '', active: true }, null);
  person('warehouse1', 'Warehouse Owner', 'DW-PPPPP-PPPPP',
    { role: 'warehouse_owner', warehouseId: 'wh1', active: true }, null);
  person('customer1', 'Plain Customer', 'DW-QQQQQ-QQQQQ', null, null);

  let version = 1;
  const rawDoc = (path) => ({
    name: `projects/dawaya-staging-962ea/databases/(default)/documents/${path}`,
    updateTime: `t${version}`,
    fields: encodeFields(docs.get(path)),
  });
  const pathFromName = (name) => decodeURIComponent(name.split('/documents/')[1] || '');

  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    const parsed = new URL(u);
    if (parsed.hostname === 'www.googleapis.com')
      return { ok: true, json: async () => ({ keys: [{ kid: 'team-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (parsed.hostname === 'oauth2.googleapis.com')
      return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (u.endsWith(':commit')) {
      const { writes } = JSON.parse(opts.body);
      for (const write of writes) {
        const path = pathFromName(write.update?.name || write.delete || '');
        if (write.currentDocument?.exists === false && docs.has(path))
          return { ok: false, status: 409, json: async () => ({}) };
        if (write.currentDocument?.updateTime
            && write.currentDocument.updateTime !== `t${version}`)
          return { ok: false, status: 409, json: async () => ({}) };
      }
      for (const write of writes) {
        if (write.delete) { docs.delete(pathFromName(write.delete)); continue; }
        const path = pathFromName(write.update.name);
        const incoming = decodeFields(write.update.fields);
        const mask = write.updateMask?.fieldPaths || Object.keys(incoming);
        const next = { ...(docs.get(path) || {}) };
        for (const field of mask) {
          if (field in incoming) next[field] = incoming[field];
          else delete next[field];
        }
        docs.set(path, next);
      }
      version += 1;
      return { ok: true, status: 200, json: async () => ({}) };
    }
    if (u.endsWith(':batchGet')) {
      const rows = JSON.parse(opts.body).documents.map((name) => {
        const path = pathFromName(name);
        return docs.has(path) ? { found: rawDoc(path) } : { missing: name };
      });
      return { ok: true, status: 200, json: async () => rows };
    }
    if (u.endsWith(':runQuery')) {
      const query = JSON.parse(opts.body).structuredQuery;
      const collection = query.from[0].collectionId;
      const field = query.where.fieldFilter.field.fieldPath;
      const value = query.where.fieldFilter.value.stringValue;
      const rows = [...docs.entries()]
        .filter(([path, data]) => path.startsWith(`${collection}/`)
          && !path.slice(collection.length + 1).includes('/')
          && String(data[field] || '') === value)
        .slice(0, query.limit || 20)
        .map(([path]) => ({ document: rawDoc(path) }));
      return { ok: true, status: 200, json: async () => rows };
    }
    const path = decodeURIComponent((u.split('/documents/')[1] || '').split('?')[0]);
    if (docs.has(path))
      return { ok: true, status: 200, json: async () => rawDoc(path) };
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const call = async (uid, body) => {
    const headers = { 'Content-Type': 'application/json', Origin: 'https://dawaya-pharmacy.pages.dev' };
    if (uid) headers.Authorization = `Bearer ${await signToken(pair, uid)}`;
    const request = new Request('https://dawaya.online/api/pharmacy/team', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    const resp = await handlePharmacyTeam({ request, env }, fetchFn);
    return { status: resp.status, data: await resp.json() };
  };

  // Unauthenticated -> 401, contract error shape.
  const unauth = await call(null, { action: 'list' });
  assert.equal(unauth.status, 401);
  assert.equal(unauth.data.ok, false);
  assert.equal(unauth.data.code, 'UNAUTHORIZED');
  assert.match(unauth.data.error, /[\u0600-\u06FF]/);

  // Non-owners cannot appoint or even list: manager, employee,
  // courier, platform admin (non-owner), plain customer.
  for (const uid of ['manager1', 'employee1', 'courier1', 'admin1', 'customer1']) {
    const list = await call(uid, { action: 'list' });
    assert.equal(list.status, 403, `${uid} list must be denied`);
    const assign = await call(uid, { action: 'assign', code: 'DW-123456', role: 'employee' });
    assert.equal(assign.status, 403, `${uid} assign must be denied`);
    const lookup = await call(uid, { action: 'lookup', code: 'DW-123456' });
    assert.equal(lookup.status, 403, `${uid} lookup must be denied`);
  }
  assert.equal(docs.has('roles/candidate1'), false);

  // Owner list: own pharmacy only, contract shape, no email/phone.
  const list = await call('owner1', { action: 'list' });
  assert.equal(list.status, 200, JSON.stringify(list.data));
  assert.equal(list.data.pharmacyId, 'ph1');
  const byUid = new Map(list.data.members.map((m) => [m.uid, m]));
  assert.equal(byUid.get('owner1').role, 'owner');
  assert.equal(byUid.get('manager1').role, 'manager');
  assert.equal(byUid.get('manager1').status, 'active');
  assert.equal(byUid.get('suspended1').status, 'suspended');
  assert.equal(byUid.get('staffonly1').role, 'pharmacist');
  assert.equal(byUid.has('other1'), false);
  assert.equal(byUid.has('owner2'), false);
  assert.equal(JSON.stringify(list.data).includes('@example.test'), false);

  // Other pharmacy's owner: list isolation + cannot suspend/remove ours.
  const list2 = await call('owner2', { action: 'list' });
  assert.equal(list2.status, 200);
  assert.equal(list2.data.pharmacyId, 'ph2');
  assert.ok(list2.data.members.some((m) => m.uid === 'other1'));
  assert.equal(list2.data.members.some((m) => m.uid === 'manager1'), false);
  assert.equal((await call('owner2', { action: 'suspend', uid: 'manager1' })).status, 404);
  assert.equal((await call('owner2', { action: 'remove', uid: 'manager1' })).status, 404);
  assert.equal(docs.get('roles/manager1').active, true);

  // Client-supplied pharmacyId is verified, never trusted.
  assert.equal((await call('owner1', { action: 'list', pharmacyId: 'ph2' })).status, 403);
  assert.equal((await call('owner1', { action: 'list', pharmacyId: 'ph1' })).status, 200);

  // Lookup: legacy + expanded codes, no email/phone/uid, unknown 404.
  const lookup = await call('owner1', { action: 'lookup', code: '123456' });
  assert.equal(lookup.status, 200, JSON.stringify(lookup.data));
  assert.deepEqual(lookup.data.person, {
    name: 'Candidate One', code: 'DW-123456',
    currentRole: 'customer', currentPharmacyId: '',
  });
  const lookupOther = await call('owner1', { action: 'lookup', code: 'dw jjjjj-jjjjj' });
  assert.equal(lookupOther.data.person.currentRole, 'pharmacist');
  assert.equal(lookupOther.data.person.currentPharmacyId, 'ph2');
  assert.equal(JSON.stringify(lookupOther.data).includes('@'), false);
  assert.equal('uid' in lookupOther.data.person, false);
  const lookupUnknown = await call('owner1', { action: 'lookup', code: 'DW-ZZZZZ-ZZZZZ' });
  assert.equal(lookupUnknown.status, 404);
  assert.equal(lookupUnknown.data.code, 'ACCOUNT_NOT_FOUND');

  // Assign a candidate (legacy code) as pharmacist; all bindings + audit.
  const assigned = await call('owner1', { action: 'assign', code: 'DW-123456', role: 'pharmacist' });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.data));
  assert.deepEqual(assigned.data.member, {
    uid: 'candidate1', name: 'Candidate One', code: 'DW-123456',
    role: 'pharmacist', status: 'active',
  });
  assert.equal(docs.get('roles/candidate1').role, 'pharmacist');
  assert.equal(docs.get('roles/candidate1').pharmacyId, 'ph1');
  assert.equal(docs.get('userRoles/candidate1').role, 'pharmacist');
  assert.equal(docs.get('commerceStaffRoles/candidate1@example.test').role, 'pharmacist');
  const audit = [...docs.entries()]
    .filter(([path]) => path.startsWith('accountRoleAuditLogs/'))
    .map(([, d]) => d);
  const assignAudit = audit.find((d) => d.action === 'team-assign' && d.targetCode === 'DW-123456');
  assert.ok(assignAudit);
  assert.equal(assignAudit.actorCode, 'DW-AAAAA-AAAAA');
  assert.equal(assignAudit.newRole, 'pharmacist');
  assert.equal(assignAudit.pharmacyId, 'ph1');
  assert.ok(assignAudit.createdAt > 0);

  // Re-assigning an own member to another allowed role is OK,
  // including reactivating a suspended own member.
  const promoted = await call('owner1', { action: 'assign', code: 'DW-EEEEE-EEEEE', role: 'manager' });
  assert.equal(promoted.status, 200, JSON.stringify(promoted.data));
  assert.equal(docs.get('roles/employee1').role, 'pharmacy_manager');
  const reactivated = await call('owner1', { action: 'assign', code: 'DW-GGGGG-GGGGG', role: 'employee' });
  assert.equal(reactivated.status, 200);
  assert.equal(docs.get('roles/suspended1').active, true);

  // Courier assignment creates the private courier entry; moving the
  // courier to a non-courier role deactivates it.
  const courierAssigned = await call('owner1', { action: 'assign', code: 'DW-MMMMM-MMMMM', role: 'courier' });
  assert.equal(courierAssigned.status, 200, JSON.stringify(courierAssigned.data));
  assert.ok(docs.get('commercePharmacyPrivate/ph1').courierUids.includes('candidate2'));
  const courierMoved = await call('owner1', { action: 'assign', code: 'DW-MMMMM-MMMMM', role: 'employee' });
  assert.equal(courierMoved.status, 200);
  assert.equal(docs.get('commercePharmacyPrivate/ph1').courierUids.includes('candidate2'), false);

  // Stealing an active member of another pharmacy -> 409, unchanged.
  const steal = await call('owner1', { action: 'assign', code: 'DW-JJJJJ-JJJJJ', role: 'employee' });
  assert.equal(steal.status, 409);
  assert.equal(steal.data.code, 'MEMBER_OF_OTHER_PHARMACY');
  assert.equal(docs.get('roles/other1').pharmacyId, 'ph2');
  // A suspended member of another pharmacy holds no active role there.
  const suspendedSteal = await call('owner1', { action: 'assign', code: 'DW-KKKKK-KKKKK', role: 'employee' });
  assert.equal(suspendedSteal.status, 200, JSON.stringify(suspendedSteal.data));
  assert.equal(docs.get('roles/suspendedother1').pharmacyId, 'ph1');

  // Existing owner/admin/warehouse cannot be overwritten.
  assert.equal((await call('owner1', { action: 'assign', code: 'DW-CCCCC-CCCCC', role: 'employee' })).status, 403);
  assert.equal((await call('owner1', { action: 'assign', code: 'DW-BBBBB-BBBBB', role: 'employee' })).status, 403);
  assert.equal((await call('owner1', { action: 'assign', code: 'DW-NNNNN-NNNNN', role: 'employee' })).status, 403);
  assert.equal((await call('owner1', { action: 'assign', code: 'DW-PPPPP-PPPPP', role: 'employee' })).status, 409);
  assert.equal(docs.get('roles/coowner1').role, 'pharmacy_owner');
  assert.equal(docs.get('roles/admin1').role, 'admin');

  // Granting owner/admin/warehouse through the contract is rejected.
  for (const role of ['owner', 'admin', 'warehouse']) {
    const grant = await call('owner1', { action: 'assign', code: 'DW-QQQQQ-QQQQQ', role });
    assert.equal(grant.status, 400, `grant ${role}`);
  }
  assert.equal(docs.has('roles/customer1'), false);

  // Self-modification is rejected on every action.
  assert.equal((await call('owner1', { action: 'assign', code: 'DW-AAAAA-AAAAA', role: 'manager' })).status, 403);
  assert.equal((await call('owner1', { action: 'suspend', uid: 'owner1' })).status, 403);
  assert.equal((await call('owner1', { action: 'remove', uid: 'owner1' })).status, 403);
  // Co-owner cannot be suspended/removed either.
  assert.equal((await call('owner1', { action: 'suspend', uid: 'coowner1' })).status, 403);
  assert.equal((await call('owner1', { action: 'remove', uid: 'coowner1' })).status, 403);

  // Suspend own member (incl. staff-binding-only), idempotent, then remove.
  const suspended = await call('owner1', { action: 'suspend', uid: 'candidate1' });
  assert.equal(suspended.status, 200, JSON.stringify(suspended.data));
  assert.deepEqual(suspended.data, { ok: true });
  assert.equal(docs.get('roles/candidate1').active, false);
  assert.equal(docs.get('commerceStaffRoles/candidate1@example.test').active, false);
  assert.equal((await call('owner1', { action: 'suspend', uid: 'candidate1' })).status, 200);
  const listAfterSuspend = await call('owner1', { action: 'list' });
  assert.equal(
    listAfterSuspend.data.members.find((m) => m.uid === 'candidate1').status,
    'suspended',
  );

  const staffSuspended = await call('owner1', { action: 'suspend', uid: 'staffonly1' });
  assert.equal(staffSuspended.status, 200, JSON.stringify(staffSuspended.data));
  assert.equal(docs.get('roles/staffonly1').active, false);
  assert.equal(docs.get('commerceStaffRoles/staffonly1@example.test').active, false);

  const removed = await call('owner1', { action: 'remove', uid: 'candidate1' });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.data, { ok: true });
  assert.equal(docs.get('roles/candidate1').role, 'customer');
  assert.equal(docs.get('roles/candidate1').pharmacyId, '');
  assert.equal(docs.get('commerceStaffRoles/candidate1@example.test').active, false);
  const listAfterRemove = await call('owner1', { action: 'list' });
  assert.equal(listAfterRemove.data.members.some((m) => m.uid === 'candidate1'), false);
  // Removing again: no longer a member.
  assert.equal((await call('owner1', { action: 'remove', uid: 'candidate1' })).status, 404);
  // Unknown uid: 404, no leak.
  assert.equal((await call('owner1', { action: 'suspend', uid: 'nobody1' })).status, 404);

  // Audit trail covers suspend/remove too.
  const actions = [...docs.entries()]
    .filter(([path]) => path.startsWith('accountRoleAuditLogs/'))
    .map(([, d]) => d.action);
  assert.ok(actions.includes('team-suspend'));
  assert.ok(actions.includes('team-remove'));
});
