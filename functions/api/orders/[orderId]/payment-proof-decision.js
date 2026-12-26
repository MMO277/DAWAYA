/** POST /api/orders/:orderId/payment-proof-decision — assigned pharmacy
 * owner/manager rejects the transfer proof screenshot or asks for a
 * clearer one, with a reason. Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('payment-proof-decision');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
