/**
 * Stock restorations are server-owned now (2026-12-18 order flows):
 * customer decline and pharmacy cancel restore through their trusted
 * endpoints, courier-recorded returns restock through /api/orders/:id/courier-return,
 * and the pharmacy return endpoint confirms/restocks exactly once — all
 * stamped atomically with the inventory write by the service account.
 *
 * The old on-open client hook restored inventory locally and stamped the
 * order from the pharmacy client. The updated Firestore rules deny
 * direct client writes to those stamps, so keeping the hook would risk
 * restoring inventory without its stamp and double-restoring against
 * the server endpoints. It is therefore a deliberate no-op; legacy
 * unstamped orders are healed by re-calling the matching endpoint
 * (duplicate decline/cancel/return restores once under the stamp).
 */
export function usePharmacyStockCatchUp(_pharmacyId: string): void {
  // Intentionally empty — see header. Do not re-add a client-side
  // restoration writer; exactly-once stock movement is the endpoints' job.
}
