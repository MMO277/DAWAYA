/** POST /api/passport/:uid/view — server-side PIN verification, then profile.
 * Implementation: functions/_passportCore.js */
import { makePassportHandlers } from '../../../_passportCore.js';
const h = makePassportHandlers('view');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
