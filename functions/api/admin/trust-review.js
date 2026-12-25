/** POST /api/admin/trust-review { patientUid, decision, orderId?, note? }
 * Platform admin/owner only, after manual review. Suspension is
 * manual-only. Never reads chat/Rx/contact content.
 * Implementation: functions/_trustReviewCore.js */
import { handleTrustReview, trustOptions } from '../../_trustReviewCore.js';
export const onRequestOptions = trustOptions;
export const onRequestPost = (context) => handleTrustReview(context);
