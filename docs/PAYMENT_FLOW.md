# KrishiHaat Server — Stripe Checkout Payment Lifecycle

> **Status:** Implemented with the official Stripe Node.js SDK (Stripe Checkout Sessions + signed webhooks). SSLCommerz has been removed entirely.

## Currency policy

`STRIPE_CURRENCY` defaults to `bdt`. BDT is a Stripe-supported two-decimal presentment currency; amounts are sent in minor units (paisa) via `Math.round(amount * 100)`. **No exchange-rate conversion is performed** — batch prices in BDT are charged as-is. Change the setting only to another Stripe-supported currency deliberately; never silently convert.

## Flow

1. Buyer submits the pre-order form (`POST /api/orders`). The server validates the batch, quantity and harvest date, computes `totalAmount` and creates a `pending`/`unpaid` order with a unique `tranId`. Stock is reserved via `reservedKg`.
2. Buyer calls `POST /api/payments/checkout-session` with `{ orderId }`. The server authenticates the buyer, verifies ownership, re-reads the batch price, recomputes the amount, and creates a Checkout Session with `metadata.orderId`, `metadata.buyerId`, `metadata.tranId` (also copied to the PaymentIntent).
3. The browser redirects to the returned Stripe Checkout URL.
4. Stripe sends signed webhook events to `POST /api/payments/webhook`. The raw body is verified with `stripe.webhooks.constructEvent` before any processing.
5. Redirects to `/payment/success` or `/payment/cancel` are **never** treated as proof of payment; the client calls `GET /api/payments/verify/:orderId` to read database state.

## Webhook events

| Event | Effect |
| --- | --- |
| `checkout.session.completed` | Requires `payment_status: paid`, matching currency, `amount_total` (minor units), orderId/buyerId/tranId metadata and client reference. Atomically confirms the order, creates one `VALID` payment (session + PaymentIntent ids) and deducts `availableKg` once. |
| `checkout.session.expired` | Cancels the order, records `EXPIRED`, releases the reservation, no stock deduction. |
| `payment_intent.payment_failed` | Records `FAILED` with the Stripe failure reason, releases the reservation, leaves the order retryable (`pending`/`unpaid`). |
| `payment_intent.succeeded` | No-op; `checkout.session.completed` is authoritative. |

## Idempotency and consistency

- `StripeEvent.eventId` has a unique index; every processed event id is stored, so retries/replays are no-ops.
- `Payment` has unique sparse indexes on `checkoutSessionId`, `paymentIntentId` and `eventId`, and a unique `tranId`.
- All order/payment/batch writes happen inside a MongoDB transaction.
- Order confirmation uses a conditional `findOneAndUpdate({ status: "pending", paymentStatus: "unpaid" })`.
- Stock deduction uses a conditional atomic pipeline update requiring `status: open` and `availableKg >= quantityKg`; it can only succeed once.
- A paid order with insufficient stock becomes `cancelled` with `paymentStatus: refund_pending` (manual refund required) and no deduction.
- **Reconciliation fallback:** `GET /api/payments/verify/:orderId` retrieves the order's Checkout Session directly from Stripe using the server secret key if the webhook has not yet arrived, and applies the same transactional fulfillment with a `reconcile_<sessionId>` idempotency key. Browser redirects are still never trusted as proof of payment; Stripe's API is authoritative. Configure the webhook endpoint anyway for immediate settlement.

## Local testing

```bash
stripe listen --forward-to localhost:5000/api/payments/webhook
# use the printed whsec_... value as STRIPE_WEBHOOK_SECRET
stripe trigger checkout.session.completed
stripe trigger checkout.session.expired
stripe trigger payment_intent.payment_failed
```

Use Stripe test-mode keys and test cards (`4242 4242 4242 4242` succeeds, `4000 0000 0000 0002` is declined).

WebSocket event tests in `payment.routes.test.ts` use an injected fake Stripe gateway and a one-node replica set; no real Stripe credentials are required.
