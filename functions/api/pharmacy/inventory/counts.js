/** GET /api/pharmacy/inventory/counts?pharmacyId&status — count sessions. */
import { makeAccountingHandlers } from '../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('counts');
export const onRequestOptions = h.onRequestOptions;
export const onRequestGet = h.onRequest;
