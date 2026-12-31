/**
 * POST /api/auth/password-reset { email }
 * Forgot-password link, only for emails registered with a password.
 * Unregistered email -> 404 EMAIL_NOT_REGISTERED (owner decision
 * 2026-12-31). See functions/_passwordResetCore.js.
 */
import { handlePasswordReset, passwordResetOptions } from '../../_passwordResetCore.js';

export const onRequestOptions = passwordResetOptions;
export const onRequestPost = (context) => handlePasswordReset(context);
