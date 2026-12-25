/** POST /api/orders/:orderId/cancel { reason? }
 * Patient-own only, by stage: free cancel before preparation
 * (cancelledBy 'patient' + cancelledByUid), cancellation request after
 * preparation/dispatch for the pharmacy to decide.
 * Implementation: functions/_orderFlowCore.js + _fakeOrderPolicy.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('patient-cancel');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
