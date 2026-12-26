/** POST /api/pharmacy/inventory/movement — owner/manager manual stock
 * movement (supply/damage/expiry/manual/transfer) with mandatory
 * reason + idempotency key; permanent ledger entry. */
import { makeAccountingHandlers } from '../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('movement');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequest;
