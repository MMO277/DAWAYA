/** POST /api/push/notify { kind, orderId|threadId } — participant-verified
 * push trigger; recipient/copy are derived server-side from stored state. */
import { handlePushNotify, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushNotify(context);
