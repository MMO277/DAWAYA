# Firestore export plan / runbook (Spark, no owner code in repo)

## Facts
- Firebase is on the free Spark plan. Managed Firestore export/import to
  Cloud Storage and PITR/backups require Blaze; they are **not** enabled and
  must not be enabled without the owner's explicit billing decision.
- Private data (orders, chat, Rx threads) must never be exported into this
  public repository, a GitHub artifact, or chat. Owner/admin must not read
  chat/Rx contents — an export for disaster recovery is sealed/encrypted
  storage, not browsing.
- Therefore there is currently **no automated private-data backup**. The
  weekly backup workflow covers only allowlisted public config/rules/docs.

## Safe options, in order
1. **Before commerce opens (owner decision):** either accept the risk in
   writing, or approve Blaze + scheduled managed exports to a private GCS
   bucket with retention + a tested import into a staging project.
2. **Owner-run manual export (Spark-compatible):** the owner, on their own
   machine, runs an Admin SDK script with their own service-account file kept
   outside any repo, writing encrypted output to owner-controlled storage.
   `scripts/ops/firestoreExportDryRun.mjs` is the dry-run/planning half: it
   prints the plan and refuses any real export. The real exporter is
   deliberately not committed with credentials or collection contents.
3. **Schema discipline meanwhile:** backward-compatible changes only; no
   destructive migration without a prior owner-approved manual export.

## Dry-run
`node scripts/ops/firestoreExportDryRun.mjs` — prints collections to plan
for, required owner steps, and exits 0 without network or credentials.
`--execute` is refused by design in this script.

## Restore expectations
- Managed import (Blaze) restores into a chosen project/database; test on
  staging first, never overwrite production as a first attempt.
- Manual JSON export restore needs a matching importer + index/rules deploy;
  Auth users, Storage files and D1 counters restore separately or not at all.
- Record every export: date, operator, scope, destination, encryption,
  checksum, retention/deletion date. Never record secret values.
