/** POST /api/orders/:orderId/payment-instructions — manual payment flow (no gateway).
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('payment-instructions');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
