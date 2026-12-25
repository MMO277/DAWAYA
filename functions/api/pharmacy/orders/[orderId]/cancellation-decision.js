/** POST /api/pharmacy/orders/:orderId/cancellation-decision { decision, reason? }
 * Assigned pharmacy decides a post-preparation cancellation request.
 * Implementation: functions/_orderFlowCore.js + _fakeOrderPolicy.js */
import { makeOrderFlowHandlers } from '../../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('cancellation-decision');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
