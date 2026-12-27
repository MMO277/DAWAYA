/**
 * Order-chat separation (2026-12-27): patient–pharmacy messages live in
 * commerceOrderChats/{orderId}, never inside commerceOrders/{orderId}.
 *
 * Why: the assigned courier reads the whole order document for delivery,
 * so any chat stored on it was courier-readable. The chat document is
 * readable only by the patient and the assigned pharmacy (firestore.rules
 * has no courier/admin branch for it), exactly like the contact document
 * (commerceOrderContacts) and the payment-proof document.
 *
 * This module is pure (no Firebase/React imports) so the merge/append
 * decisions are unit-tested in tests/chatSeparation20261227.test.mjs.
 * The in-memory order shape is unchanged: screens still read order.chat,
 * which the store overlays from the chat document (legacy order.chat is
 * only a read fallback until the retention migration strips it).
 */

export const ORDER_CHAT_COLLECTION = 'commerceOrderChats';

/** Fields that must never be written back onto the order document. */
export const ORDER_CHAT_FIELDS = [
  'chat',
  'chatExpiresAt',
  'chatClearedAt',
  'chatContentPurgedAt',
] as const;

export interface OrderChatDocMessage {
  id?: string;
  sender: string;
  text: string;
  time?: string;
  sentAt?: number;
  encrypted?: boolean;
  imageDataUrl?: string;
}

export interface OrderChatDoc {
  orderId: string;
  patientUid: string;
  pharmacyId: string;
  messages: OrderChatDocMessage[];
  chatExpiresAt?: number;
  chatContentPurgedAt?: number;
  createdAt?: number;
  updatedAt?: number;
}

/** Stable identity for one message, for dedupe across doc/local copies. */
export function orderChatMessageKey(m: OrderChatDocMessage | null | undefined): string {
  if (!m || typeof m !== 'object') return '';
  if (m.id) return `id:${m.id}`;
  return `s:${m.sender || ''}|${m.sentAt || 0}|${m.text || ''}`;
}

const bySentAt = (a: OrderChatDocMessage, b: OrderChatDocMessage) =>
  (Number(a?.sentAt) || 0) - (Number(b?.sentAt) || 0);

/**
 * Messages present in `next` but not in `prev` — the locally authored
 * appends a state change must persist to the chat document. Remote
 * messages arriving through listeners are already in `prev` by the time
 * a local edit happens, so they are never re-sent (rules allow exactly
 * one sender-bound append at a time).
 */
export function newOrderChatMessages(
  prev: OrderChatDocMessage[] | null | undefined,
  next: OrderChatDocMessage[] | null | undefined,
): OrderChatDocMessage[] {
  const seen = new Set((Array.isArray(prev) ? prev : []).map(orderChatMessageKey));
  return (Array.isArray(next) ? next : []).filter((m) => {
    const key = orderChatMessageKey(m);
    return key !== '' && !seen.has(key);
  });
}

/**
 * What the screens should show for one order: the chat document is the
 * source of truth once it exists; legacy messages still sitting on the
 * order document (pre-split orders, not yet migrated by retention) and
 * a locally optimistic message not yet echoed by the chat listener are
 * merged in by identity. Messages at/before a server purge stamp are
 * dropped, so a stale device can never resurrect deleted content.
 */
export function mergeOrderChatMessages(args: {
  chatDoc?: OrderChatDoc | null;
  legacy?: OrderChatDocMessage[] | null;
  local?: OrderChatDocMessage[] | null;
}): OrderChatDocMessage[] {
  const { chatDoc, legacy, local } = args;
  const purgedAt = Number(chatDoc?.chatContentPurgedAt) || 0;
  const merged = new Map<string, OrderChatDocMessage>();
  const add = (list: OrderChatDocMessage[] | null | undefined, purgeFilter: boolean) => {
    for (const m of Array.isArray(list) ? list : []) {
      if (!m || typeof m !== 'object') continue;
      if (purgeFilter && purgedAt && Number(m.sentAt) && Number(m.sentAt) <= purgedAt)
        continue;
      const key = orderChatMessageKey(m);
      if (key && !merged.has(key)) merged.set(key, m);
    }
  };
  // Legacy first, then the authoritative document, then optimistic local.
  // The purge stamp filters only legacy/local copies: messages the server
  // kept in the chat document survive a partial purge by definition.
  add(legacy, true);
  add(chatDoc?.messages, false);
  add(local, true);
  return [...merged.values()].sort(bySentAt);
}
