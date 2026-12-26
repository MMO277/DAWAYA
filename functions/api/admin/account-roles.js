/** POST /api/admin/account-roles — lookup/list/assign/suspend/remove
 * account roles by Dawaya short code. Admin/owner only; the real uid
 * never leaves the server. Implementation: functions/_accountRolesCore.js */
import { accountRolesOptions, handleAdminAccountRoles } from '../../_accountRolesCore.js';
export const onRequestOptions = accountRolesOptions;
export const onRequestPost = (context) => handleAdminAccountRoles(context);
