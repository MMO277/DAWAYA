import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeAccountCode,
  generateAccountCode,
  ACCOUNT_CODE_CAPACITY,
  validateAdminAccountRolesBody,
  handleOwnAccountCode,
  handleAdminAccountRoles,
} from '../functions/_accountRolesCore.js';
import {
  encodeFields, decodeFields, resetRateLimitsForTests,
} from '../functions/_orderFlowCore.js';

test('short code normalization and assign validation fail closed', () => {
  assert.equal(normalizeAccountCode('482913'), 'DW-482913');
  assert.equal(normalizeAccountCode(' dw-٤٨٢٩١٣ '), 'DW-482913');
  assert.equal(normalizeAccountCode('DW-12345'), '');
  assert.equal(normalizeAccountCode('dw abcde-fghjk'), 'DW-ABCDE-FGHJK');
  assert.equal(normalizeAccountCode('ABCDE FGHJK'), 'DW-ABCDE-FGHJK');
  assert.equal(normalizeAccountCode('DW-ABCDE-FGHJI'), 'DW-ABCDE-FGHJ1');
  assert.equal(normalizeAccountCode('DW-ABCDE-FGHJU'), '');
  assert.equal(ACCOUNT_CODE_CAPACITY, 1125899906842624);
  assert.equal(
    generateAccountCode((values) => values.set([0, 1, 2, 3, 4, 5, 6, 7, 8, 255])),
    'DW-01234-5678Z',
  );
  assert.equal(normalizeAccountCode('uid-looking-value'), '');

  const owner = validateAdminAccountRolesBody({
    action: 'assign', code: '482913', role: 'pharmacy_owner',
    newPharmacy: { name: 'صيدلية النور', city: 'المنصورة' }, confirm: true,
  });
  assert.equal(owner.code, 'DW-482913');
  assert.equal(owner.newPharmacy.name, 'صيدلية النور');

  assert.throws(() => validateAdminAccountRolesBody({
    action: 'assign', code: 'DW-482913', role: 'owner', confirm: true,
  }), (e) => e.code === 'ROLE_INVALID');
  assert.throws(() => validateAdminAccountRolesBody({
    action: 'assign', code: 'DW-482913', role: 'pharmacist', confirm: true,
  }), (e) => e.code === 'PHARMACY_REQUIRED');
  assert.throws(() => validateAdminAccountRolesBody({
    action: 'assign', code: 'DW-482913', role: 'warehouse_owner',
    pharmacyId: 'ph1', confirm: true,
  }), (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validateAdminAccountRolesBody({
    action: 'assign', code: 'DW-482913', role: 'courier',
    pharmacyId: 'ph1', courierPhone: '123', confirm: true,
  }), (e) => e.code === 'PHONE_INVALID');
  assert.throws(() => validateAdminAccountRolesBody({
    action: 'assign', code: 'DW-482913', role: 'employee',
    pharmacyId: 'ph1', confirm: true, uid: 'smuggled',
  }), (e) => e.code === 'INVALID_INPUT');
});

test('rules keep code index server-only and scope warehouse access', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /match \/accountCodes\/\{code\} \{\s+allow read, write: if false;/);
  assert.match(rules, /match \/accountCodeByUid\/\{uid\} \{\s+allow read, write: if false;/);
  assert.match(rules, /match \/accountRoleAuditLogs\/\{logId\} \{\s+allow read, write: if false;/);
  assert.match(rules, /function warehouseRoleFor\(warehouseId\)/);
  assert.match(rules, /allow update: if isAdmin\(\) \|\| warehouseRoleFor\(warehouseId\);/);
  assert.doesNotMatch(rules, /match \/commerceWarehouses\/\{warehouseId\} \{\s+allow read: if isPharmacyOrWarehouseRole\(\);\s+allow write: if isWarehouseRole\(\);/);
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
async function signToken(pair, uid, extra = {}, kid = 'test-kid') {
  const nowSec = Math.floor(Date.now() / 1000);
  const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })));
  const body = b64u(new TextEncoder().encode(JSON.stringify({
    sub: uid, aud: 'dawaya-staging-962ea',
    iss: 'https://securetoken.google.com/dawaya-staging-962ea',
    iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10,
    email: `${uid}@example.test`, email_verified: true,
    name: `User ${uid}`, ...extra,
  })));
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', pair.privateKey,
    new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
}

test('handler: own code, admin assign new pharmacy, list, suspend, remove; uid never returned', async () => {
  resetRateLimitsForTests();
  const { pair, jwk, pem } = await makeKeys();
  const env = {
    FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem,
      project_id: 'dawaya-staging-962ea',
    }),
  };
  const docs = new Map(Object.entries({
    'roles/owner1': { role: 'owner', email: 'owner1@example.test', displayName: 'Owner' },
    'customerProfiles/owner1': { uid: 'owner1', email: 'owner1@example.test', displayName: 'Owner' },
    'customerProfiles/patient1': { uid: 'patient1', email: 'patient1@example.test', displayName: 'Patient One' },
    'customerProfiles/courier1': { uid: 'courier1', email: 'courier1@example.test', displayName: 'Courier One' },
    'commercePharmacies/ph-existing': {
      id: 'ph-existing', name: 'صيدلية موجودة', city: 'المنصورة',
      verificationStatus: 'pending_review', partnershipStatus: 'trial',
      operatingStatus: 'closed', paymentMethods: { cash: true },
    },
    'commercePharmacyPrivate/ph-existing': {
      pharmacyId: 'ph-existing', inventories: {}, couriers: [],
      courierUids: [], courierEmails: [],
    },
    'commerceStaffRoles/legacy@example.test': {
      name: 'Legacy Pharmacist', email: 'legacy@example.test',
      role: 'pharmacist', pharmacyId: 'ph-existing', active: true,
    },
  }));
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
      return { ok: true, json: async () => ({ keys: [{ kid: 'test-kid', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (parsed.hostname === 'oauth2.googleapis.com')
      return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };

    if (u.endsWith(':commit')) {
      const { writes } = JSON.parse(opts.body);
      // Precondition check first, like Firestore: all or nothing.
      for (const write of writes) {
        const path = pathFromName(write.update?.name || write.delete || '');
        if (write.currentDocument?.exists === false && docs.has(path))
          return { ok: false, status: 409, json: async () => ({}) };
      }
      for (const write of writes) {
        if (write.delete) {
          docs.delete(pathFromName(write.delete));
          continue;
        }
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
      if (query.orderBy) {
        const field = query.orderBy[0].field.fieldPath;
        const rows = [...docs.entries()]
          .filter(([path]) => path.startsWith(`${collection}/`))
          .sort((a, b) => Number(b[1][field] || 0) - Number(a[1][field] || 0))
          .slice(0, query.limit || 50)
          .map(([path]) => ({ document: rawDoc(path) }));
        return { ok: true, status: 200, json: async () => rows };
      }
      const field = query.where.fieldFilter.field.fieldPath;
      const value = query.where.fieldFilter.value.stringValue;
      const rows = [...docs.entries()]
        .filter(([path, data]) => path.startsWith(`${collection}/`) && String(data[field] || '') === value)
        .map(([path]) => ({ document: rawDoc(path) }));
      return { ok: true, status: 200, json: async () => rows };
    }

    const afterDocuments = u.split('/documents/')[1] || '';
    const path = decodeURIComponent(afterDocuments.split('?')[0]);
    if (parsed.searchParams.has('pageSize')) {
      const pageSize = Number(parsed.searchParams.get('pageSize'));
      const offset = Number(parsed.searchParams.get('pageToken') || 0);
      const paths = [...docs.keys()]
        .filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
        .sort();
      const documents = paths.slice(offset, offset + pageSize).map((p) => rawDoc(p));
      const nextPageToken = offset + pageSize < paths.length
        ? String(offset + pageSize) : undefined;
      return { ok: true, status: 200, json: async () => ({ documents, nextPageToken }) };
    }
    if (docs.has(path))
      return { ok: true, status: 200, json: async () => rawDoc(path) };
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const call = async (handler, uid, body) => {
    const token = await signToken(pair, uid);
    const request = new Request('https://dawaya-staging.pages.dev/api/x', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Origin: 'https://dawaya.online',
      },
      body: JSON.stringify(body),
    });
    const resp = await handler({ request, env }, fetchFn);
    return { status: resp.status, data: await resp.json() };
  };

  const own = await call(handleOwnAccountCode, 'patient1', {});
  assert.equal(own.status, 200);
  assert.match(own.data.account.code, /^DW-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  assert.equal(own.data.account.role, 'customer');
  assert.equal(JSON.stringify(own.data).includes('"patient1"'), false);
  const patientCode = own.data.account.code;

  const ownAgain = await call(handleOwnAccountCode, 'patient1', {});
  assert.equal(ownAgain.data.account.code, patientCode);

  const forbidden = await call(handleAdminAccountRoles, 'patient1', { action: 'list' });
  assert.equal(forbidden.status, 403);

  const assigned = await call(handleAdminAccountRoles, 'owner1', {
    action: 'assign', code: patientCode, role: 'pharmacy_owner',
    newPharmacy: { name: 'صيدلية النور', city: 'المنصورة' }, confirm: true,
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.data));
  assert.equal(assigned.data.account.role, 'pharmacy_owner');
  assert.equal(assigned.data.account.pharmacyName, 'صيدلية النور');
  assert.equal(JSON.stringify(assigned.data).includes('"patient1"'), false);
  const pharmacyId = assigned.data.createdPharmacyId;
  assert.ok(pharmacyId);
  assert.equal(docs.get(`roles/patient1`).pharmacyId, pharmacyId);
  assert.equal(docs.get(`commerceStaffRoles/patient1@example.test`).role, 'pharmacy_owner');
  assert.equal(docs.get(`commercePharmacies/${pharmacyId}`).verificationStatus, 'pending_review');
  assert.equal(docs.get(`commercePharmacies/${pharmacyId}`).partnershipStatus, 'trial');
  assert.equal(docs.get(`pharmacies/${pharmacyId}`).ownerUid, 'patient1');
  assert.equal(docs.get(`partners/${pharmacyId}`).publicationStatus, 'draft');

  const courierOwn = await call(handleOwnAccountCode, 'courier1', {});
  const courierAssigned = await call(handleAdminAccountRoles, 'owner1', {
    action: 'assign', code: courierOwn.data.account.code, role: 'courier',
    pharmacyId: 'ph-existing', courierPhone: '01012345678',
    courierArea: 'حي الجامعة', confirm: true,
  });
  assert.equal(courierAssigned.status, 200, JSON.stringify(courierAssigned.data));
  const privateDoc = docs.get('commercePharmacyPrivate/ph-existing');
  assert.equal(privateDoc.couriers.length, 1);
  assert.equal(privateDoc.couriers[0].uid, 'courier1');
  assert.deepEqual(privateDoc.courierUids, ['courier1']);

  const list = await call(handleAdminAccountRoles, 'owner1', { action: 'list' });
  assert.equal(list.status, 200, JSON.stringify(list.data));
  assert.ok(list.data.accounts.some((a) => a.code === patientCode && a.role === 'pharmacy_owner'));
  assert.equal(list.data.accounts.some((a) => a.email === 'legacy@example.test'), false);
  assert.ok(list.data.pharmacies.some((p) => p.id === pharmacyId));
  assert.ok(list.data.audit.length >= 2);
  assert.equal(JSON.stringify(list.data).includes('"patient1"'), false);
  assert.equal(JSON.stringify(list.data).includes('"courier1"'), false);

  const page1 = await call(handleAdminAccountRoles, 'owner1', {
    action: 'list', limit: 1,
  });
  assert.equal(page1.status, 200, JSON.stringify(page1.data));
  assert.equal(page1.data.accounts.length, 1);
  assert.equal(page1.data.hasMoreAccounts, true);
  assert.ok(page1.data.accountsNextCursor);
  const page2 = await call(handleAdminAccountRoles, 'owner1', {
    action: 'list', limit: 1, cursor: page1.data.accountsNextCursor,
  });
  assert.equal(page2.status, 200, JSON.stringify(page2.data));
  assert.equal(page2.data.accounts.length, 1);
  assert.notEqual(page2.data.accounts[0].code, page1.data.accounts[0].code);

  const suspended = await call(handleAdminAccountRoles, 'owner1', {
    action: 'set-active', code: patientCode, active: false,
  });
  assert.equal(suspended.status, 200);
  assert.equal(suspended.data.account.active, false);
  assert.equal(docs.get('roles/patient1').active, false);
  assert.equal(docs.get('commerceStaffRoles/patient1@example.test').active, false);

  const removed = await call(handleAdminAccountRoles, 'owner1', {
    action: 'remove', code: patientCode,
  });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.account.role, 'customer');
  assert.equal(removed.data.account.active, true);
  assert.equal(docs.get('roles/patient1').pharmacyId, '');

  const selfChange = await call(handleAdminAccountRoles, 'owner1', {
    action: 'remove', code: (await call(handleOwnAccountCode, 'owner1', {})).data.account.code,
  });
  assert.equal(selfChange.status, 403);
});

test('regression: route files pass only context, handler defaults to global fetch (staging 503)', async () => {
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
  const rawDoc = (path) => ({
    name: `projects/dawaya-staging-962ea/databases/(default)/documents/${path}`,
    updateTime: 't1', fields: encodeFields(docs.get(path)),
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url); const parsed = new URL(u);
    if (parsed.hostname === 'www.googleapis.com')
      return { ok: true, json: async () => ({ keys: [{ kid: 'test-kid-2', kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (parsed.hostname === 'oauth2.googleapis.com')
      return { ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (u.endsWith(':commit')) {
      for (const write of JSON.parse(opts.body).writes) {
        const path = decodeURIComponent(write.update.name.split('/documents/')[1]);
        docs.set(path, { ...(docs.get(path) || {}), ...decodeFields(write.update.fields) });
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const path = decodeURIComponent((u.split('/documents/')[1] || '').split('?')[0]);
    if (docs.has(path)) return { ok: true, status: 200, json: async () => rawDoc(path) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  try {
    const token = await signToken(pair, 'patient9', {}, 'test-kid-2');
    const request = new Request('https://dawaya-staging.pages.dev/api/account/code', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    // Exactly how functions/api/account/code.js calls it: context only.
    const resp = await handleOwnAccountCode({ request, env });
    const data = await resp.json();
    assert.equal(resp.status, 200, JSON.stringify(data));
    assert.match(data.account.code, /^DW-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  } finally { globalThis.fetch = realFetch; }
});
