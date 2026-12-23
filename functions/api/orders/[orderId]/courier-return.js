/** POST /api/orders/:orderId/courier-return { reason, lines:[{index,returnedQty}] }
 * Assigned courier only (courier role + assignment): records a partial
 * or full return at the door and restocks the actually-dispensed
 * (possibly alternative) medicine exactly once, atomically with the
 * status/collectedCash update. Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('courier-return');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
