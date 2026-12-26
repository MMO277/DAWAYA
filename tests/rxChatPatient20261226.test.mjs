// Patient↔pharmacy chat / Rx pricing WITHOUT an order (2026-12-26):
// messages/Rx reachable while commerce is closed (acceptingOrders=false),
// cart/checkout/orders stay closed, quote approval creates no order/payment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NO_APPROVED_PHARMACY_MESSAGE,
  buildRxQuoteApprovalPatch,
  canApproveRxQuote,
  effectivePatientCommerceTab,
  isPatientCommerceClosed,
  rxQuoteNote,
  visiblePatientCommerceTabs,
} from '../rxChatPatient.ts';
import { planOrderCreate, planRxCreate } from '../functions/_orderCreateCore.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_000_000;
const closedGate = {
  shoppingAndCartEnabled: false,
  acceptingOrders: false,
  rxChatEnabled: true,
  promoCodesEnabled: true,
};

test('commerce closed: messages/Rx reachable, cart/budget/orders/inbox not', () => {
  assert.equal(isPatientCommerceClosed(closedGate), true);
  assert.deepEqual(visiblePatientCommerceTabs(closedGate), ['messages', 'rx']);
  // Even a deep link / stale tab can never render a commerce tab closed.
  for (const tab of ['cart', 'budget', 'orders', 'inbox']) {
    assert.equal(effectivePatientCommerceTab(tab, closedGate), 'messages', tab);
  }
  assert.equal(effectivePatientCommerceTab('messages', closedGate), 'messages');
  assert.equal(effectivePatientCommerceTab('rx', closedGate), 'rx');
  // acceptingOrders=false alone also closes ordering tabs.
  const paused = { ...closedGate, shoppingAndCartEnabled: true };
  assert.deepEqual(visiblePatientCommerceTabs(paused), ['messages', 'rx']);
  // Fully open commerce restores every tab.
  const open = { ...closedGate, shoppingAndCartEnabled: true, acceptingOrders: true };
  assert.deepEqual(
    visiblePatientCommerceTabs(open),
    ['cart', 'budget', 'orders', 'messages', 'rx', 'inbox'],
  );
});

test('hub no longer closes the whole page while commerce is closed', () => {
  const hub = read('DawayaUnifiedCommerceHub.tsx');
  assert.doesNotMatch(hub, /if \(!flags\.shoppingAndCartEnabled\) \{\s*return \(/);
  assert.match(hub, /visibleTabs\.includes\(tab\.id\)/);
  assert.match(hub, /effectiveTab === 'messages'/);
  assert.match(hub, /effectiveTab === 'rx'/);
  assert.match(hub, /الطلب والشراء أونلاين غير مفعّل حاليًا، لكن تقدر تتواصل مع الصيدلية/);
  // Checkout still fail-closed on acceptingOrders.
  assert.match(hub, /checkoutBlock = !sales\.acceptingOrders/);
  // Signed-in patient entry point in the shell, commerce or not.
  const layout = read('Layout.tsx');
  assert.match(layout, /to="\/shop\?tab=messages"/);
  assert.match(layout, /الرسائل والروشتات/);
});

test('no approved pharmacy: clear Arabic message, send disabled', () => {
  assert.match(NO_APPROVED_PHARMACY_MESSAGE, /لا توجد صيدلية معتمدة متاحة حاليًا/);
  const hub = read('DawayaUnifiedCommerceHub.tsx');
  assert.match(hub, /availablePharmacies\.length === 0 && \([\s\S]*?NO_APPROVED_PHARMACY_MESSAGE/);
  assert.match(hub, /disabled=\{availablePharmacies\.length === 0\}/);
});

const quotedThread = {
  id: 'RX-1',
  patientUid: 'pat1',
  pharmacyId: 'ph1',
  pharmacyName: 'صيدلية',
  status: 'quoted',
  quotedTotalEgp: 250,
  retentionExpiresAt: NOW,
  messages: [
    { sender: 'patient', text: 'روشتتي', time: 'الآن', sentAt: NOW - 1000 },
    { sender: 'pharmacist', text: 'كله متوفر ما عدا صنف', time: 'الآن', sentAt: NOW },
  ],
};

test('quote total + pharmacy note are shown, approval button offered', () => {
  assert.equal(rxQuoteNote(quotedThread), 'كله متوفر ما عدا صنف');
  assert.equal(canApproveRxQuote(quotedThread, 'pat1'), true);
  const hub = read('DawayaUnifiedCommerceHub.tsx');
  assert.match(hub, /تسعيرة الصيدلية:/);
  assert.match(hub, /ملاحظة الصيدلية:/);
  assert.match(hub, /موافق على التسعيرة/);
  assert.match(hub, /renderQuoteCard\(activeThread\)/);
  assert.match(hub, /renderQuoteCard\(selectedConv\.thread\)/);
});

test('quote approval patch: quoted->approved only, no order/payment fields', () => {
  const patch = buildRxQuoteApprovalPatch(quotedThread, 'pat1', NOW + 5000);
  assert.equal(patch.status, 'approved');
  assert.deepEqual(
    Object.keys(patch).sort(),
    ['messages', 'retentionExpiresAt', 'status', 'updatedAt'],
  );
  // Exactly the patient keys firestore.rules allows, one appended message.
  assert.equal(patch.messages.length, quotedThread.messages.length + 1);
  assert.equal(patch.messages.at(-1).sender, 'patient');
  assert.match(patch.messages.at(-1).text, /مش طلب/);
  assert.equal(patch.retentionExpiresAt, NOW + 5000 + 24 * 60 * 60 * 1000);
  for (const forbidden of ['order', 'orderId', 'payment', 'total', 'cart', 'quotedTotalEgp', 'items']) {
    assert.equal(forbidden in patch, false, forbidden);
  }
  // Not the owner / not quoted / no total: no approval is possible.
  assert.equal(buildRxQuoteApprovalPatch(quotedThread, 'someone-else', NOW), null);
  assert.equal(buildRxQuoteApprovalPatch({ ...quotedThread, status: 'waiting_pharmacist' }, 'pat1', NOW), null);
  assert.equal(buildRxQuoteApprovalPatch({ ...quotedThread, status: 'approved' }, 'pat1', NOW), null);
  assert.equal(buildRxQuoteApprovalPatch({ ...quotedThread, quotedTotalEgp: 0 }, 'pat1', NOW), null);
  // Store writes only that patch to the thread doc — never an order doc.
  const store = read('dawayaCommerceStore.ts');
  const fn = store.slice(store.indexOf('export async function approveRxQuote'));
  assert.match(fn.slice(0, 800), /updateDoc\(doc\(db, COL_RX, thread\.id\), patch\)/);
  assert.doesNotMatch(fn.slice(0, 800), /COL_ORDERS|submitCommerceOrder/);
});

test('server: Rx thread creation ignores acceptingOrders, order creation refuses', () => {
  const approvedCommerce = {
    id: 'ph1', name: 'صيدلية', verificationStatus: 'verified',
    partnershipStatus: 'active', operatingStatus: 'open',
  };
  const { thread } = planRxCreate({
    uid: 'pat1', commercePharmacy: approvedCommerce, partner: null,
    now: NOW, threadId: 'RX-TEST',
    input: { pharmacyId: 'ph1', patientName: 'مريض', text: 'سؤال', imageDataUrl: '' },
  });
  assert.equal(thread.status, 'waiting_pharmacist');
  assert.equal(thread.patientUid, 'pat1');
  assert.throws(() => planOrderCreate({
    uid: 'pat1',
    input: { pharmacyId: 'ph1', items: [], customItems: [], paymentMethod: 'cash' },
    commercePharmacy: approvedCommerce, partner: null,
    config: { salesSettings: { acceptingOrders: false }, featureFlags: {} },
    catalogue: {}, now: NOW, orderId: 'ORD-TEST',
  }), (e) => e.code === 'ORDERS_CLOSED');
});

test('privacy invariants unchanged: patient+pharmacy only, admin cannot read', () => {
  const rules = read('firestore.rules');
  const rx = rules.slice(rules.indexOf('match /commerceRxThreads/{rxId}'));
  const block = rx.slice(0, rx.indexOf('match /commercePromoRedemptions'));
  assert.match(block, /resource\.data\.patientUid == request\.auth\.uid/);
  assert.match(block, /canAccessPharmacyTenantStrict\(resource\.data\)/);
  assert.doesNotMatch(block, /isAdmin\(\)/);
  // Patient approval transition is exactly quoted -> approved.
  assert.match(block, /resource\.data\.status == 'quoted'\s*&& request\.resource\.data\.status == 'approved'/);
});
