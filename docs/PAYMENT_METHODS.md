# Manual payment methods — cash, Vodafone Cash, InstaPay

No payment gateway and Dawaya never charges anyone. The patient transfers
directly to the pharmacy's own account; the assigned pharmacy (or the
assigned courier, for cash) confirms receipt. Commerce stays closed until
Mostafa deliberately activates it; nothing here opens ordering by itself
(`commerceConfig/global.salesSettings.acceptingOrders` still gates every
order in Firestore rules).

## Data model and privacy

| Where | What | Who can read |
|---|---|---|
| `commercePharmacies/{id}.paymentMethods` | `{cash, vodafone_cash, instapay}` on/off flags only | signed-in users (no identifiers, ever — rules reject identifier fields on this doc) |
| `commercePharmacyPaymentPrivate/{id}` | `vodafoneCashNumber`, `instapayId`, `accountName` | pharmacy owner/manager only (a pharmacist/employee cannot re-point transfers). Not public, not platform admin/owner alone, not couriers, not patients |
| `commerceOrders/{id}.payment` | `{method, status, reportedAt?, referenceLast?, confirmedAt?, confirmedByRole?, amountConfirmed?, prepayRequired?, proofStatus?, proofSubmittedAt?, proofDecisionReason?, proofDecidedAt?}` | order parties (patient / assigned pharmacy / assigned courier). Never carries the account identifier or the proof image |
| `commerceOrderPayments/{orderId}` | server snapshot of the identifier revealed for that order | nobody from a client (`allow read, write: if false`); trusted endpoint only |
| `commerceOrderPaymentProofs/{orderId}` | `{orderId, pharmacyId, patientUid, method, amountDue, referenceLast?, imageDataUrl?, status, submittedAt, updatedAt, decisionReason?, decidedAt?, decidedByRole?, confirmedAt?, expiresAt?, imagePurgedAt?}` — the patient's transfer screenshot | `get` only: the order's own patient, or the assigned pharmacy's owner/manager (strict). No list, no client write — upload, decision, confirm and purge are server-only. A pharmacist/employee/courier/platform admin/other patient/other pharmacy is denied |

Identifiers are never stored in localStorage, the commerce store cache, the
order document, chat, or the pharmacy-private doc (admin/courier readable —
rules reject identifier fields there too). The proof screenshot likewise
lives only in the proof document and in memory on the uploading/reviewing
screen — never localStorage, the offline cache, the order document or chat.

## Flow

1. Pharmacy enables methods in settings (main pharmacy portal or Dawaya
   Pharmacies app → الحساب). Save writes identifiers to the private doc
   first, then publishes flags, so a method never appears enabled before
   its account exists.
2. Patient picks a method at checkout — only methods that pharmacy
   enabled (platform cash switch still kills cash platform-wide; transfer
   methods are unaffected). Firestore rules validate the choice at order
   creation: method enabled by that pharmacy, initial status only, and a
   transfer method additionally requires a valid identifier on file.
3. The identifier is **not** shown at checkout. After the pharmacy accepts
   (final total fixed), the patient taps «إظهار بيانات التحويل» in the
   order; `POST /api/orders/:id/payment-instructions` verifies the caller
   is the order's own patient and returns identifier + account name +
   final amount, snapshotting the identifier per order so a later
   settings change cannot re-point a payment in flight.
4. Patient transfers in their own Vodafone Cash / InstaPay app, then
   uploads a **mandatory screenshot** of the transfer and taps
   «حوّلت — ابعت إثبات التحويل» (`payment-sent`, optional reference —
   only the last 6 characters are stored). The client compresses the
   image to a JPEG data URL of at most 350k characters; the server
   hard-caps at 400k and validates the JPEG markers after decoding.
   Only this endpoint accepts a larger body (~450k); every other
   order-flow body stays at 4096 bytes. The order patch and the proof
   document commit atomically under updateTime/exists preconditions.
   A duplicate tap while the proof is under review is a no-op — the
   screenshot is never silently replaced.
5. The assigned pharmacy's **owner/manager** reviews the screenshot
   (main pharmacy portal or Dawaya Pharmacies app) and either confirms
   receipt (`payment-confirm` — a transfer can only be confirmed
   against a submitted proof, otherwise 409), or rejects it / asks for
   a clearer image with a reason (`payment-proof-decision`). Reject /
   needs-clearer deletes the image in the same atomic commit, stamps
   `proof_rejected` / `proof_needs_clearer` + the reason on the order,
   and the patient is notified and can re-upload (re-showing the
   transfer instructions is optional — re-upload never forces a new
   identifier reveal). For cash, the assigned courier can still
   confirm at the door, unchanged. Confirmation is idempotent and
   stamps amount + confirmer role. Direct client writes to
   `order.payment` are denied for patient, pharmacy, courier and admin
   alike — confirmation is server-only.
6. **Dispatch gate:** no transfer order (Vodafone Cash / InstaPay)
   moves `ready`/`partial_ready` → `picked_up`/`delivered` until
   receipt is confirmed — enforced in the server delivery-progress
   planner and in Firestore rules (`transferDispatchOk`, which keeps
   the stricter `prepayRequired` semantics). Cash is unaffected, and
   `picked_up` → `delivered` stays allowed.
7. **Retention:** a confirmed screenshot is deleted 24h after
   settlement (`expiresAt = confirmedAt + 24h`; the hourly retention
   cleanup purges `imageDataUrl` + `expiresAt` and stamps
   `imagePurgedAt`, keeping the metadata and the order's payment
   record; the response count is `purgedPaymentProofImages`).
   Submitted proofs are never purged by retention, and rejected /
   needs-clearer images are already gone at decision time.
8. **Push** is generic and privacy-safe: pharmacy owner/manager
   devices when a proof is submitted (no patient/amount/image), the
   patient when it is rejected / needs a clearer image / confirmed
   (the reason itself never appears on a lock screen). Dedupe keys
   carry the event time, so a re-upload after rejection notifies
   again. Push is best-effort and never fails the payment action.

Legacy orders without a `payment` field are cash-on-delivery. Legacy
pharmacies without `paymentMethods` keep cash only.

## Deploy order (verified only, commerce closed)

Nothing in this feature opens commerce: `acceptingOrders` stays
`false` and no billing is activated. Before/after pictures are shown
to Mostafa first; only after his shape approval:

1. Deploy `firestore.rules` to **staging**, run the emulator/rules
   tests there, then deploy the same rules to production
   (`commerceOrderPaymentProofs` + `transferDispatchOk`).
2. Merge/publish main Dawaya (endpoints + patient/pharmacy/courier UI).
3. Merge/publish Dawaya Pharmacies (proof review + decision UI).

Reversing 1 and 2 fails closed (the old rules deny the proof document
and the dispatch gate simply does not exist yet), it does not leak
identifiers or screenshots. Deploying rules before the endpoints also
means an old client can no longer dispatch an unconfirmed transfer
order — that is the intended fail-closed behaviour.

## Tests

- `node --test tests/paymentMethods.test.mjs` — helpers, planners,
  client paths, handler authorization (own patient only for reveal and
  proof upload; assigned pharmacy owner/manager only for confirm and
  proof decision; pharmacist/employee/admin/owner/courier/other
  pharmacy denied), mandatory/invalid/oversize/non-JPEG proof,
  re-upload after rejection, no replace while submitted, confirm
  requires proof, reject/needs-clearer deletes the image atomically,
  dispatch gate, rules source guards.
- `node --test tests/retention20261225.test.mjs` — proof image purge
  only after the 24h post-settlement expiry, endpoint counts.
- `tests/firestore-rules-reconciled.test.mjs` — emulator adversarial
  suite incl. payment cases (needs JDK + firebase-tools + emulator;
  run against staging/demo project only, never production).
- Pharmacy repo: `npm test` incl. `tests/paymentMethods.test.ts`.

## Known limits

- Manual confirmation only: Dawaya cannot verify a transfer happened;
  the pharmacy's confirmation against the screenshot (and its own
  account) is the record. Refunds for returns after a confirmed
  transfer are handled by the pharmacy outside Dawaya
  (amountConfirmed stays as the historical receipt stamp).
- A legacy `transfer_reported` order with no proof document cannot be
  confirmed until the patient uploads a screenshot (the upload is
  accepted from that state), and cannot dispatch meanwhile.
- Pharmacy proof push reaches owner/manager devices bound through
  `roles/{uid}` / pharmacy `ownerUid`; a manager bound only through the
  verified-email staff binding still sees the proof in the app but may
  not get the push (same audience limit as new-order push).
- No card gateway, no commission/settlement — by design for now.
