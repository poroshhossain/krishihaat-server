# KrishiHaat (Server)

## Project Name

**KrishiHaat** — "krishi" (farming) + "haat" (market) — a Bangladesh-focused agricultural pre-order marketplace backend. This repository is the **Express + MongoDB API**; the frontend lives in the sibling `krishihaat-client` (Next.js) project.

## Purpose

KrishiHaat connects three stakeholders so that harvests can be sold **before they are picked**:

- **Users (buyers)** browse upcoming harvests and pre-order a number of kilograms.
- **Operators (verified farmers)** list one upcoming harvest of a crop as a _batch_, with kg capacity and price.
- **Admins** manage the master crop list, verify operators, and oversee orders and payments.

The API provides authentication (BetterAuth), role-aware data, order/payment tracking through SSLCommerz, and AI-powered insights.

## Live URL

> **TODO:** replace the placeholders below with the real deployed URL.

- **Live API base URL:** `https://<your-deployed-host>/api`
- **Health check:** `https://<your-deployed-host>/health`
- **Local development:** `http://localhost:5000/api` (health: `http://localhost:5000/health`)

## Admin Credentials

> **TODO:** replace with the credentials of the seeded admin account. Do not commit real secrets.

| Field    | Value                      |
| -------- | -------------------------- |
| Email    | `admin@krishihaat.example` |
| Password | `<set-when-seeding-admin>` |
| Role     | `admin`                    |

The admin account is created through BetterAuth and then assigned `role: "admin"`. Admins can verify operators (`isVerified: true`) and perform full CRUD on crops.

## Key Features

- **3 stakeholders** — `user`, `operator`, `admin` roles with a default of `user`.
- **5 own MongoDB collections** — `users`, `crops`, `batches`, `orders`, `payments` (plus BetterAuth's auto-created `session`, `account`, `verification`).
- **Authentication** with BetterAuth; extra profile fields added via `additionalFields`.
- **Crop catalog** — admin-managed master list that batches are created from.
- **Batches** — one upcoming harvest of one crop, with kg capacity, price and harvest date; managed by verified operators.
- **Orders** — buyers pre-order N kg from a batch; order status follows the batch.
- **Payments** — SSLCommerz transaction records (valid, failed or cancelled).
- **Profile images** — uploaded through ImgBB or any image host and stored as `image`.
- **Operator verification** — operators register with `isVerified: false`; an admin verifies them.
- **Bangladesh districts** — `district` is validated against the 64 districts.
- **AI insights module** — dedicated `/api/ai` route group.
- **Modular architecture** — each feature has its own `model / service / controller / route` files under `src/modules/`.

## npm Packages Used

Runtime dependencies (from `package.json`):

| Package         | Version    | Purpose                                              |
| --------------- | ---------- | ---------------------------------------------------- |
| `express`       | `^5.3.0`   | HTTP server and routing                              |
| `mongoose`      | `^9.13.6`  | MongoDB object modelling (all 5 collection models)   |
| `mongodb`       | `^7.10.1`  | MongoDB driver used by Mongoose                      |
| `cors`          | `^2.8.6`   | Cross-origin resource sharing for the Next.js client |
| `dotenv`        | `^18.0.10` | Loads `.env` configuration                           |
| `helmet`        | `^9.0.0`   | Security HTTP headers                                |
| `zod`           | `^4.6.7`   | Request and environment validation schemas           |
| `@google/genai` | `^3.11.1`  | Official Google Gemini SDK for the Harvest Assistant |

Dev dependencies:

| Package                  | Version    | Purpose                                         |
| ------------------------ | ---------- | ----------------------------------------------- |
| `typescript`             | `^6.0.3`   | Type checking / compilation to `dist/`          |
| `tsx`                    | `^4.23.16` | Running and watching TypeScript in development  |
| `eslint`                 | `^10.17.0` | Linting                                         |
| `typescript-eslint`      | `^8.76.0`  | TypeScript ESLint parser/rules                  |
| `@eslint/js`             | `^10.0.1`  | Base JavaScript lint rules                      |
| `eslint-config-prettier` | `^10.2.0`  | Disables formatting conflicts in ESLint         |
| `prettier`               | `^3.10.3`  | Formatting                                      |
| `mongodb-memory-server`  | `^12.0.0`  | Temporary MongoDB for database tests (dev only) |
| `@types/express`         | `^5.0.6`   | Express type definitions                        |
| `@types/cors`            | `^2.8.19`  | CORS type definitions                           |
| `@types/node`            | `^26.6.12` | Node.js type definitions                        |

TypeScript is pinned to 6.0.3 because `typescript-eslint` does not support the TypeScript 7 compiler API; strict mode is unchanged. `cookie-parser` is intentionally not installed: the backend verifies bearer JWTs, not cookies.

> Planned integrations mentioned in the design (BetterAuth on the client, SSLCommerz, Gemini, ImgBB upload) are configured through environment variables but are not yet wired into the API. See the phase status below.

## Getting Started

```bash
npm install
cp .env.example .env    # then set MONGO_URI, PORT and CORS_ORIGINS
npm run dev             # http://localhost:5000
```

Build and run in production:

```bash
npm run build
npm start
```

Environment variables (see `.env.example` for the full template):

| Variable                    | Example                                       | Description                                           |
| --------------------------- | --------------------------------------------- | ----------------------------------------------------- |
| `PORT`                      | `5000`                                        | Port the API listens on                               |
| `NODE_ENV`                  | `development`                                 | `production` hides internal error details             |
| `MONGO_URI`                 | `mongodb://127.0.0.1:27017/krishihaat`        | MongoDB connection string (**required**)              |
| `CORS_ORIGINS`              | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed browser origins               |
| `CORS_ORIGIN`               | `http://localhost:3000`                       | Single-origin fallback (then `CLIENT_URL`)            |
| `CLIENT_URL`                | `http://localhost:3000`                       | Base URL used for payment return URLs                 |
| `AUTH_BASE_URL`             | `http://localhost:3000`                       | Better Auth baseURL (default iss/aud and JWKS source) |
| `AUTH_JWKS_URL`             | `http://localhost:3000/api/auth/jwks`         | Optional override of the client's JWKS endpoint       |
| `AUTH_JWT_ISSUER`           | `http://localhost:3000`                       | Expected JWT `iss`                                    |
| `AUTH_JWT_AUDIENCE`         | `http://localhost:3000`                       | Expected JWT `aud`                                    |
| `AUTH_JWT_ALGORITHMS`       | `EdDSA`                                       | Permitted signing algorithms                          |
| `SSLCOMMERZ_STORE_ID`       | `<sandbox store id>`                          | SSLCommerz sandbox store ID (Phase 4)                 |
| `SSLCOMMERZ_STORE_PASSWORD` | `<sandbox password>`                          | SSLCommerz sandbox store password (Phase 4)           |
| `SSLCOMMERZ_IS_SANDBOX`     | `true`                                        | Selects the sandbox API host                          |
| `SSLCOMMERZ_BASE_URL`       | `https://sandbox.sslcommerz.com`              | Optional explicit gateway host                        |
| `SSLCOMMERZ_SUCCESS_URL`    | `http://localhost:5000/api/payments/success`  | Success callback — must point to this Express server  |
| `SSLCOMMERZ_FAIL_URL`       | `http://localhost:5000/api/payments/fail`     | Failure callback — Express server                     |
| `SSLCOMMERZ_CANCEL_URL`     | `http://localhost:5000/api/payments/cancel`   | Cancel callback — Express server                      |
| `SSLCOMMERZ_IPN_URL`        | `https://host/api/payments/ipn`               | Optional IPN callback                                 |
| `GEMINI_API_KEY`            | `<gemini key>`                                | Server-only Google Gemini API key                     |
| `GEMINI_MODEL`              | `gemini-4-hydrogen`                           | Current Gemini model used by `@google/genai`          |
| `AI_RATE_LIMIT_MAX`         | `10`                                          | Max assistant requests per user per window            |
| `AI_RATE_LIMIT_WINDOW_MS`   | `3600000`                                     | Rate-limit window in milliseconds                     |

## Authentication & authorization

The client (separate repo) issues a Better Auth JWT via `authClient.token()` and sends `Authorization: Bearer <JWT>`. The server verifies it against the client's published JWKS with `jose` (signature, `iss`, `aud`, `exp`, algorithm allowlist). Identity comes from the verified token; role and `isVerified` always come from the `user` collection. Middlewares: `verifyToken`, `verifyUser`, `verifyOperator`, `verifyOperatorOrAdmin`, `verifyAdmin`. Protected routes reject invalid tokens with `401` and wrong roles with `403`; operators cannot manage other operators' batches and buyers cannot read other buyers' orders. Exact client configuration: [docs/CLIENT_AUTH_CONFIG.md](./docs/CLIENT_AUTH_CONFIG.md).

## API Routes

| Base path       | Module                        |
| --------------- | ----------------------------- |
| `/api/crops`    | Crop catalog (admin CRUD)     |
| `/api/batches`  | Harvest batches               |
| `/api/orders`   | Buyer pre-orders              |
| `/api/payments` | SSLCommerz payment records    |
| `/api/ai`       | AI insights                   |
| `/api/admin`    | Admin-only routes (scaffold)  |
| `/api/health`   | Liveness check                |
| `/health`       | Liveness check (legacy alias) |

## Database layer

Five Mongoose models, each inside its module:

| Module    | Model     | Collection                                                     |
| --------- | --------- | -------------------------------------------------------------- |
| `user`    | `User`    | `user` (Better Auth's own collection — reused, not duplicated) |
| `crop`    | `Crop`    | `crops`                                                        |
| `batch`   | `Batch`   | `batches`                                                      |
| `order`   | `Order`   | `orders`                                                       |
| `payment` | `Payment` | `payments`                                                     |

Enums, required fields, finite-number checks, explicit named indexes (including unique crop `name` and unique `tranId`), `ref` references, and timestamps are defined in the models. `availableKg` is clamped to `≤ totalKg` and defaults to `totalKg`; order `totalAmount` is always recomputed server-side. The former `aiinsights` model was deleted — AI insights are not persisted. See [DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md).

## Error responses

All handled errors use the same shape so the client can rely on it:

```json
{
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "details": []
}
```

`code` is one of `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VALIDATION_ERROR`, `PAYMENT_ERROR`, `INTERNAL_ERROR`. Library errors are mapped centrally: Mongoose `CastError`/`ValidationError` → `400`, duplicate key (`11000`) → `409`, Zod parse failures → `422`, body-parser errors → `400`, unexpected errors → `500` (details hidden in production).

## Testing

```bash
npm run typecheck   # tsc --noEmit (includes tests)
npm run build       # clean dist + compile production files (tests excluded)
npm test            # node:test via tsx; *.test.ts under src/ only
npm run lint        # eslint .
npm run format:check # prettier --check .
npm run format      # prettier --write .
```

Current suite (149 tests) covers config loading, error classes, error/validation/async middlewares, CORS and Helmet headers, both health paths, the 404 handler and malformed JSON handling. `src/database.test.ts` starts an in-memory MongoDB to verify the connection, the exact five-collection inventory, all indexes, schema validation, defaults, uniqueness and references. No external database is required to run `npm test`. Build output excludes test files so `npm test` cannot pick up stale compiled tests.

## Phase status

- [x] **Phase 1 — Foundation:** env config, typed errors, centralized error mapping, Zod validation middleware, async handler, test runner.
- [ ] Phase 2 — Auth/RBAC (JWT verification + role/ownership guards)
- [ ] Phase 3 — Domain correctness (admin crops, verified-operator batches, server-priced orders)
- [ ] Phase 4 — Payment (SSLCommerz, idempotency, atomic stock updates)
- [ ] Phase 5 — AI (stateless Gemini endpoint; no extra collection)
- [ ] Phase 6 — Full test coverage + API contract documentation

## Project Structure

```
src/
├── app.ts              # Express app, middleware, routes, error handlers
├── server.ts           # DB connection + listen
├── config/             # env (Zod-validated), cors, database connection
├── errors/             # typed AppError hierarchy
├── middlewares/        # asyncHandler, validate, error + not-found handlers
├── routes/             # top-level /api router
├── utils/              # health handler, parseList, objectId helpers
├── types/              # Express request augmentation
└── modules/
    ├── user/           # user.model.ts (BetterAuth `user` collection)
    ├── crop/
    ├── batch/
    ├── order/
    ├── payment/
    ├── ai/
    └── admin/          # scaffold for admin-only routes
```

See [MEMORY.md](./MEMORY.md) for the full data-model design.

## Design documents (architecture phase)

- [PROJECT_ANALYSIS.md](./docs/PROJECT_ANALYSIS.md) — requirements, business rules, ambiguities, risks
- [DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md) — five schemas, indexes, relationships, aggregations
- [API_DOCUMENTATION.md](./docs/API_DOCUMENTATION.md) — proposed REST contract
- [AUTHENTICATION_FLOW.md](./docs/AUTHENTICATION_FLOW.md) — Better Auth JWT verification and RBAC
- [PAYMENT_FLOW.md](./docs/PAYMENT_FLOW.md) — SSLCommerz lifecycle, idempotency, atomic stock
- [DEVELOPMENT_ROADMAP.md](./docs/DEVELOPMENT_ROADMAP.md) — phases, gates, definition of done

> The Assignment 10 requirement document was not present in this repository or its history and will be supplied by the owner; design documents mark unverified items as open questions (A1–A20). Confirmed so far: JWKS/EdDSA auth, deduction on validated payment, replica-set MongoDB. Do not implement phases 2+ until the remaining decisions are confirmed and the docs are reviewed against Assignment 10.

## Initialization verification

Executed and passing in this repository:

| Command                | Result                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `npm run dev`          | Started with a temporary MongoDB instance; `GET /api/health` returned `200 {"status":"ok"}` |
| `npm run typecheck`    | Exit 0                                                                                      |
| `npm run build`        | Exit 0; `dist/` contains no test files                                                      |
| `npm test`             | 149 passed, 0 failed (includes replica-set MongoDB, JWT/JWKS, payment, admin and AI tests)  |
| `npm run lint`         | Exit 0                                                                                      |
| `npm run format:check` | All matched files formatted                                                                 |
