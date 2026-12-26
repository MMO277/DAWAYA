/** POST /api/push/unregister { token, platform, app?, pharmacyId? } — drop this device token. */
import { handlePushUnregister, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushUnregister(context);
