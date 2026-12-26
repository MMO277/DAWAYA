/**
 * Patient side of patient↔pharmacy chat / Rx pricing WITHOUT an order
 * (approved 2026-12-26, commerce stays closed: acceptingOrders=false).
 *
 * Schema is the existing one — nothing parallel is invented here:
 *  - thread doc: commerceRxThreads/{id}, created server-only by
 *    POST /api/rx-threads (approved pharmacy, born waiting_pharmacist);
 *  - pharmacy owner/manager/pharmacist set quotedTotalEgp (+ items) and
 *    move waiting_pharmacist -> quoted, with any note as a pharmacist
 *    message (there is no quote-note field in firestore.rules);
 *  - the patient may only append a patient message and move
 *    quoted -> approved (firestore.rules patient update branch:
 *    affected keys ⊆ messages/status/updatedAt/retentionExpiresAt).
 * Approving a quote is approval of the price only: it creates no order
 * and no payment, and this module's patch carries no order/payment field.
 */

export const RX_CHAT_TTL_MS = 24 * 60 * 60 * 1000;

export const NO_APPROVED_PHARMACY_MESSAGE =
  'لا توجد صيدلية معتمدة متاحة حاليًا على دوايا لاستقبال الروشتات والرسائل. أول ما صيدلية تعتمد هتقدر تبعتلها روشتتك من هنا وتتسعر من غير ما تعمل طلب.';

export const QUOTE_APPROVAL_NOT_ORDER_MESSAGE =
  'الموافقة على التسعيرة دي موافقة على السعر بس — مش طلب ومفيش أي دفع. الطلب والشراء أونلاين لسه غير مفعّلين.';

export interface PatientCommerceGate {
  shoppingAndCartEnabled: boolean;
  acceptingOrders: boolean;
}

/**
 * Commerce is closed for ordering when either master switch is off.
 * Messages/Rx stay reachable in that state; cart/checkout/orders do not.
 */
export function isPatientCommerceClosed(gate: PatientCommerceGate): boolean {
  return !gate.shoppingAndCartEnabled || !gate.acceptingOrders;
}

export type PatientCommerceTab = 'cart' | 'budget' | 'orders' | 'rx' | 'inbox' | 'messages';

/** Tabs a patient may open: chat/Rx always, commerce tabs only when open. */
export function visiblePatientCommerceTabs(
  gate: PatientCommerceGate & { rxChatEnabled: boolean; promoCodesEnabled: boolean },
): PatientCommerceTab[] {
  const chatTabs: PatientCommerceTab[] = gate.rxChatEnabled ? ['messages', 'rx'] : ['messages'];
  if (isPatientCommerceClosed(gate)) return chatTabs;
  return [
    'cart',
    'budget',
    'orders',
    'messages',
    ...(gate.rxChatEnabled ? (['rx'] as PatientCommerceTab[]) : []),
    ...(gate.promoCodesEnabled ? (['inbox'] as PatientCommerceTab[]) : []),
  ];
}

/** The tab actually shown: a commerce tab can never render while closed. */
export function effectivePatientCommerceTab(
  requested: PatientCommerceTab,
  gate: PatientCommerceGate & { rxChatEnabled: boolean; promoCodesEnabled: boolean },
): PatientCommerceTab {
  return visiblePatientCommerceTabs(gate).includes(requested) ? requested : 'messages';
}

export interface RxQuoteThreadLike {
  id: string;
  patientUid?: string;
  status: 'waiting_pharmacist' | 'quoted' | 'approved';
  quotedTotalEgp?: number;
  retentionExpiresAt?: number;
  messages: Array<{
    sender: 'patient' | 'pharmacist';
    text: string;
    time: string;
    sentAt?: number;
    imageDataUrl?: string;
  }>;
}

/** The pharmacy's quote note rides as its latest pharmacist message. */
export function rxQuoteNote(thread: RxQuoteThreadLike): string {
  const msgs = thread.messages || [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    if (msgs[i].sender === 'pharmacist' && String(msgs[i].text || '').trim()) {
      return String(msgs[i].text).trim();
    }
  }
  return '';
}

export function canApproveRxQuote(
  thread: RxQuoteThreadLike,
  patientUid: string,
): boolean {
  return Boolean(
    patientUid
    && thread.patientUid === patientUid
    && thread.status === 'quoted'
    && typeof thread.quotedTotalEgp === 'number'
    && thread.quotedTotalEgp > 0,
  );
}

export interface RxQuoteApprovalPatch {
  status: 'approved';
  updatedAt: number;
  retentionExpiresAt: number;
  messages: RxQuoteThreadLike['messages'];
}

/**
 * The exact patient update firestore.rules allows for quoted -> approved:
 * appends one patient message (so the pharmacy sees the approval in the
 * thread and the 24h retention window restarts from this last message)
 * and flips status. No order, cart, or payment field is ever included.
 * Returns null when the approval is not the patient's to make.
 */
export function buildRxQuoteApprovalPatch(
  thread: RxQuoteThreadLike,
  patientUid: string,
  now: number,
): RxQuoteApprovalPatch | null {
  if (!canApproveRxQuote(thread, patientUid)) return null;
  const total = Number(thread.quotedTotalEgp);
  return {
    status: 'approved',
    updatedAt: now,
    retentionExpiresAt: Math.max(thread.retentionExpiresAt || 0, now + RX_CHAT_TTL_MS),
    messages: [
      ...(thread.messages || []),
      {
        sender: 'patient' as const,
        text: `وافقت على التسعيرة (${total.toLocaleString('ar-EG')} ج.م). دي موافقة على السعر بس، مش طلب.`,
        time: 'الآن',
        sentAt: now,
      },
    ],
  };
}
