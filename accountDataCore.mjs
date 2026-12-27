// Pure helpers for the account export. Kept dependency-free so the export
// shape can be unit-tested without Firebase.

const SECRET_KEYS = new Set([
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
  'apiKey',
  'secret',
  'authorization',
]);

/** Recursively convert Firestore values to JSON-safe data, dropping secrets. */
export function serializeForExport(value) {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value?.toDate === 'function') {
    try {
      return value.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) return value.map(serializeForExport);
  if (typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) {
      if (SECRET_KEYS.has(key)) continue;
      out[key] = serializeForExport(inner);
    }
    return out;
  }
  return String(value);
}

/**
 * Categories that are shared with an assigned pharmacy (order, chat, Rx
 * thread, contact details, inbox). Client rules deliberately deny deleting
 * them, so self-service account deletion must stop and route to a
 * server-side erasure instead of pretending the account is fully erased.
 */
export const SHARED_WITH_PHARMACY_COLLECTIONS = [
  'commerceOrders',
  'commerceRxThreads',
  'commerceOrderContacts',
  'commerceOrderChats',
  'commerceInbox',
];

export function deletionBlockers(sharedCounts = {}) {
  return SHARED_WITH_PHARMACY_COLLECTIONS.filter(
    (name) => Number(sharedCounts[name] || 0) > 0,
  );
}
