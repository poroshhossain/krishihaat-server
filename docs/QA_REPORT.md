# KrishiHaat Server — Backend QA Report

Scope: `krishihaat-server` only. No frontend work was performed. No live third-party credentials were used.

## Commands executed

| Command                                               | Result                                       |
| ----------------------------------------------------- | -------------------------------------------- |
| `npm run typecheck`                                   | exit 0                                       |
| `npm run test`                                        | 152 passed, 0 failed                         |
| `npm run build`                                       | exit 0                                       |
| `npm run lint`                                        | exit 0                                       |
| `npm run format:check`                                | clean                                        |
| `npm run dev` (temporary MongoDB)                     | health 200, protected routes 401 without JWT |
| `npm run seed` (temporary MongoDB, `SEED_ALLOW=true`) | see seed test below                          |

## Coverage matrix

| Area                              | Test file                                                                                        | What is verified                                                                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication / JWT verification | `src/modules/auth/auth.middleware.test.ts`                                                       | Real Ed25519 JWKS, `jose` verification, `iss`/`aud`/`exp`/algorithm checks, expired/HS256/wrong-issuer tokens rejected with 401, missing `email` claim rejected                                           |
| Role middleware                   | `auth.middleware.test.ts`, `src/app.test.ts`                                                     | `verifyBuyer`, `verifyOperator`, `verifyOperatorOrAdmin`, `verifyAdmin`; 401 unauthenticated, 403 wrong role; protected crop/order/payment/batch-mine routes                                              |
| Database schemas / indexes        | `src/database.test.ts`                                                                           | Exactly five collections (`user`, `crops`, `batches`, `orders`, `payments`), unique indexes, validation, defaults, refs, ownership-scoped queries                                                         |
| Crop CRUD                         | `src/modules/crop/crop.routes.test.ts`                                                           | Public active-only reads, admin CRUD, unique name 409, Zod validation 422, delete guard for used crops, inactive-crop batch rejection                                                                     |
| Batch CRUD + ownership            | `src/modules/batch/batch.routes.test.ts`                                                         | Verified-operator creation, server-owned operator fields, owner-only edit/delete/status, edit only when open, `totalKg ≥ sold`, `availableKg` recomputation                                               |
| Status transitions                | `batch.routes.test.ts`                                                                           | `open→dispatched`, `dispatched→delivered`, `open→cancelled`; final states and invalid transitions 409; order cascades including `refund_pending`                                                          |
| Search / filter / sort            | `batch.query.service.test.ts`, `batch.routes.test.ts`                                            | `search` (title + crop name), category, district, three sort modes, regex escaping, all server-side                                                                                                       |
| Pagination                        | `batch.routes.test.ts`, `order.routes.test.ts`, `payment.routes.test.ts`, `admin.routes.test.ts` | Defaults, invalid page/limit 422, `skip`/`limit`, `countDocuments`, page beyond last, stable response envelopes                                                                                           |
| Orders                            | `src/modules/order/order.routes.test.ts`                                                         | Buyer-only creation, batch state/date/stock/quantity validation, server-computed totals, snapshots, unique tranId, no stock deduction, buyer/operator scoping                                             |
| SSLCommerz callbacks              | `src/modules/payment/payment.routes.test.ts`                                                     | Initiation permissions/checks, Validation-API-driven success, simulated gateway via injected client, fail/cancel/IPN handlers, invalid amount/currency/status rejected                                    |
| Idempotency + overselling         | `payment.routes.test.ts`                                                                         | Duplicate and concurrent success callbacks → one payment + one stock deduction; unique `tranId`; conditional order update lock; oversell → `VALID` payment + `refund_pending` message                     |
| Admin aggregation                 | `src/modules/admin/admin.routes.test.ts`                                                         | Admin-only access, user filters and secret-field exclusion, verify/unverify operators, batch/payment projections, counts and VALID-only revenue with chart dataset                                        |
| Gemini API                        | `src/modules/ai/ai.routes.test.ts`                                                               | Buyer-only access, prompt bounds, real MongoDB batch search, fabricated IDs filtered out, no-data fallback, 429→503, generic errors→502, malformed output, rate limit recovery                            |
| Seed                              | `src/seed/seed.test.ts`                                                                          | 8 crops, 2 verified operators, 10 batches (open/sold-out/dispatched/delivered), 6 paid orders, 8 payments, admin role + hashed credential, idempotent re-run (no overwrite), production/permission guards |

## Seed dataset

`npm run seed` uses deterministic ObjectIds derived from stable keys and **only** `$setOnInsert`, so re-running never modifies existing documents. It refuses to run when `NODE_ENV=production` or `SEED_ALLOW !== "true"`. Admin email/password come exclusively from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`; the password is hashed with Better Auth's `hashPassword` and stored in the `account` collection — never in plaintext.

## Security checks performed

- No `passwordHash`, `sessionToken`, `accessToken` or other auth secrets in admin user responses (explicit projection).
- Strict Zod schemas reject client-supplied `role`, `isVerified`, prices, totals, buyer/operator identity and `availableKg`.
- Ownership filters run in MongoDB queries, not in JavaScript post-filtering.
- Gemini API key never returned in errors or responses; no browser-side Gemini calls.
- Callback endpoints are idempotent and authoritative only after server-side gateway validation.

## Not covered by automated tests

See `REMAINING_ISSUES.md`. Most notably: a live SSLCommerz sandbox transaction, a real Gemini API call, and a full client-side Better Auth sign-in using the seeded admin credential.
