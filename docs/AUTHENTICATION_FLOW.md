# KrishiHaat Server — Authentication & Authorization Design

> **Status:** Design proposal. No authentication code was added in this phase.
> **Decision resolved (A2):** The owner confirmed **Better Auth default JWKS / EdDSA**. Phase 1's `JWT_SECRET` env var is therefore incorrect for this strategy and must be replaced in Phase 2 (§2). A3 (claims/role authority) and A4 (Bearer transport) still need client-config confirmation; A1 (Assignment 10 document) is still pending.

## 1. Division of responsibility

| Concern                                                                                                                        | Owner                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Signup, login, sessions, password handling                                                                                     | `krishihaat-client` via Better Auth + MongoDB adapter                      |
| User document in `user` collection incl. `additionalFields` (`role`, `phone`, `district`, `address`, `farmName`, `isVerified`) | Better Auth adapter on the client                                          |
| JWT issuance                                                                                                                   | Client's Better Auth JWT plugin (`authClient.token()` → `/api/auth/token`) |
| JWKS publication                                                                                                               | Client's Better Auth (`/api/auth/jwks`)                                    |
| JWT verification, role/ownership enforcement                                                                                   | **`krishihaat-server`** (this repository)                                  |
| Admin bootstrap and operator verification                                                                                      | Client UI + server admin endpoints (A18)                                   |

The backend never creates sessions and never handles passwords. It verifies a token and then authorizes the request.

## 2. Critical decision: JWKS vs shared secret

**Documented Better Auth behaviour (official docs):**

- `jwt()` plugin signs tokens with a locally managed key pair; default algorithm **EdDSA / Ed25519**, alternatives ES256, RSA256, PS256, etc.
- Public keys are published at `<client baseURL>/api/auth/jwks`; tokens carry `kid` in the header.
- Verifiers use `jose` `createRemoteJWKSet(new URL("<baseURL>/api/auth/jwks"))` + `jwtVerify(token, JWKS, { issuer, audience })`.
- `iss` and `aud` default to the Better Auth `baseURL`; default expiry is **15 minutes**.
- By default the **entire user object** is placed in the payload; `definePayload` can narrow it.
- The plugin adds an auth-managed `jwks` collection (not a business collection).
- HS256 symmetric signing appears in a recent upstream PR; it is **not the documented default** and disables JWKS publication.

**Implication for this repo (confirmed):** `JWT_SECRET` in `.env.example` and `config.jwt.secret` are wrong for the chosen strategy. Replacement env vars (to be applied in Phase 2):

```
AUTH_JWKS_URL=https://<client-host>/api/auth/jwks
AUTH_JWT_ISSUER=https://<client-host>
AUTH_JWT_AUDIENCE=https://<client-host>
AUTH_JWT_ALGORITHMS=EdDSA
AUTH_JWT_CACHE_MAX_AGE=3600
```

If instead the client is confirmed to use a shared-secret HS256 setup, then keep `JWT_SECRET` and verify with `jose` using an imported symmetric key — **never** with a homemade `jsonwebtoken` default that ignores `iss`/`aud`/`alg`.

**Still to confirm with the client repo:** the exact `AUTH_JWKS_URL`, issuer/audience values, JWT expiry, and whether `definePayload` narrows the user object (A3). No shared symmetric secret will be used.

## 3. End-to-end flow

```
Browser                krishihaat-client (Better Auth)        krishihaat-server
   |  login / register ------------> |
   |  user doc in `user` collection (role default "user")
   |  authClient.token() ----------> |  -> JWT (kid, iss, aud, exp, sub, [role?])
   |  REST call + Bearer JWT ------------------------------->  |
   |                                                        | 1. parse Authorization header
   |                                                        | 2. verify signature via JWKS (cached by kid)
   |                                                        |    + issuer/audience/exp/alg allowlist
   |                                                        | 3. read user by sub from DB
   |                                                        | 4. attach req.auth { userId, email, role, isVerified }
   |                                                        | 5. authorize(...roles) + ownership checks
   |                                                        | 6. controller/service
   |  <------------------------------ JSON response -------  |
```

## 4. Verification middleware design (`src/middlewares/authenticate.ts`, Phase 2)

1. Require `Authorization: Bearer <token>`; missing/malformed → `401 UNAUTHORIZED`.
2. Verify with `jose`:
   - key set from `AUTH_JWKS_URL` via `createRemoteJWKSet` (cache; refetch on unknown `kid`);
   - `issuer: AUTH_JWT_ISSUER`, `audience: AUTH_JWT_AUDIENCE`, `algorithms: [EdDSA]` (or confirmed alternative);
   - require claims `sub`, `iss`, `aud`, `exp`; small clock tolerance.
   - never accept `alg: none`, never decode-only.
3. Extract identity from `sub` (user id) and `email` fallback; ignore any unverified fields.
4. Load the user from the DB by `_id`:
   - missing user → `401` (deleted/ disabled account);
   - role and `isVerified` come from **the database**, not the token — this prevents stale privileges after an admin demotion and gives immediate revocation on role change (A3).
5. Attach `req.auth` via TypeScript declaration merging in `src/types/express.d.ts`:
   `{ userId: string, email: string, role: "user" | "operator" | "admin", isVerified: boolean }`.
6. Any verification/key-fetch failure → `401`; unexpected infrastructure failure → `502/500` but never leak token contents.

**Tradeoff:** a DB read per authenticated request. Acceptable for this scale; alternative is trusting a narrowly defined token payload (`id`, `email`, `role`) with stale-role risk. Decision needed (A3).

## 5. Role-based authorization design

### 5.1 `authorize(...allowedRoles)` middleware

Used after `authenticate`:

```ts
router.post("/crops", authenticate, authorize("admin"), cropController.create);
router.post("/batches", authenticate, authorize("operator"), batchController.create);
```

It checks `req.auth.role` and returns `403 FORBIDDEN` on mismatch. The verified-operator rule is a service-level check as well (`role === "operator" && isVerified === true`) so a stale/unverified operator cannot bypass it by calling a different route.

### 5.2 Ownership checks (service layer, never controller-only)

| Resource         | `user`              | `operator`                                       | `admin`          |
| ---------------- | ------------------- | ------------------------------------------------ | ---------------- |
| Own profile      | read/update         | read/update                                      | read all         |
| Crops            | read                | read                                             | full CRUD        |
| Batches          | read open           | create/edit **own**                              | all              |
| Orders           | create/read **own** | read orders on **own batches**                   | read all         |
| Payments         | read **own**        | read related to own batches **[ASSUMPTION A20]** | read all         |
| Verify operators | —                   | —                                                | yes              |
| AI insights      | [ASSUMPTION A13]    | [ASSUMPTION A13]                                 | [ASSUMPTION A13] |

Implementation rules:

- Ownership filters are part of the database query (e.g. `Order.find({ buyerEmail: req.auth.email })`), not post-filtering in memory.
- Operators are identified by `operatorEmail` snapshot; if ObjectId references are added later (database design §2), switch to IDs consistently.
- Admin-only mutations: crop CRUD, operator verification, cross-user reads, batch status overrides.
- Role/`isVerified` are never accepted in request bodies; strict Zod schemas reject unknown keys.

## 6. Error responses

| Case                               | Status                      | `code`                    |
| ---------------------------------- | --------------------------- | ------------------------- |
| Missing/bearer malformed           | 401                         | `UNAUTHORIZED`            |
| Invalid signature/exp/iss/aud/kid  | 401                         | `UNAUTHORIZED`            |
| Valid token, user missing in DB    | 401                         | `UNAUTHORIZED`            |
| Wrong role                         | 403                         | `FORBIDDEN`               |
| Unverified operator creating batch | 403                         | `FORBIDDEN`               |
| Accessing another user's record    | 404 or 403 **[ASSUMPTION]** | `NOT_FOUND` / `FORBIDDEN` |

Recommendation: return `404` for other users' records to avoid existence disclosure; confirm with A14/A20.

## 7. Security controls checklist

- HTTPS only in production; never place tokens in query strings or logs.
- Verify signature, `exp`, `iss`, `aud`, `alg`, and `kid`; cache JWKS and refresh on unknown `kid`.
- DB-authoritative role/`isVerified` (A3).
- Strict CORS to `CORS_ORIGIN`; no wildcard in production.
- Strict Zod validation to block mass assignment.
- No token/session/password data in error `details` or logs.
- Rate limiting is unspecified (A19) — recommend on auth-adjacent and AI endpoints.
- Reject tokens with unexpected `typ`/`azp` claims if the client also enables OAuth/MCP plugins (Better Auth docs warn about this).

## 8. Phase 2 acceptance criteria (not started)

1. Config replaced with JWKS URL + issuer/audience (EdDSA); exact client values confirmed.
2. `authenticate` and `authorize` implemented with unit tests (valid token, expired token, wrong issuer, unknown kid, missing user, forbidden role).
3. All non-public routes guarded; ownership tests for user/operator/admin.
4. `.env.example` and README updated; no secret committed.
5. Typecheck + full test suite green.
