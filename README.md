# KrishiHaat Server

- **Live site:** https://krishihaat.vercel.app
- **AI:** *KrishiHaat Harvest Assistant* (`POST /api/ai/harvest-assistant`) — a Google Gemini assistant that extracts buyer intent, queries real open batches from MongoDB and returns grounded recommendations with batch links. The Gemini API key stays server-only in `.env`.

## Project purpose

KrishiHaat ("krishi" = farming, "haat" = market) is a Bangladesh-focused agricultural **pre-order marketplace**. Buyers reserve kilograms from an upcoming harvest before it is picked; verified farmers (operators) publish harvest batches; admins manage the crop catalog, verify operators and oversee orders and payments.

This repository is the **Express + MongoDB backend only**. The Next.js frontend lives in the separate `krishihaat-client` repository. The two communicate exclusively through REST APIs; no backend source is imported into the frontend.

## Technology stack

| Layer                 | Technology                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| Runtime / HTTP        | Node.js, Express 5                                                                              |
| Language              | TypeScript (strict mode), tsx for dev                                                           |
| Database              | MongoDB, Mongoose                                                                               |
| Auth                  | Better Auth JWT (JWKS / EdDSA) verified on the server with `jose`; RBAC user / operator / admin |
| Payments              | Stripe Checkout Sessions + signed webhooks, MongoDB transactions                                |
| AI                    | Google Gemini via official `@google/genai` SDK                                                  |
| Validation / security | Zod, Helmet, CORS allowlist, rate limiting                                                      |
| Tooling               | ESLint, Prettier, `node:test`                                                                   |

Exactly five business collections are used: `user` (Better Auth's own collection, reused as the application users collection), `crops`, `batches`, `orders`, `payments`. Auth-managed `account`, `session`, `verification` and `jwks` collections are not business collections.

## Installation

```bash
npm install
cp .env.example .env     # then edit values
npm run dev              # http://localhost:5000
```

Requirements: Node.js 20+, MongoDB **replica set or Atlas** (multi-document transactions are used by payment fulfilment). For local development, `mongodb-memory-server` is used only in tests; use a single-node replica set for payment testing.

### Scripts

| Script                            | Purpose                                                            |
| --------------------------------- | ------------------------------------------------------------------ |
| `npm run dev`                     | Watch-mode TypeScript server                                       |
| `npm run build`                   | Clean `dist/` and compile production files (tests excluded)        |
| `npm start`                       | Run compiled server                                                |
| `npm run typecheck`               | `tsc --noEmit`                                                     |
| `npm test`                        | `node:test` via tsx (includes in-memory/replica-set MongoDB tests) |
| `npm run lint` / `lint:fix`       | ESLint                                                             |
| `npm run format` / `format:check` | Prettier                                                           |
| `npm run seed`                    | Idempotent demo/QA data seed (guarded)                             |

## Environment variables

| Variable                    | Example                                       | Description                                                                         |
| --------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------- |
| `PORT`                      | `5000`                                        | API port                                                                            |
| `NODE_ENV`                  | `development`                                 | `production` hides error details and **blocks seeding**                             |
| `MONGO_URI`                 | `mongodb://127.0.0.1:27017/krishihaat`        | MongoDB connection (required)                                                       |
| `CLIENT_URL`                | `http://localhost:3000`                       | Frontend origin used for URL defaults                                               |
| `CORS_ORIGINS`              | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed browser origins (fallback `CORS_ORIGIN`, then `CLIENT_URL`) |
| `AUTH_BASE_URL`             | `http://localhost:3000`                       | Better Auth baseURL; default issuer/audience and JWKS source                        |
| `AUTH_JWKS_URL`             | `http://localhost:3000/api/auth/jwks`         | Optional JWKS override                                                              |
| `AUTH_JWT_ISSUER`           | `http://localhost:3000`                       | Expected JWT `iss`                                                                  |
| `AUTH_JWT_AUDIENCE`         | `http://localhost:3000`                       | Expected JWT `aud`                                                                  |
| `AUTH_JWT_ALGORITHMS`       | `EdDSA`                                       | Permitted signing algorithms                                                        |
| `STRIPE_SECRET_KEY`         | `sk_test_...`                                 | Server-only Stripe secret key (test mode locally)                                   |
| `STRIPE_WEBHOOK_SECRET`     | `whsec_...`                                   | Server-only webhook signing secret from Stripe CLI / Dashboard                      |
| `STRIPE_CURRENCY`           | `bdt`                                         | Stripe presentment currency; no conversion is performed                             |
| `STRIPE_SUCCESS_URL`        | `http://localhost:3100/payment/success`       | Browser return URL after Checkout                                                    |
| `STRIPE_CANCEL_URL`         | `http://localhost:3100/payment/cancel`        | Browser return URL when Checkout is cancelled                                        |
| `FRONTEND_URL`              | `http://localhost:3100`                       | Public frontend origin                                                               |
| `BACKEND_URL`               | `http://localhost:5000`                       | Public API origin                                                                    |
| `GEMINI_API_KEY`            | `<key>`                                       | Server-only Gemini key                                                              |
| `GEMINI_MODEL`              | `gemini-4-hydrogen`                           | Current Gemini model                                                                |
| `AI_RATE_LIMIT_MAX`         | `10`                                          | Assistant requests per user per window                                              |
| `AI_RATE_LIMIT_WINDOW_MS`   | `3600000`                                     | Rate-limit window                                                                   |
| `SEED_ALLOW`                | `true`                                        | Explicit opt-in required for seeding                                                |
| `SEED_ADMIN_EMAIL`          | `admin@krishihaat.test`                       | Protected admin seeding email                                                       |
| `SEED_ADMIN_PASSWORD`       | `<10+ chars>`                                 | Protected admin seeding password                                                    |

Never commit `.env`. The client's required Better Auth configuration is documented in `docs/CLIENT_AUTH_CONFIG.md`.

## API documentation

Base URL: `http://localhost:5000/api`. Health: `GET /health` and `GET /api/health`.
All protected endpoints require `Authorization: Bearer <Better Auth JWT>`. Errors use `{ message, code, details? }`.

| Method                      | Path                                                            | Access                                          |
| --------------------------- | --------------------------------------------------------------- | ----------------------------------------------- |
| GET / POST / PATCH / DELETE | `/api/crops`                                                    | Public reads (active only), admin mutations     |
| GET / POST / PATCH / DELETE | `/api/batches`                                                  | Public reads, verified-operator/admin mutations |
| PATCH                       | `/api/batches/:id/status`                                       | Owner operator / admin                          |
| GET                         | `/api/batches/:id/orders`                                       | Owner operator / admin                          |
| GET                         | `/api/batches/mine`                                             | Operator / admin                                |
| GET                         | `/api/operator/stats`                                           | Verified operator                               |
| GET                         | `/api/operator/batches/:id/orders`                              | Verified owner operator                         |
| POST / GET                  | `/api/orders`, `/api/orders/my`, `/api/orders/:id`              | Buyer-owned, operator batch-scoped, admin all   |
| PATCH                       | `/api/orders/:id/status`                                        | Operator / admin                                |
| POST                        | `/api/payments/checkout-session`                                        | Buyer                                           |
| POST                        | `/api/payments/webhook`                                         | Public Stripe webhook (signature verified)      |
| GET                         | `/api/payments/verify/:orderId`                                 | Owning buyer, database-backed status            |
| GET                         | `/api/payments`, `/api/payments/my`, `/api/payments/:id`        | Authenticated, role-scoped                      |
| POST                        | `/api/ai/harvest-assistant`                                     | Buyer                                           |
| GET / PATCH                 | `/api/admin/users`, `/api/admin/users/:id/verify`               | Admin                                           |
| GET                         | `/api/admin/batches`, `/api/admin/payments`, `/api/admin/stats` | Admin                                           |

Detailed contracts: `docs/API_DOCUMENTATION.md`, `docs/AUTHENTICATION_FLOW.md`, `docs/PAYMENT_FLOW.md`, `docs/AI_ASSISTANT_API.md`.

## KrishiHaat Harvest Assistant

The Harvest Assistant is a Gemini-powered, grounded recommender available at `/ai-assistant` in the client. It understands a buyer's crop preference, quantity and district, then searches **real open batches in MongoDB** and asks Gemini to rank and explain only those records. It never invents batches, prices, availability, farms or delivery promises, and clearly reports when nothing matches.

Configuration (server-only):

```env
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-4-hydrogen
AI_RATE_LIMIT_MAX=10
AI_RATE_LIMIT_WINDOW_MS=3600000
```

1. Create an API key in Google AI Studio and put it **only** in `krishihaat-server/.env` — never in the client.
2. Choose a model available to that key via `GEMINI_MODEL`.
3. Tune the per-user fixed-window limit with `AI_RATE_LIMIT_MAX` / `AI_RATE_LIMIT_WINDOW_MS`.
4. Test with real API data: start the server, sign in as a buyer, open `/ai-assistant`, and ask "I need 10 kg mangoes delivered in Dhaka." The answer must reference actual open batches with real prices and quantities.
5. Automated tests inject a fake Gemini client and real in-memory batches; no live quota or credentials are needed: `npx tsx --test src/modules/ai/ai.routes.test.ts`.

Quota exhaustion returns a friendly 503; invalid messages return 422; unauthenticated or non-buyer calls return 401/403.

## Seed instructions

The seed creates at least 8 crops, 2 verified operators, 10 batches (open, sold-out, dispatched, delivered), several paid orders and payment history, plus one admin. It is **idempotent**: deterministic IDs and `$setOnInsert` mean existing documents are never overwritten.

```bash
# .env (development only):
SEED_ALLOW=true
SEED_ADMIN_EMAIL=admin@krishihaat.test
SEED_ADMIN_PASSWORD=choose-a-long-random-password

npm run seed
```

Safety rules: refuses when `NODE_ENV=production`; refuses without `SEED_ALLOW=true`; admin password must be 10+ characters and is hashed (never stored plaintext); if the admin email already exists with a non-admin role, seeding aborts. To use the seeded admin, sign in from the client and promote/verify as needed — public registration can never create an admin.

Full details, safety notes and relationship verification: `docs/SEED_DATA.md`.

### Development test accounts (local seed only)

| Role | Email | Password |
| --- | --- | --- |
| Admin | `poroshdevhub@gmail.com` | `ASDasd123@` |
| Verified operator | `operator1@krishihaat.test` | `ASDasd123@` |
| Verified operator | `operator2@krishihaat.test` | `ASDasd123@` |
| Buyer | `buyer1@krishihaat.test` | `ASDasd123@` |

Never reuse development credentials in production; `SEED_ALLOW` must be false there.

### Payment provider note (Assignment 10 deviation)

Assignment 10 specifies SSLCommerz, but this implementation uses **Stripe Checkout + signed webhooks** per an explicit project requirement to replace SSLCommerz. Payments stay in BDT (`STRIPE_CURRENCY=bdt`, a supported two-decimal Stripe presentment currency) with no currency conversion. Assignment functionality is preserved: server-side pricing, atomic stock deduction, failed/cancelled handling, `refund_pending` on cancellation, duplicate prevention, and aggregation-based dashboards. `/payment/fail` redirects to `/payment/cancel`.

## Testing and quality assurance

```bash
npm run typecheck
npm test
npm run build
```

See `docs/QA_REPORT.md` for the coverage matrix and actual command results, and `docs/REMAINING_ISSUES.md` for known gaps. Tests never use real production credentials or live third-party APIs.

## Deployment

1. Provision MongoDB as a replica set / Atlas and set `MONGO_URI`.
2. Set every environment variable above with production values; keep `NODE_ENV=production` and never set `SEED_ALLOW=true`.
3. `npm ci && npm run build && npm start`.
4. Terminate TLS at a reverse proxy; set `CORS_ORIGINS` to the real frontend origin(s).
5. Configure the client's Better Auth JWT plugin exactly as in `docs/CLIENT_AUTH_CONFIG.md`; ensure `AUTH_JWKS_URL` is reachable from the server.
6. Configure the Stripe webhook endpoint to `https://<api>/api/payments/webhook` and use test-mode keys first.
7. Run a post-deploy check of `GET /health`, a protected route (expect 401), and one sandbox payment end-to-end.
8. Add monitoring for Gemini quota and a reconciliation job for lost payment callbacks (see `REMAINING_ISSUES.md`).

## Design documents

- `docs/PROJECT_ANALYSIS.md` — business rules and ambiguities
- `docs/DATABASE_DESIGN.md` — schemas, indexes, aggregations
- `docs/API_DOCUMENTATION.md` — endpoint contracts
- `docs/AUTHENTICATION_FLOW.md` — JWT/JWKS and RBAC
- `docs/PAYMENT_FLOW.md` — Stripe Checkout lifecycle
- `docs/CLIENT_AUTH_CONFIG.md` — required client Better Auth config
- `docs/AI_ASSISTANT_API.md` — frontend contract for the Harvest Assistant
- `docs/DEVELOPMENT_ROADMAP.md`, `docs/QA_REPORT.md`, `docs/REMAINING_ISSUES.md`

> The original Assignment 10 document was not available in this repository; assumptions are recorded in `docs/PROJECT_ANALYSIS.md`.
