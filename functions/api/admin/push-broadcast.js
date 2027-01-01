/** POST /api/admin/push-broadcast — owner/admin occasion greeting
 * (Eid/Ramadan) to explicitly opted-in users only. preview/test/send. */
import { handlePushBroadcast, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushBroadcast(context);
