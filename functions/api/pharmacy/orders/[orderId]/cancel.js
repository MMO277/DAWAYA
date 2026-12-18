/** POST /api/pharmacy/orders/:orderId/cancel { reason }
 * Assigned pharmacy only: cancels an awaiting_customer offer, restores
 * the deducted lines exactly once, status cancelled with
 * rejectionReason/cancelReason visible to the customer.
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('pharmacy-cancel');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
