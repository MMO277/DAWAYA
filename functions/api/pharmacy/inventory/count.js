/** POST /api/pharmacy/inventory/count — create a stock-count session
 * (variance only; stock changes only on owner/manager approval). */
import { makeAccountingHandlers } from '../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('count-create');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequest;
