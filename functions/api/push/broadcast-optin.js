/** POST /api/push/broadcast-optin { optIn?: boolean } — the signed-in
 * user's own greeting-notification consent (separate from order alerts). */
import { handlePushBroadcastOptIn, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushBroadcastOptIn(context);
