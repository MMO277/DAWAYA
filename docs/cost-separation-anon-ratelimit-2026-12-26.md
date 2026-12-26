# Cost-price separation + anonymous-write rate limiting — 2026-12-26

Commerce stays closed (`acceptingOrders=false`), free plans only, no
design/visual change. Chat/Rx privacy is untouched.

## 1. Cost-price separation

- New collection `commercePharmacyCostPrivate/{pharmacyId}`
  `{pharmacyId, costs: {medId: {costPrice?, cost?, netUnitCostEgp?}}, updatedAt}`.
  Rules: `get`/create/update only `isPharmacyManagerOrOwnerStrict`
  (that pharmacy's owner/manager), `list: false`, `delete: false`.
  No platform admin, pharmacist, employee, courier or patient.
- Both apps strip `costPrice`/`cost`/`netUnitCostEgp` from
  `commercePharmacyPrivate.inventories` on every write and write the
  costs to the cost document in the same batch/transaction
  (main ops suite sync + sheet import; pharmacy app sheet apply).
  Owner/manager screens merge costs back for display/reports/decision
  engine; staff sessions never request the cost document (main app
  resolves owner/manager from roles/staff-binding/ownerUid first;
  pharmacy app gates on the `viewCostPrices` permission).
- Server accept/order-flow and both client accept planners strip cost
  keys from replacement inventory entries, so stock movements cannot
  reintroduce them into the shared document.
- Warehouse purchase orders carry net cost, so
  `commerceWarehouseOrders` read/create/update is now that pharmacy's
  owner/manager (strict) or a warehouse role; admin/staff/patient
  reads are denied.
- Device cache: inventories are persisted cost-free and legacy caches
  are stripped on load.

### Migration / scrub of existing documents

1. Deploy rules (staging → production, byte-identical file) and both
   clients. New writes are split from this point.
2. Automatic: the first owner/manager session that opens either app
   for a pharmacy whose shared document still carries legacy cost
   keys moves them to the cost document (existing cost-doc values
   win) and scrubs the shared document in one transaction.
3. Before commerce is ever opened, run a server-side verification
   pass (Admin SDK / Cloud Shell, counts only — never print cost
   values): for every `commercePharmacyPrivate` doc, count entries
   still carrying cost keys; for each, move to
   `commercePharmacyCostPrivate` (cost-doc wins), scrub, recount to
   zero, and confirm per-pharmacy cost-entry counts match the moved
   counts. Staging first with a seeded pharmacy, then production.
   Pharmacies whose manager never opens either app are covered by
   this pass; until it runs, their legacy values remain readable by
   their own pharmacist/employee exactly as before this change
   (no regression, but not yet separated).
4. Role check after scrub: owner/manager read cost OK;
   pharmacist/employee/admin/courier/patient denied; staff inventory
   still readable without cost values.

## 2. Anonymous-write rate limiting

- `surveyResponses`, `assessmentPairs`, `learningAnalytics`:
  client `create, update: if false`; reads stay admin-only.
- Only write path: `POST /api/public-write`
  (`functions/_anonWriteCore.js`), strict schema mirroring the old
  rules, server timestamps, assessment completion still requires the
  per-pair secret (checked server-side, constant-time).
- Per-IP hashed D1 limits (OTP `otp_counters` pattern, HMAC keys, no
  raw IP stored): survey 5/hour/IP, assessment 20/hour/IP,
  analytics 120/hour/IP. Global daily caps fail closed: survey
  2,000/day, assessment 5,000/day, analytics 10,000/day (analytics
  capped first relative to its hourly allowance; total stays under
  the free Firestore daily write quota).
- Fail-closed config: allow-listed project + matching service
  account + `OTP_DB` D1 binding, else 503. Production Pages project
  `dawaya` already has `OTP_DB` + `OTP_SIGNING_SECRET` bound;
  staging `dawaya-staging` does not yet — bind a D1 database as
  `OTP_DB` there (and optionally `OTP_SIGNING_SECRET`) or staging
  public writes fail closed with the existing retry wording.
- Clients: Research survey, assessment start/complete and learning
  analytics call the endpoint; 429 shows the existing retry wording
  (`resFail` / safe-offline skip). No copy or design change.
- App Check is phase 2: needs console provider setup
  (reCAPTCHA for web, Play Integrity for Android) with the owner,
  client SDK init in both apps, monitor mode first, then enforcement.
  Not activated here.

## Deploy order (rules last, commerce closed throughout)

1. Merge clients + endpoint; verify sites 200, unauthenticated order
   POST 401, `/api/public-write` analytics write 200 then burst 429.
2. Deploy this exact `firestore.rules` (based on main incl. PR #65
   discount/retention rules) staging → production with rollback
   exports and sha256 byte-compare, `acceptingOrders=false` checked
   before and after in both projects.
3. Staging role matrix + migration scrub verification, then the
   production scrub pass (step 3 above) before any commerce opening.
