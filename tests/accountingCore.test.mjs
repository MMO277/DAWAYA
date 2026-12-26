import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMovement, movementId, normalizeAccountingFields, allocateBatches,
  inventoryAlerts, planStockCount, planCountApproval, inventoryGate,
  salesBucketForOrder, mergeSalesBuckets, movementsToCsv,
} from '../functions/_accountingCore.js';

const base = { pharmacyId: 'ph1', medId: 'eg-1', medName: 'دواء', actorUid: 'u1', actorRole: 'pharmacy_owner', source: 'order', sourceId: 'o1', at: 1766707200000 };

test('movement carries before/after, actor, reason; id is idempotent', () => {
  const m = buildMovement({ ...base, type: 'sale', deltaBoxes: -2, beforeBoxes: 10, reason: 'طلب' });
  assert.equal(m.afterBoxes, 8);
  assert.equal(m.id, movementId({ pharmacyId: 'ph1', source: 'order', sourceId: 'o1', medId: 'eg-1' }));
  assert.equal(buildMovement({ ...base, type: 'sale', deltaBoxes: -2, beforeBoxes: 10 }).id, m.id);
});

test('movement rejects negative stock, zero delta, missing reason/actor', () => {
  assert.throws(() => buildMovement({ ...base, type: 'damage', deltaBoxes: -11, beforeBoxes: 10, reason: 'تلف' }), /بالسالب/);
  assert.throws(() => buildMovement({ ...base, type: 'supply', deltaBoxes: 0, beforeBoxes: 10, reason: 'توريد' }));
  assert.throws(() => buildMovement({ ...base, type: 'manual_adjust', deltaBoxes: 1, beforeBoxes: 10, reason: '' }), /سبب/);
  assert.throws(() => buildMovement({ ...base, actorUid: '', type: 'sale', deltaBoxes: -1, beforeBoxes: 10 }), /منسوبة/);
});

test('accounting fields normalize batch/expiry/cost/reorder', () => {
  const f = normalizeAccountingFields({ costPrice: '40.5', expiryDate: '2027-02-30', reorderPoint: 5, batches: [{ batchNo: 'B1', expiryDate: '2027-01-01', qtyBoxes: 3, costPrice: 39 }] });
  assert.equal(f.costPrice, 40.5);
  assert.equal(f.expiryDate, null); // impossible date dropped
  assert.equal(f.batches[0].batchNo, 'B1');
  assert.equal(f.reorderPoint, 5);
});

test('FEFO consumes earliest expiry, never expired, reports shortfall', () => {
  const r = allocateBatches([
    { batchNo: 'late', expiryDate: '2028-01-01', qtyBoxes: 5 },
    { batchNo: 'early', expiryDate: '2027-01-01', qtyBoxes: 3 },
    { batchNo: 'dead', expiryDate: '2025-01-01', qtyBoxes: 9 },
  ], 4, '2026-12-26');
  assert.deepEqual(r.allocations.map((a) => [a.batchNo, a.qtyBoxes]), [['early', 3], ['late', 1]]);
  assert.equal(r.expired.length, 1);
  assert.equal(r.shortfall, 0);
  assert.equal(allocateBatches([{ batchNo: 'x', expiryDate: '2027-01-01', qtyBoxes: 1 }], 3, '2026-12-26').shortfall, 2);
});

test('alerts: expired, expiring within window, reorder suggestion', () => {
  const a = inventoryAlerts({
    'eg-1': { medName: 'أ', warehouseBoxes: 2, reorderPoint: 5, batches: [{ batchNo: 'B', expiryDate: '2026-01-01', qtyBoxes: 2 }] },
    'eg-2': { medName: 'ب', warehouseBoxes: 20, expiryDate: '2027-02-01' },
  }, { todayIso: '2026-12-26', expiryWindowDays: 90 });
  assert.equal(a.expired.length, 1);
  assert.equal(a.expiring.length, 1);
  assert.equal(a.reorder.length, 1);
  assert.ok(a.reorder[0].suggestedQty >= 8);
});

test('stock count variance + approved adjustment exactly once, owner/manager only', () => {
  const plan = planStockCount({
    inventories: { 'eg-1': { warehouseBoxes: 10, costPrice: 40 }, 'eg-2': { warehouseBoxes: 5, costPrice: 10 } },
    counted: [{ medId: 'eg-1', actualBoxes: 8 }, { medId: 'eg-2', actualBoxes: 5 }],
  });
  assert.equal(plan.summary.shortage, 1);
  assert.equal(plan.summary.varianceValueEgp, -80);
  const session = { id: 's1', pharmacyId: 'ph1', status: 'pending_approval', lines: plan.lines };
  assert.throws(() => planCountApproval({ session, actorUid: 'u2', actorRole: 'pharmacist' }), /للمالك أو المدير/);
  const approved = planCountApproval({ session, actorUid: 'u1', actorRole: 'pharmacy_owner', at: 1 });
  assert.equal(approved.movements.length, 1); // zero-variance line: no movement
  assert.equal(approved.movements[0].beforeBoxes, 10);
  assert.equal(approved.movements[0].afterBoxes, 8);
  assert.equal(approved.inventoryPatches['eg-1'].warehouseBoxes, 8);
  assert.throws(() => planCountApproval({ session: { ...session, status: 'approved' }, actorUid: 'u1', actorRole: 'pharmacy_owner' }), /اتحسمت/);
});

test('inventory gate blocks accept without uploaded inventory only when flagged', () => {
  assert.equal(inventoryGate({ inventories: {}, chargeableLines: [{}], requireInventory: false }), null);
  assert.equal(inventoryGate({ inventories: { 'eg-1': {} }, chargeableLines: [{}], requireInventory: true }), null);
  assert.equal(inventoryGate({ inventories: {}, chargeableLines: [], requireInventory: true }), null);
  assert.equal(inventoryGate({ inventories: {}, chargeableLines: [{}], requireInventory: true }).code, 'NO_INVENTORY_UPLOADED');
});

test('sales bucket: delivered counts, returns subtract once, profit from cost snapshot', () => {
  const b = salesBucketForOrder({
    status: 'partially_returned', deliveryFee: 20, discount: 10,
    items: [{ medId: 'eg-1', availability: 'available', qty: 4, unitPrice: 100, returnedQty: 1, costPriceSnapshot: 60 }],
  }, { dayIso: '2026-12-26' });
  assert.equal(b.grossEgp, 400); assert.equal(b.returnsEgp, 100);
  assert.equal(b.netEgp, 310); assert.equal(b.costEgp, 180);
  assert.equal(b.profitEgp, 110); // 310 - 20 delivery - 180 cost
  const cancelled = salesBucketForOrder({ status: 'cancelled', items: [{ qty: 4, unitPrice: 100 }] }, { dayIso: '2026-12-26' });
  assert.equal(cancelled.netEgp, 0); assert.equal(cancelled.orders, 0);
  const merged = mergeSalesBuckets([b, b]);
  assert.equal(merged.netEgp, 620); assert.equal(merged.days, 2);
});

test('CSV export escapes quotes and keeps audit columns', () => {
  const m = buildMovement({ ...base, type: 'damage', deltaBoxes: -1, beforeBoxes: 3, reason: 'كسر "علبة"', batchNo: 'B9', expiryDate: '2027-05-01' });
  const csv = movementsToCsv([m]);
  assert.match(csv, /beforeBoxes,afterBoxes/);
  assert.match(csv, /كسر ""علبة""/);
  assert.match(csv, /B9/);
});
