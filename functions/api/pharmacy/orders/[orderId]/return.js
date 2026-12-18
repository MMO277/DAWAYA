/** POST /api/pharmacy/orders/:orderId/return { reason }
 * Assigned pharmacy only: confirms not-received/return, restocks the
 * deducted fulfilled lines exactly once (cumulative delta), status
 * returned with customer-visible returnNote/reason/timestamp.
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('pharmacy-return');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
