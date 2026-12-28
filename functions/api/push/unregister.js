/** POST /api/push/unregister — drop this device (FCM token or Web Push
 * subscription, same body shapes as /api/push/register). */
import { handlePushUnregister, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushUnregister(context);
