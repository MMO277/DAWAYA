/** POST /api/orders/trust-status {}
 * Own patient: trust level, points, active-order limit, prepay state.
 * Implementation: functions/_trustReviewCore.js */
import { handleTrustStatus, trustOptions } from '../../_trustReviewCore.js';
export const onRequestOptions = trustOptions;
export const onRequestPost = (context) => handleTrustStatus(context);
