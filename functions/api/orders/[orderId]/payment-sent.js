/** POST /api/orders/:orderId/payment-sent — manual payment flow (no gateway).
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('payment-sent');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
