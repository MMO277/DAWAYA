/** POST /api/push/reminders { timeZone } — rebuild the signed-in user's
 * server-only medicine-time reminder index from their stored schedules
 * (due epochs only, no medicine names). No-op without a web-push device. */
import { handlePushReminderSync, pushOptions } from '../../_pushCore.js';
export const onRequestOptions = pushOptions;
export const onRequestPost = (context) => handlePushReminderSync(context);
