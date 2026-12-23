/** POST /api/passport/:uid/set-pin — patient sets PIN (stored as salted hash).
 * Implementation: functions/_passportCore.js */
import { makePassportHandlers } from '../../../_passportCore.js';
const h = makePassportHandlers('set-pin');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
