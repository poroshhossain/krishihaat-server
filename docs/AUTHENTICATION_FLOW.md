# KrishiHaat Server — Authentication & Authorization

> **Status:** Implemented. `verifyToken`, `verifyUser`, `verifyOperator`, `verifyOperatorOrAdmin` and `verifyAdmin` are in `src/modules/auth/`.
> The exact client-side Better Auth configuration is documented in [CLIENT_AUTH_CONFIG.md](./CLIENT_AUTH_CONFIG.md). No shared JWT secret is used.

## 1. Division of responsibility

| Concern                                                                                                                                | Owner                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Signup, login, sessions, password handling                                                                                             | `krishihaat-server` via Better Auth + MongoDB adapter                 |
| User document in the singular `user` collection (`additionalFields`: `role`, `phone`, `district`, `address`, `farmName`, `isVerified`) | Better Auth adapter on the server                                     |
| JWT issuance                                                                                                                           | Server's Better Auth JWT plugin (`GET /api/auth/token`)               |
| JWKS publication                                                                                                                       | Server's Better Auth (`GET /api/auth/jwks`)                           |
| JWT verification, role/ownership enforcement                                                                                           | **`krishihaat-server`** middleware                                    |
| Admin bootstrap and operator verification                                                                                              | Seed + server admin endpoint `PATCH /api/admin/users/:id/verify`      |

## 2. Verified signing configuration

Verified from the official Better Auth JWT-plugin documentation:

- `jwt()` signs tokens with a locally managed key pair; **default `EdDSA` / Ed25519**.
- JWKS is published at `{baseURL}/api/auth/jwks`; the token header carries `kid`.
- `iss` and `aud` default to the Better Auth `baseURL`; default expiry is **15 minutes**.
- `sub` is the user id; `email` is present in the default payload (and is included explicitly via `definePayload` in the required client config).
- The plugin adds an auth-managed `jwks` collection — not one of the five business collections.
- Session cookie-cache JWTs (HS256) are a different mechanism and are **not** accepted here.

Backend environment (replaces the old `JWT_SECRET`):

```
AUTH_BASE_URL=http://localhost:3000
AUTH_JWKS_URL=http://localhost:3000/api/auth/jwks   # optional override
AUTH_JWT_ISSUER=http://localhost:3000                # optional override
AUTH_JWT_AUDIENCE=http://localhost:3000              # optional override
AUTH_JWT_ALGORITHMS=EdDSA                            # algorithm allowlist
```

`jose` verifies signature, `iss`, `aud`, `exp` and the algorithm allowlist in one `jwtVerify()` call using `createRemoteJWKSet`, which caches keys and refetches on an unknown `kid`.

## 3. Request flow

```
Browser -> server: GET /api/auth/token (Better Auth, session cookie) -> JWT (kid, iss, aud, exp, sub, email)
Browser -> server: Authorization: Bearer <JWT>

verifyToken   : parse header, JWKS-verify, validate sub/email, store on res.locals
verifyUser    : load user by verified email from the `user` collection,
                attach SAFE req.auth { userId, name, email, role, isVerified, farmName }
verifyOperator: role === "operator" && isVerified === true
verifyAdmin   : role === "admin"
controller    : server-controlled data + ownership-scoped service query
```

Invalid/missing token → `401 UNAUTHORIZED`. Valid token with wrong role → `403 FORBIDDEN`. Verified operator check is enforced before any batch mutation.

## 4. Implementation files

| File                                  | Purpose                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| `src/config/env.ts`                   | Validated `auth` config (JWKS URL, issuer, audience, algorithms)                      |
| `src/modules/auth/auth.validation.ts` | Zod schema for verified claims (`sub`, `email`)                                       |
| `src/modules/auth/auth.verifier.ts`   | `createTokenVerifier` using `jose` JWKS verification                                  |
| `src/modules/auth/auth.middleware.ts` | `verifyToken`, `verifyUser`, `verifyOperator`, `verifyOperatorOrAdmin`, `verifyAdmin` |
| `src/types/express.d.ts`              | `Request.auth` typing                                                                 |
| `src/modules/*/*.route.ts`            | Guards applied to protected routes                                                    |
| `src/modules/*/*.ownership.ts`        | Batch/order ownership middleware                                                      |
| `src/modules/*/*.validation.ts`       | Strict body schemas excluding privileged fields                                       |

`req.auth` contains only identity and DB-authoritative authorization fields — never the token, secret, or arbitrary user document fields.

## 5. Role matrix

| Resource                                         | `user`              | `operator`                                          | `admin`             |
| ------------------------------------------------ | ------------------- | --------------------------------------------------- | ------------------- |
| Own profile (`/api/users/me`)                    | read/update         | read/update                                         | read all            |
| Verify operators (`/api/admin/users/:id/verify`) | —                   | —                                                   | yes                 |
| Crops                                            | read                | read                                                | full CRUD           |
| Batches                                          | read                | create/manage **own**, only when verified           | manage all          |
| Orders                                           | create/read **own** | read orders on **own batches**, update their status | read all            |
| Payments                                         | read **own**        | read related to own batches                         | read all            |
| AI insights                                      | not yet implemented | not yet implemented                                 | not yet implemented |

Ownership is enforced as a **query filter** (`Order.find({ buyerEmail })`, `Batch.findOneAndUpdate({ _id, operatorEmail })`) and additionally by `requireBatchOwnership` / `requireOrderOwnership` middleware. A failed ownership check yields `403` for mutation attempts and `404` for reads of another party's records.

## 6. Security guarantees

- Email used for authorization comes **only from the signature-verified token**, then the user is loaded from the DB.
- Role and `isVerified` come **only from the DB**, so demotion takes effect immediately and token role claims cannot escalate.
- Strict Zod schemas reject `role`, `isVerified`, `email`, `buyerEmail`, prices, totals, `availableKg` and operator identity in request bodies.
- A user cannot promote themselves: profile updates whitelist only `name`, `phone`, `district`, `address`, `farmName`, `image`; operator verification is admin-only and accepts only `{ isVerified: true }`.
- Operators cannot manage another operator's batches; buyers cannot view another buyer's orders.
- No token in query strings or logs; uniform `401`/`403` error payloads via the centralized error handler.

## 7. Tests

`src/modules/auth/auth.middleware.test.ts` generates a real Ed25519 key pair, publishes a local JWKS, signs valid/expired/wrong-issuer/wrong-audience/wrong-algorithm tokens, and asserts:

- valid token accepted, missing/malformed/expired/wrong `iss`/`aud`/`alg` rejected with 401;
- tokens without `email` rejected;
- DB user missing → 401;
- body/token role claims ignored in favour of DB role;
- verified operator allowed, buyer and unverified operator rejected with 403;
- admin guard and operator-or-admin guard behaviour;
- unauthenticated guards → 401.

`src/validation.test.ts` asserts privileged fields are rejected by strict schemas. `src/app.test.ts` checks protected routes return 401 while public catalog/health reads stay open. `src/database.test.ts` asserts ownership-scoped queries isolate operators and buyers.

Full suite: 149 tests passing (see README for the current count).
