/** POST /api/pharmacy/orders/:orderId/refund-confirm {}
 * Assigned pharmacy confirms it manually refunded a prepaid transfer.
 * Implementation: functions/_orderFlowCore.js + _fakeOrderPolicy.js */
import { makeOrderFlowHandlers } from '../../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('refund-confirm');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
