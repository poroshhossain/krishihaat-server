# KrishiHaat Server — Development Roadmap

> **Status:** Documentation phase complete (this phase). No application features were implemented here.
> This roadmap supersedes the checklist in `README.md`. Phases are sequential; do not start a later phase before the current phase's gate is met.

## 0. Phase map

| Phase | Name                                                       | Status                       | Gate to enter next phase                                                         |
| ----- | ---------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------- |
| 0     | Assignment 10 discovery + architecture docs                | **Complete (blocked on A1)** | Owner provides Assignment 10; docs revised against it. A2/A6/A7 already resolved |
| 1     | Foundation (env, errors, validation, error mapping, tests) | **Complete**                 | Already verified: build + 64 tests green                                         |
| 2     | Authentication & RBAC                                      | **Complete**                 | JWKS verification, RBAC and ownership guards implemented and tested              |
| 3     | Domain correctness (users, crops, batches, orders)         | Not started                  | A5/A11/A12/A14/A16/A17/A18 answered; RBAC green                                  |
| 4     | Payment (SSLCommerz, idempotency, atomic stock)            | Not started                  | A8/A9/A10/A15 answered; replica set confirmed available                          |
| 5     | AI (stateless Gemini)                                      | Not started                  | A13 answered; `ai.model.ts` removed                                              |
| 6     | Contract, integration tests, hardening, docs               | Not started                  | Full suite green; README/env/contract final                                      |

## 1. Phase 0 — completed deliverables

- `docs/PROJECT_ANALYSIS.md` — sources, business rules, ambiguities, risks
- `docs/DATABASE_DESIGN.md` — 5 schemas, indexes, relationships, aggregations
- `docs/API_DOCUMENTATION.md` — endpoint index and request/response contract
- `docs/AUTHENTICATION_FLOW.md` — Better Auth JWT verification + RBAC design
- `docs/PAYMENT_FLOW.md` — SSLCommerz lifecycle, idempotency, atomic stock
- `docs/DEVELOPMENT_ROADMAP.md` — this file

**Blocker A1:** no Assignment 10 document exists in the workspace or git history; the owner will provide it. The above documents remain provisional where marked **[ASSUMPTION]**. A2 (JWKS/EdDSA), A6 (deduct on validated payment) and A7 (replica set) are now resolved and reflected in the docs.

## 2. Phase 1 — Foundation (already complete, retained as baseline)

Delivered earlier: typed `AppError` hierarchy, centralized error mapping (Mongoose/Zod/body-parser), Zod `validate` middleware, `asyncHandler`, env config builder, `npm test` runner, 64 passing tests, HTTP-level checks.

No rework is planned except:

- Replace/supplement JWT config once A2 is answered (remove or repurpose `JWT_SECRET`, add JWKS/issuer/audience settings).
- Correct the live SSLCommerz host in `.env.example` (`secure.sslcommerz.com` → `securepay.sslcommerz.com`) when Phase 4 starts.

## 3. Phase 2 — Authentication & RBAC

**Inputs needed:** A2 resolved (JWKS/EdDSA); still need A3 (claims/role authority), A4 (Bearer transport), A18 (admin bootstrap).

Deliverables:

1. `src/config/env.ts` auth settings; `src/types/express.d.ts` request augmentation.
2. `src/middlewares/authenticate.ts` — `jose` verification, JWKS cache keyed by `kid`, issuer/audience/algorithm checks, DB user lookup.
3. `src/middlewares/authorize.ts` — role guard; verified-operator guard.
4. Guard all non-public routes in `src/routes/index.ts` and module routes.
5. Tests: valid/expired/wrong-issuer/unknown-kid/missing-user/wrong-role; ownership basics.
6. Docs update: `AUTHENTICATION_FLOW.md` final config, README env table.

**Done when:** every protected endpoint rejects unauthenticated calls with 401 and unauthorized roles with 403; full suite green.

## 4. Phase 3 — Domain correctness

**Inputs needed:** A5 (status mapping), A11 (harvest boundary), A12 (deletes), A14 (pagination), A16 (districts), A17 (batch transitions), A18 (role changes). A6 resolved: deduct on validated payment.

Deliverables:

1. `src/modules/user`: model already present; add `user.validation.ts`, `user.service.ts`, `user.controller.ts`, `user.route.ts` (profile, admin verification).
2. `src/modules/crop`: admin-only mutations; strict validation; duplicate handling.
3. `src/modules/batch`: verified-operator create; immutable `availableKg`; status transitions; ownership.
4. `src/modules/order`: server-priced creation from batch, `tranId` generation, `minOrderKg` check, harvest-date check; role-scoped reads; status transitions.
5. Replace generic CRUD controllers with explicit operations; align list responses with A14.
6. Tests: validation rejection, role enforcement, price/total integrity, ownership, no stock mutation via PATCH.

**Done when:** no client input can alter money fields, role, verification, or stock; typecheck + tests green.

## 5. Phase 4 — Payment

**Inputs needed:** A8/A9/A10/A15 (see `PAYMENT_FLOW.md`). A6 (validated-payment deduction) and A7 (replica set) confirmed; local integration testing still needs a single-node replica set.

Deliverables:

1. SSLCommerz service: create session, validation API call, IPN hash verification, transaction query.
2. `POST /api/payments/initiate`, success/fail/cancel/IPN handlers using the shared idempotent fulfillment function.
3. MongoDB transaction implementing conditional order update + compare-and-set stock decrement + payment insert.
4. Refund/compensation path per A10; reconciliation procedure.
5. Tests: sandbox happy path, duplicate callbacks (`VALID` then `VALIDATED`), concurrent last-kg payments, amount mismatch, lost callback.
6. Env + README + `PAYMENT_FLOW.md` finalized.

**Done when:** a sandbox payment results in exactly one payment record, one paid order, one stock decrement — repeatedly and under concurrency.

## 6. Phase 5 — AI (stateless) — implemented

**A13 resolved:** buyer-facing Harvest Assistant with a KrishiHaat-specific system instruction, structured JSON output, real MongoDB batch search and a documented frontend contract (`AI_ASSISTANT_API.md`).

Deliverables:

1. Delete `src/modules/ai/ai.model.ts` (removes the sixth collection).
2. `ai.service.ts` calls Gemini with server-side `GEMINI_API_KEY`; `ai.validation.ts` bounds input; `ai.controller.ts`/`ai.route.ts` return generated content.
3. Role gate and rate-limit consideration; no persistence.
4. Tests with a stubbed Gemini client.

**Done when:** exactly five business collections remain and no AI data is stored.

## 7. Phase 6 — Hardening and handoff

Deliverables:

1. Contract document reconciled with `krishihaat-client` (paths, payloads, error codes, callback URLs).
2. Integration tests for the complete order→payment→stock flow.
3. README final: live URL, admin credentials procedure, env table, run/test instructions.
4. Security pass: CORS, rate limiting decision, log hygiene, secret scanning, production error behaviour.
5. Final typecheck + full test suite + deployment smoke test.

## 8. Definition of done (every phase)

- Code follows `model / route / controller / service / validation` per module.
- No new business collection; no backend code imported into the client.
- All config secrets via environment variables; `.env` never committed.
- `npm run build` and `npm test` pass; results reported honestly.
- Documentation updated in the same phase.
- Ambiguities resolved with the owner rather than guessed.
