/** POST /api/pharmacy/linking/inventory-dry-run — STAGING ONLY.
 * API-key-authenticated contract validation for a future inventory
 * push. Applies nothing; production answers 503.
 * Implementation: functions/_linkingPushCore.js */
import { handleLinkingInventoryDryRun, stagingFeatureOptions } from '../../../_linkingPushCore.js';
export const onRequestOptions = stagingFeatureOptions;
export const onRequestPost = (context) => handleLinkingInventoryDryRun(context);
