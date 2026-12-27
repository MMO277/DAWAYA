/**
 * Dawaya chat / Rx retention core.
 *
 * Policy: order-chat and Rx-thread CONTENT (message text + Rx image)
 * is deleted server-side 24h after the last message. Order/thread
 * metadata (items, totals, status, quote) is kept for records.
 * This module is pure: planners decide, the endpoint performs I/O.
 * It never returns or logs message content — counts only.
 *
 * Expiry stamps: the server stamps chatExpiresAt (commerceOrderChats)
 * and retentionExpiresAt (Rx threads) at creation. Order-chat sends
 * slide chatExpiresAt from the client (allowed in firestore.rules).
 * Legacy orders still carrying chat on the order document are migrated
 * by planLegacyOrderChatMigration: fresh messages move to the chat
 * document, the order document is stripped, expired content is deleted
 * rather than migrated (the courier must never keep reading it).
 * Rx replies do NOT slide retentionExpiresAt from the client yet (the
 * deployed rules do not allowlist that field), so the cleanup planner
 * treats a thread as due only when its last activity (updatedAt / last
 * message sentAt) is also older than 24h, and re-stamps an active
 * thread instead of purging it. Legacy documents without a stamp are
 * found by the endpoint's updatedAt query and handled the same way.
 */
export const RETENTION_MS = 24 * 60 * 60 * 1000;
export const RETENTION_BATCH_LIMIT = 100;

const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Expiry stamp the server writes at creation. */
export function retentionExpiryFrom(now) {
  return now + RETENTION_MS;
}

const lastSentAt = (messages) => messages.reduce((max, m) => {
  const sentAt = num(m?.sentAt);
  return sentAt !== null && sentAt > max ? sentAt : max;
}, 0);

/**
 * Order chat purge plan, or null when nothing is due. Works on the
 * chat document ({messages, chatExpiresAt}) and, for legacy orders not
 * yet migrated, on the order document ({chat, chatExpiresAt}) — the
 * patch field follows whichever shape the document carries.
 * Due when chatExpiresAt has passed AND no message is younger than
 * 24h (a fresh message with a stale stamp re-stamps instead), or
 * individual messages are older than 24h (legacy docs). Messages
 * without a usable sentAt are purged only when the whole chat is
 * due; otherwise they are kept (fail-safe). A whole-chat purge
 * deletes chatExpiresAt so the doc leaves the due query for good.
 */
export function planOrderChatPurge(order, now) {
  if (!isMap(order)) return null;
  const field = Array.isArray(order.messages) ? 'messages'
    : Array.isArray(order.chat) ? 'chat' : null;
  if (!field || order[field].length === 0) return null;
  const messages = order[field];
  const expiresAt = num(order.chatExpiresAt);
  const cutoff = now - RETENTION_MS;
  const freshest = lastSentAt(messages);
  const wholeChatDue = expiresAt !== null && expiresAt <= now && freshest <= cutoff;
  if (expiresAt !== null && expiresAt <= now && freshest > cutoff) {
    // Active chat, stale stamp (e.g. a send path that did not slide
    // it): re-stamp from the last message, purge nothing.
    return {
      patch: { chatExpiresAt: freshest + RETENTION_MS },
      deleteFields: [],
      purgedMessages: 0,
      keptMessages: messages.length,
      restamped: true,
    };
  }
  const kept = wholeChatDue
    ? []
    : messages.filter((m) => {
        const sentAt = num(m?.sentAt);
        return sentAt === null || sentAt > cutoff;
      });
  if (kept.length === messages.length) return null;
  const patch = { [field]: kept, chatContentPurgedAt: now };
  if (field === 'chat') patch.chatClearedAt = now;
  const deleteFields = [];
  if (kept.length === 0) {
    if (expiresAt !== null) deleteFields.push('chatExpiresAt');
    else patch.updatedAt = now; // leave the legacy updatedAt due query
  } else if (expiresAt === null) {
    const keptFreshest = lastSentAt(kept);
    if (keptFreshest > 0) patch.chatExpiresAt = keptFreshest + RETENTION_MS;
  }
  return {
    patch,
    deleteFields,
    purgedMessages: messages.length - kept.length,
    keptMessages: kept.length,
    restamped: false,
  };
}

const chatMessageKey = (m) => (m?.id
  ? `id:${m.id}`
  : `s:${m?.sender || ''}|${m?.sentAt || 0}|${m?.text || ''}`);

/**
 * Legacy migration plan for an order still carrying `chat` on the
 * courier-readable order document, or null when there is nothing to
 * move/strip. Fresh messages (younger than 24h, or unstamped) move to
 * commerceOrderChats/{orderId} merged with whatever the chat document
 * already holds; expired messages are deleted, never migrated. The
 * order document is always stripped of chat/chatExpiresAt/
 * chatClearedAt in the same commit the endpoint performs.
 */
export function planLegacyOrderChatMigration(order, existingChatDoc, now) {
  if (!isMap(order) || !Array.isArray(order.chat) || order.chat.length === 0)
    return null;
  const orderId = String(order.id || '');
  const patientUid = String(order.patientUid || order.uid || '');
  const pharmacyId = String(order.pharmacyId || '');
  if (!orderId || !patientUid || !pharmacyId) return null;
  const cutoff = now - RETENTION_MS;
  const fresh = order.chat.filter((m) => {
    const sentAt = num(m?.sentAt);
    return sentAt === null || sentAt > cutoff;
  });
  const existing = isMap(existingChatDoc) && Array.isArray(existingChatDoc.messages)
    ? existingChatDoc.messages : [];
  const seen = new Set(existing.map(chatMessageKey));
  const moved = fresh.filter((m) => !seen.has(chatMessageKey(m)));
  const messages = [...existing, ...moved]
    .sort((a, b) => (num(a?.sentAt) ?? 0) - (num(b?.sentAt) ?? 0));
  const freshest = lastSentAt(messages);
  return {
    chatDoc: {
      orderId,
      patientUid,
      pharmacyId,
      messages,
      ...(freshest > 0 ? { chatExpiresAt: freshest + RETENTION_MS } : {}),
      createdAt: num(existingChatDoc?.createdAt) ?? now,
      updatedAt: now,
    },
    chatDocExists: isMap(existingChatDoc),
    orderPatch: { chatMigratedAt: now },
    orderDeleteFields: ['chat', 'chatExpiresAt', 'chatClearedAt'],
    migratedMessages: moved.length,
    purgedMessages: order.chat.length - fresh.length,
  };
}

/**
 * Rx thread purge plan, or null when nothing is due.
 * Due when the last activity (updatedAt, or the last message sentAt
 * if newer) is older than 24h. Purges messages and the prescription
 * image; keeps items/quote/status so the pharmacy record and order
 * linkage survive. An active thread whose stamp is due/missing is
 * re-stamped from its last activity, never purged. A purge deletes
 * retentionExpiresAt + prescriptionImageUrl and bumps updatedAt so
 * the thread leaves both due queries.
 */
export function planRxThreadPurge(thread, now) {
  if (!isMap(thread)) return null;
  const messages = Array.isArray(thread.messages) ? thread.messages : [];
  const hasImage = typeof thread.prescriptionImageUrl === 'string'
    && thread.prescriptionImageUrl.length > 0;
  if (messages.length === 0 && !hasImage) return null;
  const expiresAt = num(thread.retentionExpiresAt);
  const cutoff = now - RETENTION_MS;
  const lastActivity = Math.max(
    num(thread.updatedAt) ?? 0,
    num(thread.createdAt) ?? 0,
    lastSentAt(messages),
  );
  if (lastActivity > cutoff) {
    if (expiresAt === null || expiresAt <= now) {
      return {
        patch: { retentionExpiresAt: lastActivity + RETENTION_MS },
        deleteFields: [],
        purgedMessages: 0,
        purgedImage: false,
        keptMessages: messages.length,
        restamped: true,
      };
    }
    return null;
  }
  // Last activity is older than 24h (or unknown with content present
  // and no usable stamp: lastActivity 0 means no timestamps at all —
  // fail-safe and keep, a later message stamps activity).
  if (lastActivity === 0) return null;
  return {
    patch: { messages: [], contentPurgedAt: now, updatedAt: now },
    deleteFields: [
      ...(hasImage ? ['prescriptionImageUrl'] : []),
      ...(expiresAt !== null ? ['retentionExpiresAt'] : []),
    ],
    purgedMessages: messages.length,
    purgedImage: hasImage,
    keptMessages: 0,
    restamped: false,
  };
}

/**
 * Payment-proof screenshot purge plan, or null when nothing is due.
 * Only a CONFIRMED proof whose expiresAt (confirmation + 24h) has
 * passed loses its image; the metadata and the order's payment record
 * stay. Submitted proofs are never purged here (the pharmacy still has
 * to review them), and rejected / needs-clearer proofs already had
 * their image deleted atomically at decision time.
 */
export function planPaymentProofPurge(proof, now) {
  if (!isMap(proof) || proof.status !== 'confirmed') return null;
  const hasImage = typeof proof.imageDataUrl === 'string' && proof.imageDataUrl.length > 0;
  if (!hasImage) return null;
  const expiresAt = num(proof.expiresAt);
  if (expiresAt === null || expiresAt > now) return null;
  return {
    patch: { imagePurgedAt: now, updatedAt: now },
    deleteFields: ['imageDataUrl', 'expiresAt'],
    purgedImage: true,
    restamped: false,
  };
}

/** Constant-time secret check (hash both sides, compare digests). */
export async function retentionSecretOk(provided, expected) {
  const exp = String(expected || '');
  if (exp.length < 32) return false; // unconfigured/short secret: fail closed
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(provided || ''))),
    crypto.subtle.digest('SHA-256', enc.encode(exp)),
  ]);
  const va = new Uint8Array(a);
  const vb = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

/**
 * Firestore structured-query body: docs whose expiry field is due.
 * Single-field queries use Firestore's automatic indexes.
 */
export function dueQuery(collectionId, expiryField, now, limit = RETENTION_BATCH_LIMIT) {
  return {
    structuredQuery: {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath: expiryField },
          op: 'LESS_THAN_OR_EQUAL',
          value: { integerValue: String(now) },
        },
      },
      orderBy: [{ field: { fieldPath: expiryField }, direction: 'ASCENDING' }],
      limit,
    },
  };
}
