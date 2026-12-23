# Dawaya operations: backup, rollback, incident notes

Production is Cloudflare Pages (`dawaya.online` and `dawaya-pharmacy.pages.dev`), not GitHub Pages. GitHub is source control and CI.

## Change gate
- Changes land by pull request. Required checks should be `verify` and `dependency-review`; promote `audit` and CodeQL to required after existing findings are triaged.
- CI is a gate only when branch protection requires it before merge. A push-triggered CI run after merge is an alarm, because Cloudflare may deploy in parallel.
- Never add secrets to CI. Workflows run read-only except CodeQL security-event upload.

## Uptime
`.github/workflows/uptime.yml` probes the home page, one medicine page, privacy page, pharmacy app, and linking health endpoint every 15 minutes with content checks. It is detection only: GitHub cron can be delayed/dropped and scheduled workflows can be disabled after long repository inactivity. Do not auto-rollback from a failed probe.

## Backup
`.github/workflows/backup.yml` weekly packs only allowlisted public config/rules/docs from the repository into a 90-day GitHub artifact. It deliberately contains no `.env*`, service-account JSON, signing keys, `google-services.json`, Firestore data, chats, prescriptions, or orders.

Important limits:
- Repository rules may differ from live Firebase rules until the owner-authenticated rules deploy gate passes.
- Firestore private data has no automated backup on the free Spark plan. Do not put a Firebase service-account key in a public repository workflow. Revisit owner-authenticated export or Blaze/PITR before real commerce.
- A GitHub artifact is not durable off-platform backup. Monthly: download the latest artifact and mirror-clone both repositories to owner-controlled storage.
- Cloudflare/Firebase console-only settings and secret values are not backed up. Keep an inventory of binding/secret names only, never values, in owner records.

## Rollback: Cloudflare Pages first
1. Cloudflare dashboard -> Workers & Pages -> project -> Deployments -> last known-good production deployment -> Rollback to this deployment.
2. Verify the live site and manually dispatch the Uptime workflow.
3. Immediately open a PR reverting the bad commit(s). A Pages rollback only moves the production pointer; the next merge can redeploy bad code. Never force-push or reset `main`.
4. Record date, commit SHA, Cloudflare deployment ID, and known-good confirmation after risky deploys. Tag known-good commits before risky merges.

Deployment retention is finite, so Git history is the long-term archive.

## Rollback: pharmacy app and Firebase
- Pharmacy web rollback through Pages reaches installed Capacitor shells that load the latest web build. Native rollback requires reinstalling a previous APK. A release-signing key change forces reinstall and must be planned, not done during an incident.
- Firebase rules rollback means redeploying the previous versioned rules with owner authentication, staging and adversarial tests first, then production. Commerce stays closed until the reconciled-rules gate passes.
- There is no Firestore data rollback on Spark. Schema/data changes must be backward-compatible; destructive migrations need an owner-approved manual export first.
- Auth users, Storage files, D1 counters, Worker bindings/secrets, and Cloudflare settings roll back separately or not at all. A Pages rollback does not touch them.

## Account protection checklist (owner)
- Enable 2FA/passkeys on Google, GitHub, and Cloudflare.
- Review GitHub tokens/apps and Cloudflare API tokens; prefer narrow, short-lived credentials.
- Keep the Android release keystore and passwords outside repositories, with an owner-controlled backup.
- Search Console validation/indexing requests remain owner-console actions.

## Rate limiting (free Cloudflare rule)
Zone `dawaya.online` is on the Free plan: exactly **1** rate-limiting rule,
10s counting/mitigation. The rule `dawaya-sensitive-api-burst` blocks an IP
(+colo) after 30 POSTs in 10s to `/api/auth/*`, `/api/ai/*`, `/api/orders/*`,
`/api/pharmacy/*` or `/api/stock-return`, for 10s. It is a burst shield only:
OTP keeps its stricter app-level D1 counters and fail-closed behaviour, and
normal pharmacy/patient traffic is far below the threshold. `/api/csp-report`
is deliberately excluded so violation reports are not dropped. Verify in
Cloudflare dashboard → dawaya.online → Security → WAF → Rate limiting rules.
Note: `dawaya-pharmacy.pages.dev` is a Pages hostname, not the zone, so zone
rules do not cover it; its protection is Firebase rules + trusted endpoints.

## CSP
Enforced vs report-only split and the evidence required before enforcing
more directives: `docs/CSP_ENFORCEMENT_DECISION.md`. Review redacted
`csp-violation` Function log lines weekly.

## Backup/restore drill
`bash scripts/ops/backupRestoreDrill.sh [ref]` packs allowlisted public
config/docs + live headers/robots, restores to a temp dir and hash-verifies
every file. Run it after backup-workflow changes and quarterly; record the
date and file count here. Firestore private data: `docs/FIRESTORE_EXPORT_RUNBOOK.md`
(no automated backup on Spark; commerce gate).

## Incident response
Severity, decision tree, free-tier alert reality and tabletop record:
`docs/INCIDENT_RESPONSE.md`.
Drill record: 2026-12-21, ref `main` (pre-merge, 3 new docs skipped with
warnings), 9 files restored to temp and SHA256-verified, archive sha256
`25fee3cc87039e99baab7b1ba48de936da28a170c3d3f0960faa8c383817d3c3`.
Rate-limit verification 2026-12-21: rule created via API and read back
enabled (30/10s, block 10s). A 40-request parallel burst from the agent
environment did not trigger 429 because that egress rotates IP+colo per
request (`/cdn-cgi/trace` showed a different ip/colo each time), so per-IP
counting could not be exercised from there; re-verify from a fixed IP.

## Legacy deployments inventory (2026-12-23 audit)
- `dawaya.online` is canonical (Cloudflare Pages). `dawaya.pages.dev` app
  routes 301 to it via `functions/_middleware.js`, but `/` is a static asset
  outside `_routes.json`, so the old hostname root still answers 200 with the
  same shell. Closing that last duplicate needs either adding `/` to
  `_routes.json` (Function invocation on every home hit; measure quota/LCP
  first) or a Cloudflare redirect rule for the old hostname (owner console).
  API and non-GET requests on the old hostname must keep working for the
  installed app.
- GitHub Pages (`mmo277.github.io/DAWAYA/`) is still load-bearing: installed
  APKs load it as their live OTA URL (`LIVE_OTA_URL` in
  `.github/workflows/build-apk.yml`). Do not disable Pages until a release
  that loads `dawaya.online` is built, published and adopted; only then
  remove `mmo277.github.io` from `allowNavigation` and the OTP origin list.
- `dawaya-design.pages.dev` is a second Cloudflare Pages project connected
  to this same repository (it builds previews and production alongside the
  `dawaya` project, verified by its check runs on PR #33), so it serves a
  duplicate copy under a second hostname. It cannot be closed from the repo:
  owner action in Cloudflare is to delete/pause that project or disconnect
  it from GitHub, after confirming nothing links to it.
- Stale hashed chunks under `public/assets/` were removed from the repo
  2026-12-23 (139 files); `.gitignore` already forbids recommitting them and
  the Vite plugin strips non-emitted assets from `dist/` as a second guard.
