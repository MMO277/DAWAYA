/** POST /api/pharmacy/team — «فريق العمل»: the pharmacy owner lists,
 * looks up by Dawaya short code, assigns, suspends and removes team
 * members of their own pharmacy only. Owner-only; the pharmacy is
 * derived server-side. Implementation: functions/_accountRolesCore.js */
import { accountRolesOptions, handlePharmacyTeam } from '../../_accountRolesCore.js';
export const onRequestOptions = accountRolesOptions;
export const onRequestPost = (context) => handlePharmacyTeam(context);
