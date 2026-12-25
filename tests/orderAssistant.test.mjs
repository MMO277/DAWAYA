import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  planOrderCreate, validateOrderCreateBody, isBlockedCustomItemName,
  orderAssistantEnabledFromEnv,
} from '../functions/_orderCreateCore.js';
import {
  planTrustedAcceptance, validateAcceptBody,
} from '../functions/api/pharmacy/orders/[orderId]/accept.js';
import { planCustomerDecision, planPharmacyReturn } from '../functions/_orderFlowCore.js';
import { parseOrderAssistantText } from '../orderAssistant.ts';

const now = 1700000000000;
const shelf = (tabs) => ({ shelfUnits: tabs, warehouseBoxes: 0, outOfStock: false });
const catalogue = {
  pan: { name: 'بانادول', ingredient: 'paracetamol', price: 50, form: 'tablet', route: 'oral', strength: '500mg', category: 'analgesics_antipyretics' },
  preg: { name: 'ليريكا', ingredient: 'pregabalin', price: 120, form: 'capsule', route: 'oral', strength: '75mg', category: 'neurology_psychiatry' },
};
const approvedCommerce = {
  name: 'صيدلية معتمدة', verificationStatus: 'verified', partnershipStatus: 'active',
  deliveryFee: 15, paymentMethods: { cash: true }, unitRules: {},
};
const config = {
  salesSettings: { acceptingOrders: true, cashOnDeliveryEnabled: true, minimumOrderEgp: 0, deliveryFeeOverrideEgp: null },
  featureFlags: {},
};
const planCreate = (input, over = {}) => planOrderCreate({
  uid: 'pat1', input, commercePharmacy: approvedCommerce, partner: null,
  config, catalogue, promo: null, paymentPrivate: null, prescriptionThread: null,
  now, orderId: 'DW-ASSIST', assistantEnabled: true, ...over,
});
const mixedInput = () => validateOrderCreateBody({
  pharmacyId: 'ph1',
  items: [{ medId: 'pan', unit: 'box', qty: 1 }],
  customItems: [
    { name: 'فرشة أسنان', qty: 2 },
    { name: 'معجون أسنان', qty: 1 },
  ],
  paymentMethod: 'cash', patientName: 'مريض',
});

/* ---------- on-device parser (no chat reading, no raw text sent) ---------- */
const clientCatalogue = [
  { id: 'pan', nameAr: 'بانادول', nameEn: 'Panadol', price: 50, category: 'analgesics_antipyretics', ingredient: 'paracetamol' },
  { id: 'preg', nameAr: 'ليريكا', nameEn: 'Lyrica', price: 120, category: 'neurology_psychiatry', ingredient: 'pregabalin' },
];

test('parser: catalogue priced, non-catalogue special unpriced, quantities parsed', () => {
  const { lines, blocked } = parseOrderAssistantText(
    'عايز 2 فرشة أسنان ومعجون أسنان وبانادول', clientCatalogue);
  assert.equal(blocked.length, 0);
  const custom = lines.filter((l) => l.kind === 'custom');
  const cat = lines.filter((l) => l.kind === 'catalogue');
  assert.deepEqual(custom.map((l) => [l.name, l.qty]), [['فرشة أسنان', 2], ['معجون أسنان', 1]]);
  assert.equal(cat.length, 1);
  assert.equal(cat[0].medId, 'pan');
  assert.equal(cat[0].unitPrice, 50);
});

test('parser: Arabic-Indic digits and quantity words', () => {
  const { lines } = parseOrderAssistantText('٢ شامبو وتلاتة صابون', clientCatalogue);
  assert.deepEqual(lines.map((l) => [l.name, l.qty]), [['شامبو', 2], ['صابون', 3]]);
});

test('parser: Rx/controlled and medicine-like lines never become special', () => {
  for (const text of ['عايز ترامادول', 'عايز ليريكا 75mg', 'عايز مضاد حيوي', 'عايز أقراص للصداع']) {
    const { lines, blocked } = parseOrderAssistantText(text, clientCatalogue);
    assert.equal(lines.filter((l) => l.kind === 'custom').length, 0, text);
    assert.ok(blocked.length >= 1 || lines.some((l) => l.kind === 'catalogue'), text);
  }
  // Exact catalogue Rx match stays a catalogue line (server Rx review),
  // it is not smuggled in as a special item.
  const { lines } = parseOrderAssistantText('عايز ليريكا', clientCatalogue);
  assert.equal(lines[0].kind, 'catalogue');
});

test('parser module never touches chat or network', () => {
  const src = readFileSync(new URL('../orderAssistant.ts', import.meta.url), 'utf8');
  assert.ok(!/fetch\s*\(|commerceOrders|chat|getDocs|onSnapshot/.test(
    src.replace(/\/\*[\s\S]*?\*\//g, '')), 'parser must stay local and chat-free');
});

/* ---------- creation: flag, validation, Rx bypass ---------- */
test('flag: custom lines rejected when assistant disabled (production default)', () => {
  assert.equal(orderAssistantEnabledFromEnv({}), false);
  assert.equal(orderAssistantEnabledFromEnv({ ORDER_ASSISTANT_ENABLED: 'true' }), true);
  assert.throws(() => planCreate(mixedInput(), { assistantEnabled: false }),
    (e) => e.code === 'ORDER_ASSISTANT_DISABLED');
});

test('create: mixed order stores custom unpriced, provisional catalogue total', () => {
  const { order } = planCreate(mixedInput());
  assert.equal(order.hasCustomItems, true);
  assert.equal(order.customItems.length, 2);
  assert.equal(order.customItems[0].unitPrice, null);
  assert.equal(order.customItems[0].pricingStatus, 'pending_pharmacy');
  assert.equal(order.subtotal, 50);
  assert.equal(order.total, 65); // 50 catalogue + 15 delivery, custom unpriced
  assert.equal(order.totalsProvisional, true);
  assert.equal(order.prescriptionReviewRequired, false);
});

test('create: custom-only order allowed; normal order unchanged', () => {
  const input = validateOrderCreateBody({
    pharmacyId: 'ph1', items: [],
    customItems: [{ name: 'فرشة أسنان', qty: 1 }], paymentMethod: 'cash',
  });
  const { order } = planCreate(input);
  assert.equal(order.items.length, 0);
  assert.equal(order.total, 15);
  const normal = planCreate(validateOrderCreateBody({
    pharmacyId: 'ph1', items: [{ medId: 'pan', unit: 'box', qty: 1 }], paymentMethod: 'cash',
  })).order;
  assert.equal(normal.customItems, undefined);
  assert.equal(normal.totalsProvisional, undefined);
});

test('create: commerce closed still blocks assistant orders', () => {
  assert.throws(() => planCreate(mixedInput(), {
    config: { ...config, salesSettings: { ...config.salesSettings, acceptingOrders: false } },
  }), (e) => e.code === 'ORDERS_CLOSED');
});

test('create: Rx/controlled/catalogue names cannot bypass as custom', () => {
  for (const name of ['ترامادول', 'ليريكا', 'pregabalin', 'مضاد حيوي', 'دواء 500mg']) {
    assert.equal(isBlockedCustomItemName(name), true, name);
    assert.throws(() => validateOrderCreateBody({
      pharmacyId: 'ph1', items: [], customItems: [{ name, qty: 1 }], paymentMethod: 'cash',
    }), (e) => e.code === 'CUSTOM_ITEM_NOT_ALLOWED', name);
  }
  // Catalogue medicine name as custom text is rejected by the server scan.
  assert.throws(() => planCreate(validateOrderCreateBody({
    pharmacyId: 'ph1', items: [], customItems: [{ name: 'بانادول', qty: 1 }], paymentMethod: 'cash',
  })), (e) => e.code === 'CUSTOM_ITEM_IS_CATALOGUE');
  // Smuggled price / oversized custom lines rejected.
  assert.throws(() => validateOrderCreateBody({
    pharmacyId: 'ph1', items: [],
    customItems: [{ name: 'فرشة', qty: 1, unitPrice: 1 }], paymentMethod: 'cash',
  }), (e) => e.code === 'INVALID_INPUT');
  assert.throws(() => validateOrderCreateBody({
    pharmacyId: 'ph1', items: [],
    customItems: [{ name: 'فرشة', qty: 21 }], paymentMethod: 'cash',
  }), (e) => e.code === 'INVALID_LINE');
});

/* ---------- pharmacy pricing at accept ---------- */
const createdOrder = () => planCreate(mixedInput()).order;
const accept = (order, over = {}) => planTrustedAcceptance({
  order, privateData: { inventories: { pan: shelf(100) }, stockLedger: [] },
  publicPharmacy: null, mode: 'partial', now, assistantEnabled: true,
  decisions: [{ medId: 'pan', availability: 'available' }],
  customDecisions: [
    { customId: 'custom-1', availability: 'available', unitPrice: 40 },
    { customId: 'custom-2', availability: 'unavailable' },
  ],
  ...over,
});

test('accept: pharmacy prices/rejects custom, patient approval required, no custom stock', () => {
  const r = accept(createdOrder());
  assert.equal(r.remoteStatus, 'awaiting_customer');
  assert.equal(r.orderPatch.customerApproval, 'pending');
  assert.equal(r.orderPatch.customSubtotal, 80); // 2 x 40, rejected line 0
  assert.equal(r.orderPatch.subtotal, 130); // 50 catalogue + 80 custom
  assert.equal(r.orderPatch.total, 145);
  assert.equal(r.orderPatch.totalsProvisional, true);
  assert.deepEqual(Object.keys(r.inventoryEntries), ['pan']); // custom never deducts
  assert.equal(r.orderPatch.customItems[1].pricingStatus, 'rejected');
});

test('accept: missing custom pricing, bad price, flag off all fail closed', () => {
  assert.throws(() => accept(createdOrder(), { customDecisions: [] }),
    (e) => e.code === 'CUSTOM_PRICING_REQUIRED');
  assert.throws(() => accept(createdOrder(), { assistantEnabled: false }),
    (e) => e.code === 'ORDER_ASSISTANT_DISABLED');
  assert.throws(() => validateAcceptBody({
    mode: 'partial', decisions: [],
    customDecisions: [{ customId: 'custom-1', availability: 'available', unitPrice: 0 }],
  }), (e) => e.code === 'CUSTOM_PRICE_INVALID');
  assert.throws(() => validateAcceptBody({
    mode: 'partial', decisions: [],
    customDecisions: [{ customId: 'custom-1', availability: 'unavailable', unitPrice: 10 }],
  }), (e) => e.code === 'INVALID_INPUT');
});

test('accept: Rx catalogue line still blocked until prescription verified', () => {
  const order = planCreate(validateOrderCreateBody({
    pharmacyId: 'ph1', items: [{ medId: 'preg', unit: 'box', qty: 1 }],
    customItems: [{ name: 'فرشة أسنان', qty: 1 }], paymentMethod: 'cash',
  })).order;
  assert.equal(order.prescriptionReviewRequired, true);
  assert.throws(() => planTrustedAcceptance({
    order, privateData: { inventories: { preg: shelf(100) }, stockLedger: [] },
    publicPharmacy: null, mode: 'partial', now, assistantEnabled: true,
    decisions: [{ medId: 'preg', availability: 'available' }],
    customDecisions: [{ customId: 'custom-1', availability: 'available', unitPrice: 40 }],
  }), (e) => e.code === 'RX_REVIEW_REQUIRED');
});

/* ---------- patient approves final total ---------- */
const awaitingOrder = () => {
  const order = createdOrder();
  const r = accept(order);
  return { ...order, ...r.orderPatch };
};

test('patient approve: final total includes priced custom, partial_ready on rejected line', () => {
  const order = awaitingOrder();
  const r = planCustomerDecision({
    order, privateData: { inventories: { pan: shelf(80) }, stockLedger: [] },
    publicPharmacy: null, decision: 'approve', now,
  });
  assert.equal(r.remoteStatus, 'partial_ready');
  assert.equal(r.orderPatch.subtotal, 130);
  assert.equal(r.orderPatch.total, 145);
  assert.equal(r.orderPatch.totalsProvisional, false);
  assert.equal(r.orderPatch.customSubtotal, 80);
});

test('patient decline: totals zeroed, catalogue stock restored once', () => {
  const order = awaitingOrder();
  const r = planCustomerDecision({
    order, privateData: { inventories: { pan: shelf(80) }, stockLedger: [] },
    publicPharmacy: null, decision: 'decline', now,
  });
  assert.equal(r.remoteStatus, 'customer_declined');
  assert.equal(r.orderPatch.total, 0);
  assert.equal(r.inventoryEntries.pan.shelfUnits, 100);
});

test('return: custom-only priced order can be returned by pharmacy', () => {
  const order = {
    id: 'o-custom', pharmacyId: 'ph1', status: 'ready', items: [],
    customItems: [{ customId: 'custom-1', name: 'فرشة أسنان', qty: 1, unitPrice: 40, pricingStatus: 'priced', availability: 'available' }],
    subtotal: 40, discount: 0, deliveryFee: 15, total: 55, collectedCash: 55,
  };
  const r = planPharmacyReturn({
    order, privateData: { inventories: {}, stockLedger: [] },
    publicPharmacy: null, reason: 'العميل لم يستلم', now,
  });
  assert.equal(r.remoteStatus, 'returned');
  assert.equal(r.orderPatch.collectedCash, 0);
});
