/** POST /api/pharmacy/inventory/count/:countId/approve — owner/manager
 * approves count variance exactly once (stale-count guarded). */
import { makeAccountingHandlers } from '../../../../../_accountingEndpoints.js';
const h = makeAccountingHandlers('count-approve');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequest;
