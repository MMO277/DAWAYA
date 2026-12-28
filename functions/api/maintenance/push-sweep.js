/** POST /api/maintenance/push-sweep — 5-minute deduped backstop for
 * order-status/chat pushes plus due medicine-time reminders
 * (maintenance secret, counts only). */
import { handlePushSweep } from '../../_pushCore.js';
export const onRequestPost = (context) => handlePushSweep(context);
