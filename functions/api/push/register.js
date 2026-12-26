/** POST /api/push/register { token, platform, app?, pharmacyId? } — store this device's FCM
 * token for the signed-in user (server-only collection). app:'pharmacy'
 * binds the device to that pharmacy after a server-side membership check. */
import { handlePushRegister, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushRegister(context);
