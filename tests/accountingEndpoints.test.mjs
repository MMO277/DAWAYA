import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  handleAccounting, planManualMovement, validateMovementBody,
} from '../functions/_accountingEndpoints.js';
import {
  salesBucketDelta, applySalesDelta, planSalesBucketUpdate, cairoDayIso,
} from '../functions/_accountingCore.js';
import { planTrustedAcceptance } from '../functions/api/pharmacy/orders/[orderId]/accept.js';
import {
  planPharmacyReturn, planDeliveryProgress, encodeFields, decodeFields,
  resetRateLimitsForTests,
} from '../functions/_orderFlowCore.js';

const now = Date.parse('2026-12-26T10:00:00Z');

test('sales delta: delivered -> partial -> full return adjusts exactly once', () => {
  const order = { status: 'delivered', deliveryFee: 20, discount: 0,
    items: [{ medId: 'eg-1', availability: 'available', qty: 4, unitPrice: 100, returnedQty: 0 }] };
  const accounting = { lines: [{ index: 0, medId: 'eg-1', costPriceSnapshot: 60 }] };
  const first = planSalesBucketUpdate({ order, accounting, now });
  assert.equal(first.bucket.netEgp, 420);
  assert.equal(first.bucket.profitEgp, 160);
  const day = applySalesDelta(null, first.delta,
    { pharmacyId: 'ph1', day: first.day, at: now });
  assert.equal(day.netEgp, 420);
  const partial = planSalesBucketUpdate({
    order: { ...order, status: 'partial_return',
      items: [{ ...order.items[0], returnedQty: 1 }] },
    accounting: { ...accounting, salesApplied: first.salesApplied }, now });
  assert.equal(partial.delta.netEgp, -100);
  assert.equal(partial.delta.profitEgp, -40);
  const day2 = applySalesDelta(day, partial.delta,
    { pharmacyId: 'ph1', day: first.day, at: now });
  assert.equal(day2.netEgp, 320);
  const full = planSalesBucketUpdate({
    order: { ...order, status: 'returned',
      items: [{ ...order.items[0], returnedQty: 4 }] },
    accounting: { ...accounting, salesApplied: partial.salesApplied }, now });
  const day3 = applySalesDelta(day2, full.delta,
    { pharmacyId: 'ph1', day: first.day, at: now });
  assert.equal(day3.netEgp, 0);
  assert.equal(day3.orders, 0);
  assert.equal(salesBucketDelta(first.bucket, first.bucket).netEgp, 0);
  assert.equal(cairoDayIso(Date.parse('2026-12-26T23:30:00Z')), '2026-12-27');
});

test('accept: staging inventory gate blocks no-inventory; movement + server-only cost', () => {
  const order = { id: 'o1', pharmacyId: 'ph1', status: 'pending',
    items: [{ medId: 'eg-1', medName: 'دواء', qty: 2, unit: 'box', unitPrice: 100 }],
    subtotal: 200, discount: 0, deliveryFee: 10 };
  assert.throws(() => planTrustedAcceptance({
    order, privateData: { inventories: {} }, publicPharmacy: null,
    mode: 'full', now, requireInventory: true, actorUid: 'mgr1', actorRole: 'pharmacy_manager',
  }), (e) => e.code === 'NO_INVENTORY_UPLOADED' && e.status === 409);
  // Flag off (production): current behaviour, accepted with no deduction.
  const legacy = planTrustedAcceptance({
    order, privateData: { inventories: {} }, publicPharmacy: null,
    mode: 'full', now, requireInventory: false });
  assert.equal(legacy.remoteStatus, 'ready');
  assert.deepEqual(legacy.stockMovements, []);
  const plan = planTrustedAcceptance({
    order,
    privateData: { inventories: { 'eg-1': { medName: 'دواء', boxPrice: 100,
      warehouseBoxes: 10, shelfUnits: 10, costPrice: 60, batchNo: 'B1',
      expiryDate: '2027-06-01',
      batches: [{ batchNo: 'B1', expiryDate: '2027-06-01', qtyBoxes: 10, costPrice: 60 }] } },
      stockLedger: [] },
    publicPharmacy: null, mode: 'full', now, requireInventory: true,
    actorUid: 'mgr1', actorRole: 'pharmacy_manager' });
  assert.equal(plan.stockMovements.length, 1);
  assert.equal(plan.stockMovements[0].beforeBoxes, 10);
  assert.equal(plan.stockMovements[0].afterBoxes, 8);
  assert.equal(plan.stockMovements[0].actorUid, 'mgr1');
  assert.equal(plan.stockMovements[0].batchNo, 'B1');
  assert.deepEqual(plan.accountingLines,
    [{ index: 0, medId: 'eg-1', costPriceSnapshot: 60 }]);
  // Cost never lands on the order line the patient reads.
  assert.equal('costPriceSnapshot' in plan.orderPatch.items[0], false);
  assert.equal(plan.inventoryEntries['eg-1'].batches[0].qtyBoxes, 8);
  assert.equal(plan.stockLedger.length, 1); // legacy capped mirror kept
});

test('pharmacy return movements: cumulative keys differ per partial delta', () => {
  const base = {
    id: 'o9', pharmacyId: 'ph1', status: 'partial_return', deducted: true,
    items: [{ medId: 'eg-1', medName: 'دواء', qty: 4, unit: 'box', unitPrice: 100,
      availability: 'available', deducted: true, returnedQty: 1, restockedQty: 0 }],
  };
  const priv = { inventories: { 'eg-1': { medName: 'دواء', boxPrice: 100,
    warehouseBoxes: 6, shelfUnits: 6, costPrice: 60 } }, stockLedger: [] };
  const first = planPharmacyReturn({ order: base, privateData: priv,
    publicPharmacy: null, reason: 'مرتجع', now, actorUid: 'mgr1',
    actorStaffRole: 'pharmacy_manager' });
  assert.equal(first.stockMovements[0].deltaBoxes, 1);
  assert.equal(first.stockMovements[0].beforeBoxes, 6);
  assert.equal(first.stockMovements[0].afterBoxes, 7);
  const second = planPharmacyReturn({
    order: { ...base, items: [{ ...base.items[0], returnedQty: 3, restockedQty: 1 }] },
    privateData: { inventories: { 'eg-1': first.inventoryEntries['eg-1'] }, stockLedger: [] },
    publicPharmacy: null, reason: 'مرتجع', now, actorUid: 'mgr1',
    actorStaffRole: 'pharmacy_manager' });
  assert.equal(second.stockMovements[0].deltaBoxes, 2);
  assert.notEqual(first.stockMovements[0].id, second.stockMovements[0].id);
});

test('manual movement planner: supply batch, sign rules, negative stock', () => {
  const priv = { inventories: { 'eg-1': { medName: 'دواء', boxPrice: 100,
    warehouseBoxes: 10, shelfUnits: 10, costPrice: 60,
    batches: [{ batchNo: 'B1', expiryDate: '2027-01-01', qtyBoxes: 10, costPrice: 60 }] } },
    stockLedger: [] };
  const supply = planManualMovement({ privateData: priv, publicPharmacy: null,
    input: validateMovementBody({ pharmacyId: 'ph1', medId: 'eg-1', type: 'supply',
      deltaBoxes: 5, reason: 'توريد مورد', idempotencyKey: 'k1',
      batchNo: 'B2', expiryDate: '2028-01-01', costPrice: 55 }),
    actorUid: 'mgr1', actorRole: 'pharmacy_manager', now });
  assert.equal(supply.inventoryEntry.warehouseBoxes, 15);
  assert.equal(supply.inventoryEntry.batches.length, 2);
  assert.equal(supply.movement.beforeBoxes, 10);
  assert.throws(() => validateMovementBody({ pharmacyId: 'ph1', medId: 'eg-1',
    type: 'damage', deltaBoxes: 1, reason: 'تلف', idempotencyKey: 'k2' }), /سالبة/);
  assert.throws(() => validateMovementBody({ pharmacyId: 'ph1', medId: 'eg-1',
    type: 'supply', deltaBoxes: 1, reason: '', idempotencyKey: 'k2' }), /سبب/);
  assert.throws(() => validateMovementBody({ pharmacyId: 'ph1', medId: 'eg-1',
    type: 'supply', deltaBoxes: 1, reason: 'توريد', idempotencyKey: 'k2',
    total: 5 }), /غير مسموح/);
  assert.throws(() => planManualMovement({ privateData: priv, publicPharmacy: null,
    input: validateMovementBody({ pharmacyId: 'ph1', medId: 'eg-1', type: 'damage',
      deltaBoxes: -99, reason: 'تلف كبير', idempotencyKey: 'k3' }),
    actorUid: 'mgr1', actorRole: 'pharmacy_manager', now }), /بالسالب/);
});

/* ---------- handler with stateful fake Firestore + real RSA tokens ---------- */
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
let kidSeq = 0;
async function makeHarness() {
  resetRateLimitsForTests();
  const kid = `acct-k-${++kidSeq}`;
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;
  const docs = new Map();
  const versions = new Map();
  const seed = (path, data) => { docs.set(path, structuredClone(data)); versions.set(path, 1); };
  seed('roles/mgr1', { role: 'pharmacy_manager', pharmacyId: 'ph1' });
  seed('roles/pharm1', { role: 'pharmacist', pharmacyId: 'ph1' });
  seed('roles/mgr2', { role: 'pharmacy_manager', pharmacyId: 'ph2' });
  seed('roles/admin1', { role: 'admin' });
  seed('commercePharmacyPrivate/ph1', { pharmacyId: 'ph1', stockLedger: [],
    inventories: { 'eg-1': { medName: 'دواء', boxPrice: 100, warehouseBoxes: 10,
      shelfUnits: 10, costPrice: 60, reorderPoint: 12, reorderQty: 20,
      batches: [
        { batchNo: 'OLD', expiryDate: '2026-01-01', qtyBoxes: 2, costPrice: 50 },
        { batchNo: 'B1', expiryDate: '2027-06-01', qtyBoxes: 8, costPrice: 60 },
      ] } } });
  seed('commercePharmacies/ph1', { unitRules: {} });
  seed('commerceSalesDaily/ph1/days/2026-12-26',
    { pharmacyId: 'ph1', day: '2026-12-26', orders: 2, units: 5, grossEgp: 500,
      returnsEgp: 0, discountEgp: 0, deliveryFeeEgp: 40, netEgp: 540,
      costEgp: 300, profitEgp: 200, costKnown: true });
  const commits = [];
  const docOut = (path) => ({
    name: `projects/dawaya-staging-962ea/databases/(default)/documents/${path}`,
    updateTime: `v${versions.get(path) || 1}`,
    fields: encodeFields(docs.get(path)),
  });
  const fetchFn = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('jwk/securetoken'))
      return { ok: true, status: 200, json: async () => ({ keys: [{ kid, kty: jwk.kty, n: jwk.n, e: jwk.e }] }) };
    if (u.includes('oauth2.googleapis.com'))
      return { ok: true, status: 200, json: async () => ({ access_token: 'at', expires_in: 3600 }) };
    if (u.endsWith(':commit')) {
      const body = JSON.parse(opts.body);
      for (const w of body.writes) {
        const path = w.update.name.split('/documents/')[1];
        if (w.currentDocument?.exists === false && docs.has(path))
          return { ok: false, status: 409, json: async () => ({}) };
        if (w.currentDocument?.updateTime
            && w.currentDocument.updateTime !== `v${versions.get(path) || 1}`)
          return { ok: false, status: 409, json: async () => ({}) };
      }
      commits.push(body);
      for (const w of body.writes) {
        const path = decodeURIComponent(w.update.name.split('/documents/')[1]);
        const fields = decodeFields(w.update.fields);
        const existing = docs.get(path) || {};
        const merged = { ...existing, ...fields };
        if (fields.inventories)
          merged.inventories = { ...(existing.inventories || {}), ...fields.inventories };
        docs.set(path, merged);
        versions.set(path, (versions.get(path) || 0) + 1);
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }
    if (u.endsWith(':batchGet')) {
      const documents = JSON.parse(opts.body).documents;
      return { ok: true, status: 200, json: async () => documents.map((name) => {
        const path = decodeURIComponent(name.split('/documents/')[1]);
        return docs.has(path) ? { found: docOut(path) } : { missing: name };
      }) };
    }
    if (u.includes(':runQuery')) {
      const parent = decodeURIComponent(u.split('/documents/')[1].replace(':runQuery', ''));
      const q = JSON.parse(opts.body).structuredQuery;
      const collectionId = q.from[0].collectionId;
      let rows = [...docs.entries()]
        .filter(([path]) => path.startsWith(`${parent}/${collectionId}/`)
          && !path.slice(parent.length + collectionId.length + 2).includes('/'))
        .map(([path, data]) => ({ path, data }));
      const filters = q.where?.compositeFilter?.filters
        || (q.where ? [q.where] : []);
      for (const f of filters) {
        const { fieldPath } = f.fieldFilter.field;
        const raw = f.fieldFilter.value;
        const value = raw.integerValue !== undefined ? Number(raw.integerValue) : raw.stringValue;
        rows = rows.filter((r) => f.fieldFilter.op === 'GREATER_THAN_OR_EQUAL'
          ? r.data[fieldPath] >= value : r.data[fieldPath] <= value);
      }
      const order = q.orderBy?.[0];
      if (order) {
        const dir = order.direction === 'DESCENDING' ? -1 : 1;
        const field = order.field.fieldPath;
        rows.sort((a, b) => (a.data[field] < b.data[field] ? -dir
          : a.data[field] > b.data[field] ? dir : a.path < b.path ? -dir : dir));
      }
      if (q.startAt) {
        const cursorAt = Number(q.startAt.values[0].integerValue);
        const cursorName = q.startAt.values[1].referenceValue;
        rows = rows.filter((r) => {
          const name = `projects/dawaya-staging-962ea/databases/(default)/documents/${r.path}`;
          return r.data.createdAt < cursorAt
            || (r.data.createdAt === cursorAt && name < cursorName);
        });
      }
      rows = rows.slice(0, q.limit || 100);
      return { ok: true, status: 200, json: async () => rows.map((r) => ({
        document: docOut(r.path) })) };
    }
    const path = decodeURIComponent(u.split('/documents/')[1] || '');
    if (docs.has(path)) return { ok: true, status: 200, json: async () => docOut(path) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const env = { FIREBASE_PROJECT_ID: 'dawaya-staging-962ea',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'sa@test.local', private_key: pem,
      project_id: 'dawaya-staging-962ea' }) };
  const tokenFor = async (uid) => {
    const nowSec = Math.floor(Date.now() / 1000);
    const head = b64u(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid })));
    const body = b64u(new TextEncoder().encode(JSON.stringify({
      sub: uid, aud: 'dawaya-staging-962ea',
      iss: 'https://securetoken.google.com/dawaya-staging-962ea',
      iat: nowSec - 10, exp: nowSec + 600, auth_time: nowSec - 10 })));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey,
      new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
  };
  const call = async (kind, uid, { body, query = '', params = {} } = {}) => {
    const isGet = ['counts', 'movements', 'alerts', 'sales'].includes(kind);
    const request = new Request(`https://dawaya-staging.pages.dev/api/x${query}`, {
      method: isGet ? 'GET' : 'POST',
      headers: { ...(uid ? { Authorization: `Bearer ${await tokenFor(uid)}` } : {}),
        'Content-Type': 'application/json', Origin: 'https://dawaya-pharmacy.pages.dev' },
      ...(isGet ? {} : { body: JSON.stringify(body || {}) }),
    });
    const resp = await handleAccounting(kind, { request, env, params }, fetchFn);
    const text = await resp.text();
    let data = null; try { data = JSON.parse(text); } catch { /* csv */ }
    return { status: resp.status, data, text, headers: resp.headers };
  };
  return { call, docs, commits, seed };
}

test('handler: movement idempotent, admin/pharmacist/cross-pharmacy denied, unauth 401', async () => {
  const { call, docs, commits } = await makeHarness();
  const body = { pharmacyId: 'ph1', medId: 'eg-1', type: 'supply', deltaBoxes: 5,
    reason: 'توريد مورد', idempotencyKey: 'sup-1', batchNo: 'B2',
    expiryDate: '2028-01-01', costPrice: 55 };
  assert.equal((await call('movement', null, { body })).status, 401);
  assert.equal((await call('movement', 'admin1', { body })).status, 403);
  assert.equal((await call('movement', 'pharm1', { body })).status, 403);
  assert.equal((await call('movement', 'mgr2', { body })).status, 403);
  assert.equal(commits.length, 0);
  const ok = await call('movement', 'mgr1', { body });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.movement.afterBoxes, 15);
  assert.equal(docs.get('commercePharmacyPrivate/ph1').inventories['eg-1'].warehouseBoxes, 15);
  const again = await call('movement', 'mgr1', { body });
  assert.equal(again.status, 200);
  assert.equal(again.data.already, true);
  assert.equal(commits.length, 1); // no second movement, no double supply
  const conflict = await call('movement', 'mgr1',
    { body: { ...body, deltaBoxes: 6 } });
  assert.equal(conflict.status, 409);
});

test('handler: count create -> approve once -> second approve 409; stale count blocked', async () => {
  const { call, docs } = await makeHarness();
  const created = await call('count-create', 'mgr1', { body: {
    pharmacyId: 'ph1', idempotencyKey: 'cnt-1',
    counted: [{ medId: 'eg-1', actualBoxes: 8 }] } });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  assert.equal(created.data.session.summary.shortage, 1);
  const sessionId = created.data.session.id;
  assert.equal((await call('count-approve', 'pharm1',
    { body: { pharmacyId: 'ph1' }, params: { countId: sessionId } })).status, 403);
  const approved = await call('count-approve', 'mgr1',
    { body: { pharmacyId: 'ph1' }, params: { countId: sessionId } });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  assert.equal(approved.data.movements.length, 1);
  assert.equal(docs.get('commercePharmacyPrivate/ph1').inventories['eg-1'].warehouseBoxes, 8);
  const again = await call('count-approve', 'mgr1',
    { body: { pharmacyId: 'ph1' }, params: { countId: sessionId } });
  assert.equal(again.status, 409);
  // Stale: count at 8, then a supply moves stock, approval must stop.
  const created2 = await call('count-create', 'mgr1', { body: {
    pharmacyId: 'ph1', idempotencyKey: 'cnt-2',
    counted: [{ medId: 'eg-1', actualBoxes: 7 }] } });
  await call('movement', 'mgr1', { body: { pharmacyId: 'ph1', medId: 'eg-1',
    type: 'supply', deltaBoxes: 3, reason: 'توريد', idempotencyKey: 'sup-9' } });
  const stale = await call('count-approve', 'mgr1', { body: { pharmacyId: 'ph1' },
    params: { countId: created2.data.session.id } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.error, 'COUNT_STALE');
  const rejected = await call('count-reject', 'mgr1', { body: {
    pharmacyId: 'ph1', reason: 'جرد قديم' },
    params: { countId: created2.data.session.id } });
  assert.equal(rejected.status, 200);
  assert.equal(docs.get('commercePharmacyPrivate/ph1').inventories['eg-1'].warehouseBoxes, 11);
});

test('handler: movements search + CSV, alerts, sales buckets, admin denied', async () => {
  const { call, seed } = await makeHarness();
  for (let i = 0; i < 3; i++)
    seed(`commerceStockMovements/ph1/entries/m${i}`, {
      id: `m${i}`, pharmacyId: 'ph1', medId: i === 2 ? 'eg-2' : 'eg-1',
      medName: 'دواء', type: 'supply', deltaBoxes: 1, beforeBoxes: i,
      afterBoxes: i + 1, actorUid: 'mgr1', actorRole: 'pharmacy_manager',
      reason: 'توريد', source: 'manual', sourceId: `k${i}`,
      batchNo: 'B1', expiryDate: '2027-06-01', costPrice: 60, unitPrice: null,
      createdAt: now + i * 1000 });
  const list = await call('movements', 'mgr1',
    { query: '?pharmacyId=ph1&medId=eg-1&limit=1' });
  assert.equal(list.status, 200, JSON.stringify(list.data));
  assert.equal(list.data.movements.length, 1);
  assert.ok(list.data.nextCursor);
  const page2 = await call('movements', 'mgr1',
    { query: `?pharmacyId=ph1&medId=eg-1&limit=1&cursor=${list.data.nextCursor}` });
  assert.equal(page2.data.movements.length, 1);
  assert.notEqual(page2.data.movements[0].id, list.data.movements[0].id);
  const csv = await call('movements', 'mgr1',
    { query: '?pharmacyId=ph1&format=csv' });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/); // BOM prepended server-side (fetch text() strips it)
  assert.match(csv.text, /beforeBoxes,afterBoxes/);
  assert.equal((await call('movements', 'admin1',
    { query: '?pharmacyId=ph1' })).status, 403);
  const alerts = await call('alerts', 'pharm1', { query: '?pharmacyId=ph1' });
  assert.equal(alerts.status, 200);
  assert.equal(alerts.data.alerts.expired.length, 1);
  assert.equal(alerts.data.alerts.reorder.length, 1);
  const sales = await call('sales', 'mgr1',
    { query: '?pharmacyId=ph1&from=2026-12-01&to=2026-12-31' });
  assert.equal(sales.status, 200, JSON.stringify(sales.data));
  assert.equal(sales.data.totals.netEgp, 540);
  assert.equal(sales.data.totals.profitEgp, 200);
  assert.equal((await call('sales', 'pharm1',
    { query: '?pharmacyId=ph1' })).status, 403);
  assert.equal((await call('sales', null,
    { query: '?pharmacyId=ph1' })).status, 401);
});
