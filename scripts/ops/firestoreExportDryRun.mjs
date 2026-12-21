#!/usr/bin/env node
// Firestore export DRY-RUN planner. No network, no credentials, no data.
// Real export is an owner-run action outside this public repo (see
// docs/FIRESTORE_EXPORT_RUNBOOK.md); --execute is refused by design.
if (process.argv.includes('--execute')) {
  console.error('Refused: this script never exports. Follow docs/FIRESTORE_EXPORT_RUNBOOK.md with owner authentication, outside the repo.');
  process.exit(2);
}
const plan = {
  mode: 'dry-run',
  plan_tier: 'Firebase Spark (free) — managed export/PITR require Blaze, not enabled',
  scope_to_plan: ['orders', 'chats/Rx threads (sealed, never browsed)', 'pharmacy registry/inventory', 'users/roles metadata', 'medicine catalogue overrides'],
  excluded: ['secrets/service-account keys', 'chat/Rx contents in any repo/artifact/chat', 'Auth password hashes (not exportable)'],
  owner_steps: [
    'Decide: accept no-backup risk, approve Blaze managed exports, or run owner-local Admin SDK export to encrypted owner storage',
    'Keep service-account file outside every repository; never commit it',
    'Record date/operator/scope/destination/checksum/retention; test restore into staging first',
  ],
  commerce_gate: 'Do not open commerce until the backup decision above is recorded.',
};
console.log(JSON.stringify(plan, null, 2));
console.log('DRY-RUN OK: no network calls, no credentials read, no data exported.');
