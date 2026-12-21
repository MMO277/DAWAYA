# Incident response & rollback drill (tabletop, 2026-12-21)

Commerce stays closed, chat/Rx stay private (owner/admin 403), no paid plan is
activated during an incident without the owner's explicit decision.

## Severity & first 15 minutes
- **SEV1** site down / data exposure suspected / auth bypass: freeze merges,
  note time (Africa/Cairo), preserve evidence (deployment ID, commit SHA,
  screenshots, exact URLs), do not delete logs or rotate secrets blindly.
- **SEV2** one feature broken (OTP, AI, orders API, pharmacy app): freeze
  merges to that area, check uptime workflow + Cloudflare deployments.
- **SEV3** cosmetic/SEO: normal PR flow.

## Decision tree
1. Bad deploy? → Cloudflare Pages rollback to last known-good deployment
   (dashboard → Workers & Pages → project → Deployments → Rollback), verify
   live headers/routes, then open a revert PR immediately (rollback only moves
   the pointer; next merge would redeploy the bad code). Never force-push main.
2. Abuse / credential stuffing / email bombing? → check the free Cloudflare
   rate-limit rule (see OPERATIONS.md), tighten app-level D1 counters for OTP,
   keep OTP fail-closed (503) if provider/signing config is incomplete.
   Do not read chat/Rx contents to investigate; use metadata/counts only.
3. Suspected secret leak? → revoke/rotate that one credential in its console,
   update the Pages env var (name inventory in OPERATIONS.md), redeploy,
   check GitHub secret scanning; never paste secret values into chat/issues.
4. Firestore rules problem? → commerce stays closed; redeploy previous
   versioned rules only with owner authentication, staging + adversarial
   tests first. There is no Firestore data rollback on Spark.
5. Firebase/Cloudflare outage? → post status, do not migrate data under
   pressure; offline app shell/database keep browsing available.

## Alerts (free tier reality)
- Uptime workflow probes every 15 minutes (home, medicine page, privacy,
  pharmacy, linking health) and fails the run on non-200/missing content.
  GitHub cron can be delayed/dropped and notifications depend on the owner's
  GitHub notification settings — enable GitHub mobile notifications for
  workflow failures; there is no paging on the free setup.
- Cloudflare free: enable dashboard notifications for Pages deployment
  failures and zone/SSL events if available on the plan.
- CSP violations land as redacted `csp-violation` Function log lines;
  review weekly until enforcement staging is done.

## Tabletop drill record (2026-12-21)
Walked through, without touching production: (a) bad main deploy → Pages
rollback + revert PR + uptime dispatch; (b) OTP abuse burst → rate-limit rule
+ D1 counters + fail-closed check; (c) leaked env secret → rotate in console,
redeploy, secret-scanning check; (d) pharmacy app broken → Pages rollback
reaches Capacitor shells, native fix needs new APK (signing key unchanged).
Gaps found: no aggregated CSP log review, no Firestore private-data backup on
Spark, no paging — all recorded in OPERATIONS.md / FIRESTORE_EXPORT_RUNBOOK.md.
Next drill: after commerce opens or quarterly, whichever is first; record
date, participants, scenario, time-to-decision, gaps.
