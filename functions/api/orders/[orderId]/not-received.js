/** POST /api/orders/:orderId/not-received { reason }
 * Patient-own only: records returnRequest{by:'customer',state:'pending'}
 * on ready/partial_ready/picked_up/delivered orders. No stock change.
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('not-received');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
