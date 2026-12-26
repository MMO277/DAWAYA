/** POST /api/pharmacy/inventory/count/:countId/reject — owner/manager
 * rejects count variance with a reason; stock unchanged. */
import { makeAccountingHandlers } from '../../../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('count-reject');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequest;
