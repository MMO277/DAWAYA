/** POST /api/orders/:orderId/dispute-delivery { note }
 * Patient-own only: holds failed-delivery points pending manual review.
 * Implementation: functions/_orderFlowCore.js + _fakeOrderPolicy.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('dispute-delivery');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
