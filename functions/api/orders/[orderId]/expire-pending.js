/** POST /api/orders/:orderId/expire-pending {}
 * Own patient or assigned pharmacy: lazy expiry after the pharmacy
 * response window. No points, no fee.
 * Implementation: functions/_orderFlowCore.js + _fakeOrderPolicy.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('expire-pending');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
