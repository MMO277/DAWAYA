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
| `commerceOrders/{id}.payment` | `{method, status, reportedAt?, referenceLast?, confirmedAt?, confirmedByRole?, amountConfirmed?}` | order parties (patient / assigned pharmacy / assigned courier). Never carries the account identifier |
| `commerceOrderPayments/{orderId}` | server snapshot of the identifier revealed for that order | nobody from a client (`allow read, write: if false`); trusted endpoint only |

Identifiers are never stored in localStorage, the commerce store cache, the
order document, chat, or the pharmacy-private doc (admin/courier readable —
rules reject identifier fields there too).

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
4. Patient transfers in their own Vodafone Cash / InstaPay app, then taps
   «حوّلت» (`payment-sent`, optional reference — only the last 6
   characters are stored).
5. Pharmacy checks its account and confirms (`payment-confirm`); for
   cash, the assigned courier can confirm at the door. Confirmation is
   idempotent and stamps amount + confirmer role. Direct client writes
   to `order.payment` are denied for patient, pharmacy, courier and
   admin alike — confirmation is server-only.

Legacy orders without a `payment` field are cash-on-delivery. Legacy
pharmacies without `paymentMethods` keep cash only.

## Deploy order (verified only, commerce closed)

1. Deploy `firestore.rules` (new collections + create validation).
2. Merge main Dawaya (endpoints + patient/pharmacy/courier UI).
3. Merge Dawaya Pharmacies (settings + order confirm).

Reversing 1 and 2 fails closed (settings save and transfer-order creation
are refused by the old rules), it does not leak identifiers.

## Tests

- `node --test tests/paymentMethods.test.mjs` — helpers, planners,
  client paths, handler authorization (own patient only for reveal;
  assigned pharmacy/courier only for confirm; admin/owner/other
  pharmacy/other courier denied), rules source guards.
- `tests/firestore-rules-reconciled.test.mjs` — emulator adversarial
  suite incl. payment cases (needs JDK + firebase-tools + emulator;
  run against staging/demo project only, never production).
- Pharmacy repo: `npm test` incl. `tests/paymentMethods.test.ts`.

## Known limits

- Manual confirmation only: Dawaya cannot verify a transfer happened;
  the pharmacy's confirmation is the record. Refunds for returns after
  a confirmed transfer are handled by the pharmacy outside Dawaya
  (amountConfirmed stays as the historical receipt stamp).
- No card gateway, no commission/settlement — by design for now.
