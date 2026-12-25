/** POST /api/orders/:orderId/delivery-progress { stage }
 * stage: picked_up -> arrived -> delivered. Assigned courier or
 * pharmacy progress roles only; stamps deliveryStage, stage
 * timestamps and timeline on the one order doc every screen reads.
 * Repeating a reached stage is already/noop.
 * Implementation: functions/_orderFlowCore.js */
import { makeOrderFlowHandlers } from '../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('delivery-progress');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
