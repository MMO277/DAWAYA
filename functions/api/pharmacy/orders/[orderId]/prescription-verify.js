/** POST /api/pharmacy/orders/:orderId/prescription-verify { reason }
 * Assigned pharmacy only: stamps that a valid prescription was reviewed
 * for an Rx/controlled order. The trusted accept endpoint refuses such
 * orders until this stamp exists. Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('prescription-verify');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
