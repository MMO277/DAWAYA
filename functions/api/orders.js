/** POST /api/orders — trusted order creation (only creation path).
 * Validates catalogue medicines, quantities, approved pharmacy, promo
 * discount and payment method server-side; flags Rx/controlled lines.
 * Implementation: functions/_orderCreateCore.js */
import { makeCreateHandlers } from '../_orderCreateCore.js';
const h = makeCreateHandlers('order');
export const onRequestOptions = h.onRequestOptions;
export const onRequestPost = h.onRequestPost;
