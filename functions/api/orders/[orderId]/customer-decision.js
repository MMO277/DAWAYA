/** POST /api/orders/:orderId/customer-decision { decision: 'approve'|'decline' }
 * Patient-own only. Approve deducts alternative lines exactly once;
 * decline restores the deducted available lines exactly once.
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('customer-decision');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
