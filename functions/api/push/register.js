/** POST /api/push/register — store this device for the signed-in user
 * (server-only collection). Either an FCM token { token, platform,
 * app?, pharmacyId? } (app:'pharmacy' binds after a server-side
 * membership check) or a standard Web Push subscription
 * { subscription: { endpoint, keys }, platform: 'ios'|'web', app: 'patient' }
 * for iPhone/iPad home-screen apps. */
import { handlePushRegister, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushRegister(context);
