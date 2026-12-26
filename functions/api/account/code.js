/** POST /api/account/code {} — own Dawaya short code (DW-ABCDE-FGHJK).
 * Implementation: functions/_accountRolesCore.js */
import { accountRolesOptions, handleOwnAccountCode } from '../../_accountRolesCore.js';
export const onRequestOptions = accountRolesOptions;
export const onRequestPost = (context) => handleOwnAccountCode(context);
