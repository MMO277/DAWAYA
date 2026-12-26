/** GET /api/pharmacy/inventory/alerts?pharmacyId — expired/expiring/reorder. */
import { makeAccountingHandlers } from '../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('alerts');
export const onRequestOptions = h.onRequestOptions;
export const onRequestGet = h.onRequest;
