/** POST/DELETE /api/push/subscribe — STAGING ONLY.
 * Registers/removes the caller's own push device (FCM token or Web
 * Push subscription) in the server-only pushSubscriptions
 * collection. Production answers 503.
 * Implementation: functions/_linkingPushCore.js */
import { handlePushSubscribe, stagingFeatureOptions } from '../../_linkingPushCore.js';
export const onRequestOptions = stagingFeatureOptions;
export const onRequestPost = (context) => handlePushSubscribe(context);
export const onRequestDelete = (context) => handlePushSubscribe(context);
