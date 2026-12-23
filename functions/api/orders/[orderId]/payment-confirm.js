/** POST /api/orders/:orderId/payment-confirm — manual payment flow (no gateway).
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('payment-confirm');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
