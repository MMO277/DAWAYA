/** POST /api/rx-threads — trusted prescription-thread creation.
 * Approved pharmacy only; born waiting_pharmacist with one bounded
 * patient message, never a client-set quote. Implementation:
 * functions/_orderCreateCore.js */
import { makeCreateHandlers } from '../_orderCreateCore.js';
const h = makeCreateHandlers('rx');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
