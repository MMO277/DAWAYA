/** POST /api/orders/:orderId/address { phone, address, gps? }
 * Patient-own only, before dispatch; frozen once picked_up.
 * Implementation: functions/_orderFlowCore.js + _fakeOrderPolicy.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('address-edit');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
