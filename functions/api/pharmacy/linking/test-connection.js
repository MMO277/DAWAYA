/** POST /api/pharmacy/linking/test-connection — STAGING ONLY.
 * Validates the pharmacy owner's stored linking config (SSRF-safe
 * URL + public DNS) and runs the health contract against a mock
 * adapter. Never reports a real link; production answers 503.
 * Implementation: functions/_linkingPushCore.js */
import { handleLinkingTestConnection, stagingFeatureOptions } from '../../../_linkingPushCore.js';
export const onRequestOptions = stagingFeatureOptions;
export const onRequestPost = (context) => handleLinkingTestConnection(context);
