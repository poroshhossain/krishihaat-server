# KrishiHaat Server — REST API Documentation (Design)

> **Status:** Proposed contract. No routes/controllers were changed in this phase.
> Every endpoint below is **[PROPOSED]** unless it already exists in `src/routes/index.ts`; items marked **[ASSUMPTION]** require confirmation from Assignment 10 / the client repository (see `PROJECT_ANALYSIS.md`).

## 1. Conventions

- **Base URL:** `http://localhost:5000/api` (production URL in README TODO).
- **Health:** `GET /health` → `{ "status": "ok" }`.
- **Format:** JSON request/response bodies; `Content-Type: application/json`.
- **Auth:** `Authorization: Bearer <Better Auth JWT>` on protected routes (A4).
- **IDs:** 24-character hex MongoDB ObjectIds in paths.
- **Dates:** ISO 8601 strings; amounts are numbers in BDT.
- **Errors (Phase 1 baseline):**
  `{ "message": string, "code": "BAD_REQUEST" | "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "VALIDATION_ERROR" | "PAYMENT_ERROR" | "INTERNAL_ERROR", "details"?: unknown }`
- **Status codes:** 200 ok · 201 created · 400 bad input/cast · 401 unauthenticated · 403 forbidden · 404 missing · 409 duplicate/conflict/oversell · 422 schema validation · 500 unexpected · 502 payment gateway failure.
- **Pagination [ASSUMPTION A14]:** `page` (default `1`), `limit` (default `20`, max `100`); list responses `{ items, page, limit, total }`. Existing controllers currently return raw arrays; aligning them with the client is a Phase 3 task.
- **Validation:** every route uses a module `*.validation.ts` Zod schema; body/params/query are strictly whitelisted.

## 2. Endpoint index

| Method | Path                               | Auth               | Roles                                             | Purpose                                       |
| ------ | ---------------------------------- | ------------------ | ------------------------------------------------- | --------------------------------------------- |
| GET    | `/health`                          | public             | —                                                 | Liveness                                      |
| GET    | `/api/users/me`                    | yes                | all                                               | Own profile                                   |
| PATCH  | `/api/users/me`                    | yes                | all                                               | Update own profile (no role/isVerified)       |
| GET    | `/api/admin/users`                 | yes                | admin                                             | List users / verification queue               |
| PATCH  | `/api/admin/users/:id/verify`      | yes                | admin                                             | Verify / unverify an operator                 |
| GET    | `/api/admin/batches`               | yes                | admin                                             | All batches with sold/total + operator/crop   |
| GET    | `/api/admin/payments`              | yes                | admin                                             | All payment records                           |
| GET    | `/api/admin/stats`                 | yes                | admin                                             | Counts, VALID revenue, chart dataset          |
| GET    | `/api/crops`                       | public             | —                                                 | Browse crops                                  |
| GET    | `/api/crops/:id`                   | public             | —                                                 | Crop detail                                   |
| POST   | `/api/crops`                       | yes                | admin                                             | Create crop                                   |
| PATCH  | `/api/crops/:id`                   | yes                | admin                                             | Update crop                                   |
| DELETE | `/api/crops/:id`                   | yes                | admin                                             | Delete/deactivate crop (A12)                  |
| GET    | `/api/batches`                     | public             | —                                                 | Browse open harvests                          |
| GET    | `/api/batches/:id`                 | public             | —                                                 | Batch detail                                  |
| POST   | `/api/batches`                     | yes                | verified operator                                 | Create batch                                  |
| PATCH  | `/api/batches/:id`                 | yes                | owner operator / admin                            | Edit batch (never `availableKg`)              |
| PATCH  | `/api/batches/:id/status`          | yes                | owner operator / admin                            | Status transition (A17)                       |
| DELETE | `/api/batches/:id`                 | yes                | owner operator / admin                            | Delete batch (A12)                            |
| GET    | `/api/orders`                      | yes                | user (own) / operator (own batches) / admin (all) | List orders                                   |
| GET    | `/api/orders/my`                   | yes                | user                                              | Buyer's own orders (paginated)                |
| GET    | `/api/orders/:id`                  | yes                | owner / operator of batch / admin                 | Order detail                                  |
| POST   | `/api/orders`                      | yes                | user                                              | Create pre-order (server-priced)              |
| PATCH  | `/api/orders/:id/status`           | yes                | operator / admin                                  | Status transition (A5)                        |
| GET    | `/api/operator/batches/:id/orders` | yes                | verified operator (owner)                         | Batch orders (paginated)                      |
| GET    | `/api/payments/my`                 | yes                | user                                              | Buyer's own payments (paginated)              |
| POST   | `/api/payments/initiate`           | yes                | order owner                                       | Create SSLCommerz session, return gateway URL |
| POST   | `/api/payments/success`            | public (validated) | —                                                 | Browser success callback                      |
| POST   | `/api/payments/fail`               | public (validated) | —                                                 | Browser fail callback                         |
| POST   | `/api/payments/cancel`             | public (validated) | —                                                 | Browser cancel callback                       |
| POST   | `/api/payments/ipn`                | public (validated) | —                                                 | Server-to-server notification                 |
| GET    | `/api/payments`                    | yes                | admin (or owner via filter)                       | Payment history                               |
| GET    | `/api/payments/:id`                | yes                | admin / payer                                     | Payment detail                                |
| GET    | `/api/payments/order/:orderId`     | yes                | admin / payer                                     | Payments for an order                         |
| POST   | `/api/ai/insights`                 | yes                | [ASSUMPTION A13]                                  | Stateless Gemini insight                      |

**Explicitly not proposed:** `PATCH /api/payments/:id`, `DELETE /api/payments/:id`, `DELETE /api/orders/:id` (payment records and financial history should be immutable until A12 is answered). The current generic payment/order CRUD controllers are placeholders to be replaced in Phase 4.

## 3. Module specifications

### 3.1 Users (`src/modules/user`)

- `GET /api/users/me` → own `UserDoc` (minus nothing sensitive exists in the model; never return tokens).
- `PATCH /api/users/me` — allowed: `name`, `phone`, `district`, `address`, `farmName`, `image`. Forbidden: `role`, `isVerified`, `email`, `emailVerified`. Updating `farmName` as a non-operator is **[ASSUMPTION]**.
- `GET /api/users/me`, `PATCH /api/users/me` — authenticated profile only. Privileged user management moved to `/api/admin/*`.

### 3.2 Crops (`src/modules/crop`) — implemented

- `GET /api/crops` — public; returns only `isActive: true` crops. An optional Bearer token enables admin mode: admins see all crops and may pass `?category=<enum>` and `?isActive=true|false`. Invalid query → `422`.
- `GET /api/crops/:id` — public for active crops; inactive crops return `404` unless the caller is an admin. Malformed id → `400`, missing → `404`.
- `POST /api/crops` — admin only. Body (strict Zod): `name` (required, unique), `category` (one of the six enums), optional `image` (valid URL), `season`, `description`, `isActive`. Created → `201`; duplicate name → `409`; invalid body → `422`; unauthenticated → `401`; wrong role → `403`.
- `PATCH /api/crops/:id` — admin only; partial update including `isActive` for activation/deactivation. Same validation and error codes as create; missing crop → `404`.
- `DELETE /api/crops/:id` — admin only; deletes unused crops (`200`). A crop referenced by any batch returns `409 CONFLICT`; missing crop → `404`.

Inactive crops are also rejected when creating a new batch (`409`). All failures use the centralized error handler.

### 3.3 Batches (`src/modules/batch`) — implemented

- `GET /api/batches` — Challenge 1/3 contract. Public, **only `status: open` batches**. Query params: `search` (batch title + crop name), `category`, `district`, `sort` (`price-asc`, `price-desc`, `harvest-asc`), `page` (default `1`), `limit` (default `9`, max `50`). All work happens in MongoDB via `batch.query.service.ts` (`skip`/`limit` + `countDocuments` in `Promise.all`) — no JavaScript-side filtering. Response: `{ batches, total, page, totalPages }`. Invalid params → `422`.
- `GET /api/batches/:id`, `GET /api/batches/mine` (operator/admin).
- `POST /api/batches` — verified operators only. Strict Zod body: `cropId` (active crop), `title`, `description`, `image` (URL), `district` (64 districts), future `harvestDate`, positive `totalKg`/`pricePerKg`/`minOrderKg`, non-negative `deliveryCharge`. Server sets `status: "open"`, `availableKg = totalKg` and copies crop/operator snapshots. Inactive crop → `409`.
- `PATCH /api/batches/:id` — owner operator/admin, **only open batches**. `totalKg` cannot drop below paid kg; `availableKg = newTotalKg - soldKg` is recomputed server-side. `cropId`, operator identity and `availableKg` are rejected by Zod.
- `PATCH /api/batches/:id/status` — owner operator/admin. Allowed: `open → dispatched`, `open → cancelled`, `dispatched → delivered`. `delivered`/`cancelled` are final; any other transition → `409`. Cascades: dispatched → confirmed orders become dispatched; delivered → dispatched orders become delivered; cancelled → confirmed orders become cancelled with `paymentStatus: "refund_pending"`.
- `DELETE /api/batches/:id` — owner operator/admin; `409` when any confirmed/dispatched/delivered order exists.
- `GET /api/batches/:id/orders` — owner operator or admin only; buyer/other operator → `403`.
- `GET /api/operator/stats` — verified operators only; MongoDB aggregation returning per-batch `kgSold`, `revenue`, `orders` plus batch snapshot from paid orders.

### 3.4 Orders (`src/modules/order`) — implemented

- `POST /api/orders` — **buyer role only**. Strict body: `batchId`, integer `quantityKg`, optional delivery details. Server validates batch exists/open, harvest date not passed, `availableKg > 0`, `quantityKg >= minOrderKg`, `quantityKg <= availableKg`. It copies title/crop/image/harvest date/operator email/farm name/price/delivery charge, computes `totalAmount = quantityKg × pricePerKg + deliveryCharge`, sets `status: pending`, `paymentStatus: unpaid`, generates a unique `tranId`, and injects buyer identity from `req.auth`. Client money/identity fields are rejected. **No stock is deducted.**
- `GET /api/orders/my` — buyer only; server-side pagination (`page` default 1, `limit` default 9, max 50). Response `{ orders, total, page, totalPages }`.
- `GET /api/orders/:id` — buyer sees only own (others → 404); operator sees orders on own batches; admin sees all.
- `GET /api/operator/batches/:id/orders` — verified operator, owner-only; paginated `{ orders, total, page, totalPages }`.
- `PATCH /api/orders/:id/status` — operator/admin; allowed transitions tied to the batch (A5).

Payment integration helpers: `orderService.findByTranId()` and `paymentService.findByOrderId()` / `findByTranId()` let the payment module correlate callbacks without trusting client input.

### 3.5 Payments (`src/modules/payment`) — implemented

- `POST /api/payments/initiate` — buyer only; body `{ orderId }`. Verifies ownership, pending/unpaid state, open batch, stock, and recomputes total from batch prices. Calls SSLCommerz **Create Session** and returns `{ gatewayPageUrl, sessionKey, tranId, amount }`. The client redirects to `gatewayPageUrl`.
- `POST /api/payments/success`, `/ipn` — public callbacks. Server calls the Validation API; only `VALID`/`VALIDATED` with matching `tran_id`, amount and BDT currency is accepted. Idempotent MongoDB transaction: `VALID` payment + confirmed/paid order + atomic `$inc` stock deduction. On stock shortage the `VALID` payment is kept and the order becomes `cancelled` / `refund_pending` with a clear manual-refund message.
- `POST /api/payments/fail`, `/cancel` — public callbacks writing `FAILED`/`CANCELLED` payment records and marking the order `failed`; no stock change.
- `GET /api/payments/my` — buyer only; paginated own history `{ payments, total, page, totalPages }`.
- `GET /api/payments`, `GET /api/payments/:id` — authenticated and role-scoped. No `PATCH`/`DELETE` routes: transaction records are immutable.
- Full lifecycle, idempotency and tests: see `PAYMENT_FLOW.md`.

### 3.6 AI (`src/modules/ai`) — implemented

- `POST /api/ai/harvest-assistant` — buyer only. Strict Zod message (3–500 chars) + per-user rate limit. Gemini extracts an intent, the server queries **real open batches** from MongoDB (crop, district, harvest month, quantity/availability), then Gemini ranks and explains only those supplied records. Response: `{ answer, intent, batches[{ id, link, ...actual batch fields }], meta }`. No database writes; no API key or raw provider error exposed. Full frontend contract: [AI_ASSISTANT_API.md](./AI_ASSISTANT_API.md).

### 3.7 Admin (`src/modules/admin`) — implemented

All five routes require `verifyToken → verifyUser → verifyAdmin` (401 unauthenticated, 403 non-admin).

- `GET /api/admin/users` — filters `?role=` and `?isVerified=true|false`; explicit field whitelist means password hashes, sessions, tokens and other Better Auth secrets are never returned.
- `PATCH /api/admin/users/:id/verify` — body `{ "isVerified": boolean }`; verifies or un-verifies **operators only** (non-operator → 409, invalid id → 400).
- `GET /api/admin/batches` — `?status=` filter; aggregation with `$lookup` to `crops` and `user`, projecting operator, crop, `soldKg` (`totalKg - availableKg`) and `totalKg`.
- `GET /api/admin/payments` — `?status=` filter; projects `tranId`, buyer, operator, crop, amount, method (`cardType`) and date.
- `GET /api/admin/stats` — MongoDB aggregations: total users, total operators, waiting-for-verification, total batches, **VALID-only** revenue and one chart dataset (`[{ label: "YYYY-MM", revenue }]`) built with `$match`/`$group`/`$sum`. Existing indexes (`role_1_isVerified_1`, `status_1_createdAt_-1`) support these queries.

## 4. Contract consistency with `krishihaat-client`

- The client's API service must use the same base URL env var name and send `Authorization: Bearer <JWT>`; the token comes from Better Auth's `authClient.token()` (client repo responsibility).
- Error handling on the client should key off `code`; field-level errors use `details`.
- Callback URLs configured in env must match client routes exactly (success/fail/cancel).
- No backend source is imported into the client; shared contracts are documented here, not shared via code.

## 5. Open contract questions

1. Confirm all endpoints against Assignment 10 (A1).
2. Confirm list-response shape (`items/page/limit/total`) vs raw arrays (A14).
3. Confirm dashboard/aggregation endpoints (operator revenue, admin analytics) — designs exist in `DATABASE_DESIGN.md` §9 but no routes are proposed until confirmed.
4. Confirm whether `PATCH /api/users/:id/role` should exist (strongly recommend admin-only with audit) — A18.
5. Confirm callback response format and exact paths (A15).
6. Confirm whether operators can browse/buy batches from other operators (A20).
