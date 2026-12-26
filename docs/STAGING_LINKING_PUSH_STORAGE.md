# Staging-only: linking, Push, Rx storage (2026-12-26)

**Status: staging only, DO NOT MERGE to production without Mostafa's
explicit approval and before/after screenshots for any visual part.**
Commerce stays closed (`acceptingOrders=false` is untouched by this
track). No billing: free Spark/Cloudflare only, no Blaze, no paid
R2, no paid push provider.

Every server handler requires BOTH `FIREBASE_PROJECT_ID=dawaya-staging-962ea`
AND `DAWAYA_STAGING_FEATURES` containing `linking-push-storage-barcode`;
otherwise it answers `503 FEATURE_NOT_ENABLED` before reading auth or
body. On staging, unauthenticated calls answer `401`.

## 1) Pharmacy-system linking — validated config + mock, never fake-linked

- `POST /api/pharmacy/linking/test-connection` `{pharmacyId}` —
  Firebase ID token, pharmacy owner only (platform admin alone: 403).
  Reads the stored config from `commercePharmacyLinkingPrivate`
  (the URL never comes from the request), validates it SSRF-safe:
  HTTPS only, port 443 only, no embedded credentials/fragment, no
  localhost/private/link-local/metadata hostnames or IP literals
  (incl. `169.254.169.254`, `100.100.100.200`, `fd00:ec2::254`,
  IPv4-mapped IPv6), then DNS-over-HTTPS resolution requiring
  **every** A/AAAA answer (and CNAME target) to be public.
  The pharmacy URL is **never fetched**: Cloudflare Workers cannot
  pin a resolved IP, so a live fetch would keep a DNS-rebinding
  window. Instead the documented health contract
  (`GET /health` → `{ok:true, service:'dawaya-pharmacy-system', version}`)
  runs against a local mock adapter. Best possible result:
  `status:"mock_contract_ok_not_linked", linked:false`.
- `POST /api/pharmacy/linking/inventory-dry-run` — headers
  `X-Dawaya-Pharmacy-Id` + `X-Dawaya-Api-Key` (SHA-256 hash compared
  in constant time against the stored `keyHash`). Validates the
  inventory push contract (≤500 items, medId/barcode, price/qty
  ranges, duplicates) and applies **nothing**
  (`applied:false, status:"dry_run_only_not_applied"`).
- Not built yet (needs a real pharmacy system + decisions): live
  health fetch/webhook dispatch (needs pinned egress or host
  allow-list), inventory apply, order pull, stock deduct/restore
  events, HMAC webhook signing secret (never send the API key to
  the webhook — the pharmacy app's current help text says
  `Authorization: Bearer {apiKey}`; that must change before live).

## 2) Push — registration model + FCM send, fail-closed

- `POST/DELETE /api/push/subscribe` — ID token; registers the
  caller's own device (`{kind:'fcm', token}` or
  `{kind:'webpush', subscription}` with endpoint host restricted
  to known push services) into server-only `pushSubscriptions`
  (Firestore rules: `allow read, write: if false` for everyone,
  admin included). Max 10 devices/user. Tokens/keys are never
  echoed back.
- `POST /api/push/send-test` — fixed generic Arabic test text to
  the caller's own devices only, via FCM HTTP v1 with a
  messaging-scoped token from the staging service account.
  No devices → `409 NO_DEVICES_REGISTERED`. Web-Push-only devices
  without VAPID keys → `503 PUSH_NOT_CONFIGURED`; with keys →
  `503 PUSH_WEBPUSH_SENDER_PENDING` (VAPID + payload-encryption
  sender not implemented yet — never a fake "sent"). Provider
  rejection → `502`. Payloads never carry chat/Rx/order content.
- Client: `pushStaging.ts` (staging-flagged, no UI imports it, no
  permission prompt anywhere). Still needed for real devices:
  generate the Web Push (VAPID) key pair in Firebase Console →
  Project settings → Cloud Messaging → Web configuration (staging
  project), add a service-worker `push` handler, and wire a
  permission UI behind before/after approval.

## 3) Rx file storage — rules ready, bucket step is Mostafa's

- `storage.rules` adds `rx_private/{pharmacyId}/{patientUid}/{file}`:
  read only by that patient + the assigned pharmacy's clinical
  staff (platform admin explicitly not granted), create-only
  (immutable), image jpeg/png/webp, <4MB, `expiresAt` metadata
  within 24h, reads denied after expiry, patient-only delete.
  `firebase.json` now points at `storage.rules`.
- Client: `rxStorageStaging.ts` (staging-flagged, no UI imports
  it) uploads to that path with the metadata contract and returns
  the path only, never a public URL. Outside staging it throws
  `RX_STORAGE_NOT_CONFIGURED` before any network call.
- **Blocker / exact console step (not done here, may require
  billing):** Firebase Storage buckets now require the Blaze plan
  for new buckets in many projects. Do NOT enable billing for this
  track. If/when Mostafa approves: Firebase Console → project
  `dawaya-staging-962ea` → Build → Storage → Get started → choose
  location → then deploy rules only:
  `firebase deploy --only storage --project dawaya-staging-962ea`
  and set `VITE_RX_STORAGE_STAGING=true` on the staging Pages
  build. Until then uploads fail closed and Rx images keep using
  the current Firestore-thread path with 24h retention deletion.
  (Free alternative already discussed: Cloudflare R2 10GB free
  tier with signed URLs — needs Mostafa's decision + a signing
  endpoint; not built here.)

## Staging deploy (only after verifying target)

Staging Pages project is `dawaya-staging`
(https://dawaya-staging.pages.dev). Required env on that project
only: `FIREBASE_PROJECT_ID=dawaya-staging-962ea`,
`DAWAYA_STAGING_FEATURES=linking-push-storage-barcode`, existing
staging `FIREBASE_SERVICE_ACCOUNT_JSON`. Build env:
`VITE_APP_ENV=staging` + staging `VITE_FIREBASE_*` (never the
production project). Verify after deploy: unauthenticated POSTs to
the four endpoints return 401, and commerce remains closed.
