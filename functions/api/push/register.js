/** POST /api/push/register { token, platform } — store this device's FCM
 * token for the signed-in user (server-only collection). */
import { handlePushRegister, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushRegister(context);
