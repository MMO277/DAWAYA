/** POST /api/push/send-test — STAGING ONLY.
 * Fixed generic test text to the caller's own registered devices
 * via FCM; fail-closed 503 without provider config, never fakes a
 * send, never carries chat/Rx/order content. Production: 503.
 * Implementation: functions/_linkingPushCore.js */
import { handlePushSendTest, stagingFeatureOptions } from '../../_linkingPushCore.js';
export const onRequestOptions = stagingFeatureOptions;
export const onRequestPost = (context) => handlePushSendTest(context);
