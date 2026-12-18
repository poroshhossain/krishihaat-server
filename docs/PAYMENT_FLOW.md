# KrishiHaat Server — SSLCommerz Payment Lifecycle

> **Status:** Implemented with the SSLCommerz **sandbox** client. Callback URLs point to this Express server (`.env.example`).
> Resolved: A6 (deduct only on validated payment), A7 (replica set), A8 (payment records created by callbacks only), A9 (one payment per `tranId`), A10 (refund_pending = **manual refund required** — no refund is issued by the API), A15 (callbacks POST to server endpoints).

**Implementation files:** `payment.model.ts`, `payment.validation.ts`, `sslcommerz.client.ts`, `payment.service.ts`, `payment.controller.ts`, `payment.route.ts`.

**Environment:** `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_SANDBOX=true`, `SSLCOMMERZ_BASE_URL`, `SSLCOMMERZ_SUCCESS_URL`, `SSLCOMMERZ_FAIL_URL`, `SSLCOMMERZ_CANCEL_URL`, `SSLCOMMERZ_IPN_URL`. No credentials in source.

## 1. Facts confirmed from SSLCommerz v4 documentation

| Operation                          | Sandbox endpoint                                                                                                              | Notes                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Create session                     | `POST https://sandbox.sslcommerz.com/gwprocess/v4/api.php`                                                                    | Returns `GatewayPageURL`, `sessionkey`, `status`                                 |
| Validate transaction               | `GET https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php?val_id=…&store_id=…&store_passwd=…&v=1&format=json` | `status`: `VALID` (first call), `VALIDATED` (repeat call), `INVALID_TRANSACTION` |
| Transaction query (reconciliation) | `GET https://sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php?tran_id=…`                                 | Lists attempts/status when callbacks are lost                                    |
| IPN integrity                      | `verify_sign` + `verify_key` posted by gateway                                                                                | Must recompute hash before trusting fields                                       |

- Live validation host is `https://securepay.sslcommerz.com` (live base host: `https://securepay.sslcommerz.com`).
- **Config correction needed:** Phase 1 `.env.example` uses `https://secure.sslcommerz.com` for the live default. It should be `https://securepay.sslcommerz.com`. Not changed in this documentation-only phase.
- Callback data alone is never proof of payment: the server must call the validation API itself.
- `card_type`, `val_id`, `amount`, `currency`, `tran_id`, `risk_level`/`risk_title` are returned by validation.

## 2. Lifecycle (implemented)

```
1. User creates order  -> POST /api/orders
   Server: snapshot batch, compute totalAmount, generate unique tranId,
           order.status=pending, paymentStatus=unpaid. NO stock change (BR-06).

2. Client calls POST /api/payments/initiate { orderId }
   Server: ownership check, re-read order/batch, re-verify price + availability,
           call SSLCommerz Create Session, return { GatewayPageURL, sessionkey, tranId }.

3. Client redirects browser to GatewayPageURL; user pays on SSLCommerz.

4. SSLCommerz -> POST /api/payments/ipn (server-to-server)
   Browser -> POST /api/payments/success | fail | cancel

5. Success callback: the server calls the Validation API with `val_id`, accepts only
   `VALID`/`VALIDATED`, compares `tran_id`, amount and BDT currency against the order,
   then runs the idempotent fulfillment handler in a MongoDB transaction.
   (IPN uses the same handler; the Validation API — not the callback body — is authoritative.)

6. Outcomes:
   - stock available -> payment `VALID`, order confirmed/paid, atomic `$inc` stock deduction;
   - stock unavailable -> payment `VALID` is kept, order cancelled/`refund_pending`,
     response states "Refund pending — manual refund action is required";
   - fail/cancel -> payment `FAILED`/`CANCELLED`, order failed, no stock change.
```

## 3. Idempotency design

Three independent guards make repeated IPN + redirect + manual retries safe:

1. **Unique index** `payments.tranId` (and `orders.tranId`) — one payment record per transaction.
2. **Conditional order update** — fulfillment only proceeds if `Order.findOneAndUpdate({ _id, paymentStatus: "unpaid" }, { $set: { paymentStatus: "paid", status: "confirmed" } }, { session, new: true })` returns a document. If it returns `null`, the order was already fulfilled → return the existing result without touching stock.
3. **Validation API status** — `VALIDATED` means we (or the gateway) already validated this `val_id`; combined with (1) and (2) it is a no-op, not a second fulfillment.

Additional rules:

- The callback handler must be safe to call concurrently (two requests at once). The unique index plus conditional updates serialize the outcome; a duplicate-key error is treated as "already processed", not a 500.
- `valId` is stored only for valid payments.
- Failed/cancelled callbacks must not be able to flip an already-paid order back to unpaid.

## 4. Atomic stock deduction (pseudocode — design only)

```ts
await mongoose.connection.transaction(async (session) => {
  // 1. Re-read order under the transaction; only unpaid orders can be fulfilled.
  const order = await Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: "unpaid" },
    { $set: { paymentStatus: "paid", status: "confirmed" } },
    { session, new: true },
  );
  if (!order) return { status: "already_processed" };

  // 2. Compare-and-set stock: fails if sold out or batch closed.
  const batch = await Batch.findOneAndUpdate(
    {
      _id: order.batchId,
      status: "open",
      availableKg: { $gte: order.quantityKg },
    },
    { $inc: { availableKg: -order.quantityKg } },
    { session, new: true },
  );
  if (!batch) throw new ConflictError("Insufficient stock or batch closed");

  // 3. Create the immutable payment record (unique tranId is the backstop).
  await Payment.create(
    [
      {
        orderId: order._id,
        batchId: batch._id,
        tranId: order.tranId,
        valId: validated.val_id,
        amount: order.totalAmount,
        currency: "BDT",
        status: "VALID",
        cardType: validated.card_type,
        buyerEmail: order.buyerEmail,
        operatorEmail: order.operatorEmail,
        cropName: order.cropName,
      },
    ],
    { session },
  );
});
```

If any step throws, the transaction aborts: the order is not marked paid, stock is unchanged, and no payment record persists. On `ConflictError` after the gateway has charged the customer, a **refund/compensation flow is required** (A10) — this is the central unresolved business risk of "deduct only on validated payment" (A6).

**Requirement (A7):** multi-document transactions require MongoDB replica set or Atlas. Local standalone `mongod` cannot execute this path; local development must run a single-node replica set.

## 5. Alternative strategies (decision A6)

| Strategy                                              | Pros                               | Cons                                                                                |
| ----------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| Deduct only on validated payment — **CONFIRMED (A6)** | Simple; no abandoned-order cleanup | Multiple users can order the last kg; charged orders may fail stock check → refunds |
| Reserve stock at order creation with TTL expiry       | No oversell at checkout            | Adds a reservation field/TTL (beyond documented schema); needs release job          |
| Reserve at payment initiation, confirm on validation  | Short reservation window           | Still needs reservation field and cleanup                                           |

Confirmed approach: keep the documented rule with a validation-time availability recheck. The remaining work is to define the explicit refund/compensation path (A10) for the charged-but-out-of-stock case; no reservation field will be introduced.

## 6. Failure, cancellation and reconciliation

- `FAILED` / `CANCELLED` callbacks: record a `payments` document with that status (A8), do not change stock, leave order `unpaid` or set `status: failed/cancelled` (A10).
- Lost callbacks: run reconciliation using the **transaction query API** by `tran_id`; if it reports a successful transaction that we did not fulfill, call the validation API and run the same idempotent handler.
- Amount/currency mismatch: never fulfill; flag for manual review; do not write a `VALID` payment record.
- `risk_level === 1` (high risk): hold fulfillment / manual review **[ASSUMPTION]** — assign to A10.
- Callback endpoints are public but never trust their body: verify IPN hash and always call the validation API.

## 7. Security and edge cases

1. **Replay:** same `val_id` in IPN + success + retry → idempotent no-op.
2. **Forged callback:** attacker posts fake `status=VALID` → rejected because validation API is authoritative.
3. **Amount tampering:** attacker changes `amount` in callback → compare with server-side `order.totalAmount`.
4. **Wrong order:** `tran_id` from another order → compare to order record; reject.
5. **Concurrent payments for one order:** conditional `paymentStatus: unpaid` update allows exactly one winner.
6. **Concurrent last-kg payments:** compare-and-set `availableKg` allows exactly one winner; others need refund (A10).
7. **Price drift:** batch price edited between order creation and payment → re-read prices at initiation; define policy if changed (A10/A17).
8. **Secrets in URLs:** `store_passwd` is sent as a validation API query parameter by SSLCommerz's design — keep it out of logs and never echo it to the client.
9. **Callback response format:** JSON vs redirect must match the client (A15).
10. **No payment record before callback (A8):** initiation failures leave only a pending order; acceptable if A8 confirms.

## 8. Implementation status / tests

Implemented: sandbox adapter, session initiation, server-side validation, transaction-based idempotent fulfillment, atomic `$inc` stock deduction, failure/cancel/IPN handlers, immutable payment records (no PATCH/DELETE routes).

`payment.routes.test.ts` uses `MongoMemoryReplSet` and an injected fake SSLCommerz client (no real credentials) and covers: initiation permissions and price/stock checks, validated success with stock deduction, duplicate and concurrent success callbacks, invalid amount/currency/gateway status, missing `val_id`, `FAILED` and `CANCELLED` callbacks, late failure after success, refund_pending on unavailable stock, and absence of mutation endpoints.

Still manual/operational: actual refund execution (the API only records `refund_pending`), reconciliation job for lost callbacks, and a live sandbox smoke test with real sandbox credentials.
