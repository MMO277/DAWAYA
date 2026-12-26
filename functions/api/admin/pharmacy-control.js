/** POST /api/admin/pharmacy-control
 * Owner/admin pharmacy follow-up + suspend/reactivate/archive/remove-trial.
 * Aggregate operational numbers only; never chat/Rx/patient content.
 * Implementation: functions/_adminPharmacyControlCore.js */
import {
  handleAdminPharmacyControl, adminPharmacyControlOptions,
} from '../../_adminPharmacyControlCore.js';
export const onRequestOptions = adminPharmacyControlOptions;
export const onRequestPost = (context) => handleAdminPharmacyControl(context);
