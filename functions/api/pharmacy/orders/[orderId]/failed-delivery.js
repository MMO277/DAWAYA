/** POST /api/pharmacy/orders/:orderId/failed-delivery
 * { reasonCode, action: 'retry'|'return', note?, callAttempts?, waitedMinutes? }
 * Assigned pharmacy (decide roles) or assigned courier. Structured
 * reason + evidence; return restocks exactly once.
 * Implementation: functions/_orderFlowCore.js + _fakeOrderPolicy.js */
import { makeOrderFlowHandlers } from '../../../../_orderFlowCore.js';
const h = makeOrderFlowHandlers('failed-delivery');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
