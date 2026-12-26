/** GET /api/pharmacy/reports/sales?pharmacyId&from&to — server daily
 * sales buckets (no client-side order scanning). Owner/manager only. */
import { makeAccountingHandlers } from '../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('sales');
export const onRequestOptions = h.onRequestOptions;
export const onRequestGet = h.onRequest;
