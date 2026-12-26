/** GET /api/pharmacy/inventory/movements?pharmacyId&from&to&medId&cursor
 * Permanent ledger search; &format=csv exports Excel-safe CSV. */
import { makeAccountingHandlers } from '../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('movements');
export const onRequestOptions = h.onRequestOptions;
export const onRequestGet = h.onRequest;
