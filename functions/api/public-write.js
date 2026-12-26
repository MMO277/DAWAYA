/**
 * Cloudflare Pages Function: POST /api/public-write
 * The only write path for surveyResponses / assessmentPairs /
 * learningAnalytics (client creates are denied in firestore.rules).
 * Per-IP hashed D1 rate limits + global daily caps; see
 * ../_anonWriteCore.js.
 */
import { corsHeaders, json } from '../_otpCore.js';
import { handleAnonWrite } from '../_anonWriteCore.js';

export async function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: corsHeaders(context.request, 'POST, OPTIONS') });
}
export async function onRequestGet(context) {
  return json(corsHeaders(context.request, 'POST, OPTIONS'), 405,
    { ok: false, error: 'METHOD_NOT_ALLOWED' }, { Allow: 'POST, OPTIONS' });
}
export async function onRequestPost(context) {
  return handleAnonWrite(context);
}
