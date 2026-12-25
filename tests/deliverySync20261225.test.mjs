import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  planDeliveryProgress, validateDeliveryProgressBody, planCourierReturn,
} from '../functions/_orderFlowCore.js';

const now = 1700000000000;
const base = (extra = {}) => ({
  id: 'o1', pharmacyId: 'ph1', patientUid: 'p1', status: 'ready',
  items: [{ medId: 'a', medName: 'دواء', qty: 2, unit: 'box', unitPrice: 50, availability: 'available', deducted: true, returnedQty: 0 }],
  subtotal: 100, discount: 0, deliveryFee: 10, total: 110, collectedCash: 110, ...extra,
});

test('picked_up -> arrived -> delivered stamps stage, times, timeline', () => {
  const p1 = planDeliveryProgress({ order: base(), stage: 'picked_up', actorRole: 'courier', actorUid: 'c1', now });
  assert.equal(p1.remoteStatus, 'picked_up');
  assert.equal(p1.orderPatch.deliveryStage, 'picked_up');
  assert.equal(p1.orderPatch.pickedUpAt, now);
  const o2 = { ...base(), ...p1.orderPatch };
  const p2 = planDeliveryProgress({ order: o2, stage: 'arrived', actorRole: 'courier', actorUid: 'c1', now: now + 1 });
  assert.equal(p2.remoteStatus, 'picked_up'); // status unchanged, stage moves
  assert.equal(p2.orderPatch.deliveryStage, 'arrived');
  assert.equal(p2.orderPatch.arrivedAt, now + 1);
  const o3 = { ...o2, ...p2.orderPatch };
  const p3 = planDeliveryProgress({ order: o3, stage: 'delivered', actorRole: 'courier', actorUid: 'c1', now: now + 2 });
  assert.equal(p3.remoteStatus, 'delivered');
  assert.equal(p3.orderPatch.deliveredBy, 'c1');
  assert.deepEqual(p3.orderPatch.timeline.map((e) => e.stage), ['picked_up', 'arrived', 'delivered']);
});

test('repeat is noop, backwards/skip/closed fail closed', () => {
  const arrived = base({ status: 'picked_up', deliveryStage: 'arrived', pickedUpAt: now, arrivedAt: now });
  assert.equal(planDeliveryProgress({ order: arrived, stage: 'arrived', actorRole: 'courier', now }).noop, true);
  assert.equal(planDeliveryProgress({ order: arrived, stage: 'picked_up', actorRole: 'courier', now }).noop, true);
  assert.throws(() => planDeliveryProgress({ order: base(), stage: 'arrived', actorRole: 'courier', now }),
    (e) => e.code === 'INVALID_TRANSITION');
  assert.throws(() => planDeliveryProgress({ order: base({ status: 'cancelled' }), stage: 'picked_up', actorRole: 'pharmacy', now }),
    (e) => e.code === 'INVALID_TRANSITION');
  assert.throws(() => validateDeliveryProgressBody({ stage: 'teleport' }), (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validateDeliveryProgressBody({ stage: 'arrived', total: 1 }), (e) => e.code === 'INVALID_INPUT');
});

test('prepay gate blocks dispatch until receipt confirmed', () => {
  const order = base({ payment: { method: 'instapay', status: 'transfer_reported', prepayRequired: true } });
  assert.throws(() => planDeliveryProgress({ order, stage: 'picked_up', actorRole: 'pharmacy', now }),
    (e) => e.code === 'PREPAY_REQUIRED');
  const paid = base({ payment: { method: 'instapay', status: 'receipt_confirmed', prepayRequired: true } });
  assert.equal(planDeliveryProgress({ order: paid, stage: 'picked_up', actorRole: 'pharmacy', now }).remoteStatus, 'picked_up');
});

test('partial courier return stamps refund_due for prepaid, cashDue for cash', () => {
  const priv = () => ({ inventories: { a: { shelfUnits: 0, warehouseBoxes: 0 } }, stockLedger: [] });
  const prepaid = planCourierReturn({
    order: base({ status: 'picked_up', deliveryStage: 'arrived', pickedUpAt: now, arrivedAt: now,
      payment: { method: 'vodafone_cash', status: 'receipt_confirmed' } }),
    privateData: priv(), publicPharmacy: null, reason: 'رفض علبة',
    lines: [{ index: 0, returnedQty: 1 }], now: now + 5,
  });
  assert.equal(prepaid.remoteStatus, 'partial_return');
  assert.equal(prepaid.orderPatch.payment.refund.state, 'refund_due');
  assert.equal(prepaid.orderPatch.payment.refund.amount, 50);
  assert.equal(prepaid.orderPatch.deliveryStage, 'delivered');
  assert.equal(prepaid.orderPatch.timeline.at(-1).stage, 'partial_delivered');
  const cash = planCourierReturn({
    order: base({ status: 'picked_up', payment: { method: 'cash', status: 'due_on_delivery' } }),
    privateData: priv(), publicPharmacy: null, reason: 'رفض علبة',
    lines: [{ index: 0, returnedQty: 1 }], now,
  });
  assert.equal(cash.orderPatch.collectedCash, 60);
  assert.equal(cash.orderPatch.cashDue, 60);
  assert.equal(cash.orderPatch.payment, undefined);
});

test('rules protect delivery server fields; endpoint file exists', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  for (const f of ['deliveryStage', 'arrivedAt', 'timeline', 'cashDue'])
    assert.ok(rules.includes(`'${f}'`), f);
  const ep = readFileSync(new URL('../functions/api/orders/[orderId]/delivery-progress.js', import.meta.url), 'utf8');
  assert.ok(ep.includes("makeOrderFlowHandlers('delivery-progress')"));
});
