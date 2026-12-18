# KrishiHaat Server — Project Analysis

> **Status:** Design phase. No application code was written in this phase.
> **Scope:** `krishihaat-server` only. The frontend lives in the separate `krishihaat-client` repository and is out of scope for this repository.

## 1. Source documents and a blocking gap

**The "KrishiHaat Assignment 10" requirement document was not found.** Searches performed:

- All files under `C:\Projects\KrishiHaat` (excluding `node_modules`, `.next`, `.git`) matching `*assignment*`, `*requirement*`, `*.pdf`, `*.docx`, `*.md`
- All files under `C:\Projects` (depth 3) with the same filters
- User home docs (`C:\Users\Porosh`, depth 4)
- Full git history of both repositories (`git log --all --name-only`) and stash lists

Only these project documents exist: `krishihaat-server/MEMORY.md`, `krishihaat-server/README.md`, `krishihaat-client/README.md`, `krishihaat-client/AGENTS.md`.

Therefore **this analysis cannot claim to be based on the complete Assignment 10 text**. It is based on:

| Source                                                                 | Weight                                                     |
| ---------------------------------------------------------------------- | ---------------------------------------------------------- |
| The two user instruction messages in this conversation                 | Primary stated requirements                                |
| `MEMORY.md` (project design memory, field-by-field specs)              | Treated as the internal source of truth for the data model |
| `README.md` (routes, env vars, features)                               | Supporting                                                 |
| Phase 1 implementation (`src/config`, `src/errors`, `src/middlewares`) | Current baseline                                           |
| Official Better Auth JWT-plugin docs and SSLCommerz v4 docs            | External integration facts                                 |

> **ACTION REQUIRED (A1):** The owner will provide the Assignment 10 document. Until it arrives, this analysis and the other five documents remain provisional where marked **[ASSUMPTION]**.

## 1.1 Decisions confirmed by the owner (this session)

| ID  | Decision                                                                                 | Status                                                   |
| --- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| A1  | Assignment 10 document will be supplied by the owner                                     | Pending — all docs provisional until reviewed against it |
| A2  | JWT verification uses **Better Auth default JWKS / EdDSA** (not shared-secret HS256)     | **Resolved**                                             |
| A6  | `availableKg` is deducted **only on validated payment** (no order-time reservation)      | **Resolved**                                             |
| A7  | MongoDB runs as a **replica set / Atlas**, so multi-document transactions are available  | **Resolved**                                             |
| A3  | JWT supplies identity (`sub`, `email`); role/`isVerified` always read from DB            | **Resolved**                                             |
| A4  | Frontend sends `Authorization: Bearer <JWT>`; server verifies via JWKS                   | **Resolved**                                             |
| A18 | Admin verifies/unverifies operators via `PATCH /api/admin/users/:id/verify` (admin-only) | **Resolved**                                             |

Phase 1's `JWT_SECRET` env var is now known to be wrong for the confirmed strategy and must be replaced with JWKS settings in Phase 2 (see `AUTHENTICATION_FLOW.md` §2).

## 2. System context and hard constraints

1. Two separate Git repositories; no monorepo; no `client/` inside server and no `server/` inside client.
2. Each repo owns its `package.json`, `.git`, `README.md`, `.env.example`.
3. Frontend ↔ backend communicate only through REST APIs. Backend source must never be imported into the frontend.
4. API contracts and environment variable names must stay consistent across repos.
5. **Exactly five business collections:** `users`, `crops`, `batches`, `orders`, `payments`.
6. Better Auth manages `user` (the application's users collection), `session`, `account`, `verification`, plus `jwks` when the JWT plugin is used. These auth collections are **not** business collections. There must be no duplicate application user collection.
7. Feature-based modular backend: each module contains `model`, `route`, `controller`, `service`, `validation`.

## 3. Stakeholders

| Role             | Description          | Key capabilities                                                                      |
| ---------------- | -------------------- | ------------------------------------------------------------------------------------- |
| `user` (default) | Buyer                | Browse crops/batches, place orders, pay, view own orders/payments, manage own profile |
| `operator`       | Verified farmer      | All buyer capabilities plus create/manage own batches; must be `isVerified: true`     |
| `admin`          | Marketplace operator | Full crop CRUD, verify operators, oversee all orders/payments, manage batches         |

Only these three roles exist. Registration defaults to `user`; an admin promotes to `operator`/`admin` and verifies operators.

## 4. Business rules (extracted, not invented)

| ID    | Rule                                                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-01 | Exactly three roles: `user`, `operator`, `admin`; default `user`.                                                                                                                                                                           |
| BR-02 | The Better Auth `user` collection **is** the application `users` collection; extra fields via `additionalFields`; no duplicate user collection.                                                                                             |
| BR-03 | Exactly five business collections. The current `src/modules/ai/ai.model.ts` creates a sixth (`aiinsights`) and must be removed (confirmed decision from the earlier phase).                                                                 |
| BR-04 | Crops are admin-managed master data; `name` is unique; category is one of six fixed values; `isActive: false` crops cannot be used for new batches.                                                                                         |
| BR-05 | Only a verified operator may create/manage a batch. A batch represents one upcoming harvest of exactly one crop.                                                                                                                            |
| BR-06 | A batch's `availableKg` starts equal to `totalKg` and decreases only after a **validated** payment. It is never increased by the order flow.                                                                                                |
| BR-07 | Orders are created by users for N kg of one batch. `minOrderKg` is enforced. `pricePerKg` and `deliveryCharge` are copied from the batch at order time; `totalAmount = quantityKg × pricePerKg + deliveryCharge` is computed on the server. |
| BR-08 | Orders close on the batch's `harvestDate`.                                                                                                                                                                                                  |
| BR-09 | Payment records have status `VALID`, `FAILED`, or `CANCELLED`; every payment must be validated server-side with SSLCommerz; processing must be idempotent.                                                                                  |
| BR-10 | Payment confirmation, order status update, and batch stock deduction must be atomic and must prevent overselling.                                                                                                                           |
| BR-11 | Role-based authorization on every protected route; ownership checks where a user/operator may only see their own records.                                                                                                                   |
| BR-12 | Operators register with `isVerified: false`; an admin sets `isVerified: true`.                                                                                                                                                              |
| BR-13 | AI features call Google Gemini directly and return results without persisting a sixth collection (confirmed earlier decision).                                                                                                              |
| BR-14 | Uniform API error shape: `{ message, code, details? }` (implemented in Phase 1).                                                                                                                                                            |
| BR-15 | Secrets and API URLs come from environment variables, never source code.                                                                                                                                                                    |
| BR-16 | Profile/batch images are URLs (ImgBB or another host); no image storage collection.                                                                                                                                                         |

## 5. Business-rule ambiguities and open questions

Nothing below has been assumed silently. Each needs a decision before the relevant phase.

| ID  | Question                                                                                                                                                     | Why it matters                                                          | Risk if guessed                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------- |
| A1  | Where is the complete Assignment 10 document?                                                                                                                | Requirement authority                                                   | Design may miss explicit requirements       |
| A2  | ~~Does the client use JWKS or HS256?~~ **RESOLVED: JWKS / EdDSA.**                                                                                           | Backend verifies via client JWKS; Phase 1 `JWT_SECRET` must be replaced | —                                           |
| A3  | Exact JWT claims: default payload is the whole user object; is `definePayload` used? Are `role` / `isVerified` in the token?                                 | Determines whether role can be trusted from token                       | Privilege escalation or wrong authorization |
| A4  | Token transport: `Authorization: Bearer` on every REST call?                                                                                                 | Cross-repo REST cannot use the client's httpOnly session cookie         | Auth middleware shape changes               |
| A5  | What exactly does "order status follows the batch" mean? Proposed mapping: `batch: dispatched → orders: dispatched`, `batch: delivered → orders: delivered`. | Status transitions and operator permissions                             | Wrong state machine, broken UI expectations |
| A6  | ~~Reserve at order creation vs deduct on payment?~~ **RESOLVED: deduct only on validated payment.**                                                          | Refund path for charged-but-out-of-stock orders still needed (A10)      | —                                           |
| A7  | ~~Replica set?~~ **RESOLVED: yes — replica set / Atlas.**                                                                                                    | Multi-document transactions available                                   | —                                           |
| A8  | When is a `payments` document created — at session initiation or only on callback? Allowed statuses have no `PENDING`.                                       | Idempotency and record shape                                            | Schema/status mismatch                      |
| A9  | Retry semantics: one payment per `tranId`/order, or a new `tranId` per retry attempt?                                                                        | Unique index and reconciliation                                         | Duplicate records or blocked retries        |
| A10 | Refund flow for `refund_pending` and for "paid but no stock left".                                                                                           | Money handling                                                          | Financial inconsistency                     |
| A11 | Harvest-date boundary: are orders allowed **on** `harvestDate`? Which timezone?                                                                              | Order acceptance window                                                 | Off-by-one day/UTC errors                   |
| A12 | Delete semantics: hard delete? What happens to batches with orders, crops with batches?                                                                      | Referential integrity                                                   | Orphaned references or data loss            |
| A13 | Gemini use cases: what insights, which prompt templates, which roles may call, what response format?                                                         | API shape and prompting                                                 | Invented AI features                        |
| A14 | Pagination/filter/sort defaults for list endpoints.                                                                                                          | API contract with client                                                | Contract mismatch                           |
| A15 | Callback contract: do success/fail/cancel URLs return JSON or redirect the browser? Confirm exact paths with client.                                         | Frontend integration                                                    | Broken redirect flow                        |
| A16 | Confirm the 64-district list spelling from `MEMORY.md` (e.g. `Nawabganj` vs `Chapai Nawabganj`).                                                             | Validation rejects legitimate addresses                                 | Users blocked from registering              |
| A17 | Are batch status transitions manual (operator/admin action) or automatic?                                                                                    | State machine                                                           | Conflicting status sources                  |
| A18 | How is the first admin created/seeded, and who may change a user's role?                                                                                     | Admin bootstrap / privilege escalation                                  | No admin or unprotected role change         |
| A19 | Is there any rate limiting/abuse-control requirement?                                                                                                        | Public callbacks and AI endpoint                                        | Abuse risk                                  |
| A20 | Are operators allowed to view/buy batches from other operators?                                                                                              | Scope of "all buyer capabilities"                                       | Over- or under-permissioned endpoints       |

## 6. Security risks and edge cases identified so far

1. **Token verification strategy mismatch** (A2/A3) — the single highest-risk item; must be settled before Phase 2.
2. **Mass assignment** — `role`, `isVerified`, `availableKg`, `pricePerKg`, `totalAmount` must never be accepted from client bodies; schemas must be strict/whitelisted.
3. **Client-supplied prices** — must be recomputed from the batch on the server (BR-07).
4. **Oversell race** — concurrent payments for the last kg; needs compare-and-set stock update + transaction (BR-10, A6/A7).
5. **Payment replay** — IPN + success redirect + retries can call the handler several times; idempotency by `tranId` and DB state, plus SSLCommerz `VALIDATED` status.
6. **Amount tampering** — callback data is untrusted; must call the SSLCommerz validation API and compare `tran_id`, `amount`, `currency`.
7. **Stuck payments** — lost callback leaves order unpaid; reconciliation via SSLCommerz transaction-query API (design in `PAYMENT_FLOW.md`).
8. **Stale privileges** — role in JWT may be outdated; recommend DB as authority for role/`isVerified`.
9. **Public endpoint abuse** — no rate limiting specified (A19); callbacks are public by nature and must validate `verify_sign`/`verify_key` and the validation API.
10. **CORS** — must be restricted to the configured client origin; wildcard is not acceptable in production.
11. **ObjectId cast errors and invalid enums** — mapped centrally to 400/422 (Phase 1).
12. **Orphaned references** — delete semantics undefined (A12).
13. **Image URL injection** — store URL strings only; validate http(s) scheme if validation is added.
14. **PII in logs** — do not log tokens, phone numbers, addresses, or card details.
15. **AI prompt injection / cost abuse** — server-side key only, strict input limits, role gate (A13/A19).

## 7. Out of scope for this repository

- All UI, Better Auth UI/config, and client-side API service code (`krishihaat-client`).
- Image hosting/upload implementation (only URL storage).
- Any sixth business collection, including persisted AI insights.
- Direct imports of backend code into the frontend.

## 8. Decision register

| ID   | Decision                                                                        | Status                            |
| ---- | ------------------------------------------------------------------------------- | --------------------------------- |
| D-01 | Backend is Express + MongoDB; frontend is separate Next.js repo                 | Confirmed                         |
| D-02 | Exactly five business collections; Better Auth `user` = application `users`     | Confirmed                         |
| D-03 | AI insights are stateless; no `aiinsights` collection                           | Confirmed earlier in this project |
| D-04 | Uniform error contract `{ message, code, details? }`                            | Confirmed (Phase 1 implemented)   |
| D-05 | JWT verification = JWKS / EdDSA                                                 | **Confirmed — A2**                |
| D-06 | Stock deducted on validated payment only                                        | **Confirmed — A6**                |
| D-07 | Payment records created by callbacks only; one per `tranId`; idempotent retries | **Resolved — A8, A9**             |
| D-08 | MongoDB replica set / Atlas available                                           | **Confirmed — A7**                |
