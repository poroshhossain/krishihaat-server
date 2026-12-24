# KrishiHaat Server — Production API

> **Live frontend:** https://krishihaat-client-iota.vercel.app  
> **Live backend:** https://krishihaat-server-tau.vercel.app  
> **Payment currency:** BDT (`STRIPE_CURRENCY=bdt`, no conversion) · **Auth:** Better Auth (EdDSA JWT/JWKS) · **AI:** Google Gemini (server-only)

KrishiHaat is a Bangladesh farm-to-home harvest pre-order platform. Verified grower groups ("operators") publish upcoming harvest batches, buyers reserve kilograms and pay online, and admins manage crops, operator verification and analytics.

This is the **Express 5 + TypeScript + MongoDB/Mongoose backend only**. The separate `krishihaat-client` Next.js app consumes these REST APIs; no backend code is imported into the frontend.

---

## 1. Architecture

```
src/
  app.ts                 # Express app (default export — Vercel serverless entry, no app.listen)
  server.ts              # Local dev/production node entry (calls connectDatabase + app.listen)
  routes/index.ts        # /api router mounting feature modules
  config/                # env.ts (Zod-validated), database.ts (cached promise), cors.ts
  middlewares/           # ensure-database.ts, validate.ts, asyncHandler.ts, error.middleware.ts
  errors/AppError.ts     # Uniform { message, code, details? } error model
  lib/auth.ts            # Single Better Auth instance (MongoDB adapter, JWT plugin, globalThis cache)
  modules/
    auth/                # JWT/JWKS verifier, role permissions, registration sanitization, password policy
    user/                # user.model, user.route, user.controller, user.service, buyer dashboard aggregation
    crop/                # crop.model, crop.route, crop.controller, crop.service, crop.validation
    batch/               # batch.model, batch.route, operator.route, query builder, ownership, aggregations
    order/               # order.model, order.route, rules, atomic reservation, ownership
    payment/             # Stripe Checkout, signed webhook, transactional settlement, reconciliation
    ai/                  # Harvest Assistant (Gemini client, grounded DB search, rate limit, model check)
    admin/               # Admin analytics, user verification, batch/payment overview aggregations
  seed/                  # Guarded idempotent development seed
  utils/                 # health, pagination, objectId, parseList
```

**Five business collections:** `user` (Better Auth's collection, reused via `additionalFields`), `crops`, `batches`, `orders`, `payments`. Better Auth also manages `account`, `session`, `verification`; payment idempotency uses internal `stripe_events`.

**Request lifecycle (local & Vercel):**
1. Helmet, CORS allowlist (`CORS_ORIGINS`, `credentials: true`).
2. `/health` and `/api/health` (liveness, no DB dependency).
3. `ensureDatabase` middleware → awaits `connectDatabase()` on every `/api/*` request; returns `503` on failure.
4. Better Auth handler at `/api/auth/*splat` (raw stream) → Stripe webhook raw body → JSON parsers → feature routers → `notFoundHandler` + `errorHandler`.

**Connection caching:** `connectDatabase()` caches the `mongoose.connect()` promise on `globalThis`, resets it on failure, never calls `process.exit()`, and keeps Mongoose buffering enabled as a safety net. Better Auth's `MongoClient` and instance are also cached on `globalThis`. `server.ts` warms the same cached connection before `app.listen()`.

---

## 2. Stack

| Layer | Technology |
| --- | --- |
| Runtime / HTTP | Node.js 20+, Express 5, Helmet 9, CORS |
| Language | TypeScript 6 (strict, ESM `Node16`) |
| Database | MongoDB Atlas (replica set required for Stripe transactions), Mongoose 9 |
| Auth | Better Auth 1.7 (MongoDB adapter, JWT/JWKS EdDSA, `jose` verifier, RBAC) |
| Payments | Stripe 23 (`stripe` Checkout Sessions, signed webhooks, MongoDB transactions) |
| AI | `@google/genai` (official SDK), Zod-validated structured responses |
| Validation / errors | Zod 4 (`.strict()`), centralized `AppError` + `errorHandler` |
| Testing / tooling | `node:test` via `tsx`, `mongodb-memory-server`, ESLint, Prettier |

---

## 3. Local development

```bash
npm install
cp .env.example .env        # fill in secrets; never commit .env
npm run dev                 # http://localhost:5000
```

For local API calls from `krishihaat-client`, use `NEXT_PUBLIC_API_URL=http://localhost:5000/api` and `NEXT_PUBLIC_AUTH_URL=http://127.0.0.1:5000` (IPv4 avoids Node's `::1` resolution on Windows). The client proxies `/api/auth/*` to this server.

### Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Watch-mode TS server via `tsx` |
| `npm run build` | Clean `dist/` and compile production JS (tests excluded) |
| `npm start` | Run compiled `dist/server.js` (local production server) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Full `node:test` suite (in-memory / replica-set MongoDB) |
| `npm run lint` / `lint:fix` | ESLint |
| `npm run format` / `format:check` | Prettier |
| `npm run seed` | Guarded idempotent local seed |
| `npm run ai:verify-model` | Verifies `GEMINI_MODEL` is available to `GEMINI_API_KEY` |

---

## 4. Environment variables

Secrets live **only** in the server environment (`.env` locally, Vercel Project Settings in production). Never prefix server secrets with `NEXT_PUBLIC_`. See `.env.example` and `.env.production.example`.

| Variable | Local example | Required | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | `development` | yes | `production` hides error details, enables secure cookies, blocks seeding |
| `PORT` | `5000` | no | Local listen port |
| `MONGO_URI` (alias `MONGODB_URI`) | `mongodb+srv://…` | **yes** | Atlas / replica-set connection string |
| `DB_NAME` | `krishihaat-db` | no | Database shared with Better Auth adapter |
| `MONGO_SERVER_SELECTION_TIMEOUT_MS` | `10000` | no | Serverless connection budget |
| `MONGO_MAX_POOL_SIZE` | `10` | no | Pool cap per instance |
| `BETTER_AUTH_SECRET` | ≥32 random chars | **prod** | Better Auth secret (generated in dev) |
| `AUTH_BASE_URL` (alias `BETTER_AUTH_URL`) | `http://localhost:5000` | **prod** | Backend origin: Better Auth `baseURL`, JWT issuer/audience, JWKS source |
| `AUTH_JWKS_URL`, `AUTH_JWT_ISSUER`, `AUTH_JWT_AUDIENCE` | derived from `AUTH_BASE_URL` | no | Optional overrides |
| `AUTH_JWT_ALGORITHMS` | `EdDSA` | no | Allowed JWT algorithms |
| `AUTH_RATE_LIMIT_MAX` | `30` | no | Better Auth requests/60s/IP |
| `CORS_ORIGINS` | `http://localhost:3000,...` | **prod** | Allowed browser origins; also Better Auth trusted origins |
| `CLIENT_URL`, `FRONTEND_URL` | `http://localhost:3000` | **prod** | Frontend origin for URL defaults / Stripe returns |
| `BACKEND_URL` | `http://localhost:5000` | no | Public API origin |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | — | no | Optional Google OAuth (authorized redirect `{AUTH_BASE_URL}/api/auth/callback/google`) |
| `STRIPE_SECRET_KEY` | `sk_test_…` | **prod** | Stripe secret (server-only) |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | **prod** | Webhook signing secret |
| `STRIPE_CURRENCY` | `bdt` | no | Presentment currency; no conversion |
| `STRIPE_SUCCESS_URL`, `STRIPE_CANCEL_URL` | `http://localhost:3000/payment/…` | **prod** | Deployed frontend return URLs |
| `GEMINI_API_KEY` | — | **prod** | Server-only Gemini key |
| `GEMINI_MODEL` | `gemini-3.1-flash-lite` | **prod** | Model verified with `npm run ai:verify-model` |
| `GEMINI_TIMEOUT_MS` | `12000` | no | Per-request Gemini timeout |
| `AI_RATE_LIMIT_MAX`, `AI_RATE_LIMIT_WINDOW_MS` | `10`, `3600000` | no | Per-user assistant rate limit |
| `SEED_ALLOW` | `true` (dev) / `false` (prod) | no | Explicit seed opt-in |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | see §8 | dev only | Seeded admin credentials (≥10 chars, hashed) |

`CORS_ORIGINS` must contain the **exact** frontend origin (e.g. `https://krishihaat-client-iota.vercel.app`); it is also added to Better Auth `trustedOrigins`. Do not set `AUTH_COOKIE_DOMAIN` for unrelated `vercel.app` subdomains — the frontend proxies `/api/auth/*` instead (see §6).

---

## 5. API surface

Base: `http://localhost:5000/api` (production: `https://krishihaat-server-tau.vercel.app/api`). Liveness: `GET /health`, `GET /api/health` → `{ "status": "ok" }`.

Protected endpoints require `Authorization: Bearer <Better Auth JWT>`. Errors use `{ message, code, details? }` with codes `BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VALIDATION_ERROR`, `PAYMENT_ERROR`, `AI_ERROR`, `INTERNAL_ERROR`.

| Method | Path | Access |
| --- | --- | --- |
| ALL | `/api/auth/*splat` | Better Auth (email/password, JWT/token, JWKS, session, sign-out) |
| GET | `/api/users/me`, `/api/users/stats` | Authenticated; stats buyer-only |
| PATCH | `/api/users/me` | Authenticated self-service profile |
| GET | `/api/crops`, `/api/crops/:id` | Public (active only; admin with Bearer sees inactive too) |
| POST / PATCH / DELETE | `/api/crops`, `/api/crops/:id` | Admin |
| GET | `/api/batches`, `/api/batches/:id` | Public (open + closed details) |
| GET | `/api/batches/mine` | Verified operator / admin (optional `page`/`limit`) |
| POST / PATCH / DELETE | `/api/batches`, `/api/batches/:id` | Verified operator (owner) / admin |
| PATCH | `/api/batches/:id/status` | Owner operator / admin (state machine + order cascade) |
| GET | `/api/batches/:id/orders` | Owner operator / admin |
| GET | `/api/operator/stats`, `/api/operator/dashboard` | Verified operator (aggregations) |
| GET | `/api/operator/batches/:id/summary`, `/api/operator/batches/:id/orders` | Verified owner operator |
| POST | `/api/orders` | Buyer (atomic stock reservation) |
| GET | `/api/orders`, `/api/orders/:id` | Authenticated (buyer own, operator batch-scoped, admin all) |
| GET | `/api/orders/my` | Buyer (paginated + status filter) |
| PATCH | `/api/orders/:id/status` | Owner operator / admin |
| POST | `/api/payments/checkout-session` | Buyer (Stripe Checkout session) |
| POST | `/api/payments/webhook` | Public Stripe webhook (signature verified, raw body) |
| GET | `/api/payments/verify/:orderId` | Owning buyer (reconciles with Stripe) |
| GET | `/api/payments/my` | Buyer (paginated + status filter) |
| GET | `/api/payments`, `/api/payments/:id` | Authenticated (admin/operator overview; buyer scoped on `:id`) |
| POST | `/api/ai/harvest-assistant` | Buyer (rate-limited, Gemini + real MongoDB batches) |
| GET / PATCH | `/api/admin/users`, `/api/admin/users/:id/verify` | Admin |
| GET | `/api/admin/batches`, `/api/admin/payments`, `/api/admin/stats` | Admin (aggregations, optional paging) |

Detailed contracts: `docs/API_DOCUMENTATION.md`, `docs/AUTHENTICATION_FLOW.md`, `docs/PAYMENT_FLOW.md`, `docs/AI_ASSISTANT_API.md`.

---

## 6. Production deployment (Vercel)

`vercel.json` sets `"framework": "express"` and `maxDuration: 30` for `src/app.ts`. Vercel imports the **default export of `src/app.ts`** as a single serverless function; `app.listen()` lives only in `src/server.ts` for local runs.

1. Provision MongoDB Atlas (replica set). Set `MONGO_URI`, `DB_NAME`, `MONGO_SERVER_SELECTION_TIMEOUT_MS`, `MONGO_MAX_POOL_SIZE`.
2. In **Vercel → Project Settings → Environment Variables** set all **required** variables from §4 with `NODE_ENV=production` and `SEED_ALLOW=false`.
3. Set `AUTH_BASE_URL=https://krishihaat-server-tau.vercel.app`, `CLIENT_URL`/`FRONTEND_URL=https://krishihaat-client-iota.vercel.app`, `CORS_ORIGINS=https://krishihaat-client-iota.vercel.app`, and the deployed `STRIPE_SUCCESS_URL` / `STRIPE_CANCEL_URL`.
4. **Authentication proxy (important):** `vercel.app` is a Public Suffix, so two `*.vercel.app` deployments are cross-site for cookies. The client rewrites `/api/auth/*` to `NEXT_PUBLIC_AUTH_URL/api/auth/*`, making Better Auth's `Secure; HttpOnly; SameSite=Lax` cookie first-party on the frontend origin. Ensure `CORS_ORIGINS` also includes the frontend origin so Better Auth trusts `Origin`. Do not enable `crossSubDomainCookies` for unrelated Vercel domains.
5. Configure the Stripe webhook endpoint to `https://krishihaat-server-tau.vercel.app/api/payments/webhook` and set `STRIPE_WEBHOOK_SECRET` to that endpoint's signing secret. Use test-mode keys first. `/payment/success` also reconciles unpaid orders against Stripe if a webhook is delayed.
6. Verify the Gemini model: `npm run ai:verify-model` (or check `/api/ai/harvest-assistant` with a buyer JWT). Free-tier quota exhaustion returns `503`; ranking throttling falls back to a strictly database-grounded answer.
7. Post-deploy smoke checks:
   - `GET /api/health` → `200`
   - `GET /api/crops` with `Origin: https://krishihaat-client-iota.vercel.app` → `200` + `Access-Control-Allow-Credentials: true`
   - `GET /api/users/me` without token → `401`
   - Login via the frontend `/api/auth/sign-in/email` → `200` + `__Secure-better-auth.session_token` scoped to the frontend origin
   - Buyer AI request → `200` with real batch IDs/links
   - Stripe sandbox checkout + webhook settlement

Production errors log only sanitized `{ name, message }` and never expose stack traces or connection strings.

---

## 7. Harvest Assistant (Gemini)

`POST /api/ai/harvest-assistant` (buyer-only, in-process rate limit `AI_RATE_LIMIT_MAX`/hour):
1. Gemini extracts structured intent (`crop`, `district`, `quantityKg`, `harvestMonth`) with the current UTC date supplied in the system instruction; Zod validates and normalizes output (`422` on bad input).
2. MongoDB query filters **real open batches** with sufficient `availableKg`, optional crop/district/month match (`$gt: 0`).
3. Gemini ranks and explains **only** the supplied batch IDs (`504` on timeout, `503` on quota). On ranking throttling/timeout, a strictly database-grounded factual answer is used — never fabricated data.
4. Every returned batch ID is re-verified against MongoDB (`status: "open"`, `availableKg > 0`) before returning `answer`, `intent`, `batches[]` (with frontend `/batches/<id>` links), and `meta`.

```env
GEMINI_API_KEY=<server-only>
GEMINI_MODEL=gemini-3.1-flash-lite
GEMINI_TIMEOUT_MS=12000
```
Run `npm run ai:verify-model` before deploying a new model. Automated tests inject a fake Gemini client, so `npm test` needs no API key or live quota.

---

## 8. Development seed & test accounts

Idempotent (`$setOnInsert`, deterministic IDs) — reruns never overwrite existing documents. Creates 8+ crops, 2 verified operators, 10 batches (open, sold out, dispatched, delivered, cancelled), paid orders and payment history, plus one admin.

```bash
# .env (NODE_ENV=development only)
SEED_ALLOW=true
SEED_ADMIN_EMAIL=poroshdevhub@gmail.com
SEED_ADMIN_PASSWORD=<at-least-10-chars>
npm run seed
```

**Local development credentials only — never reuse in production:**

| Role | Email | Password |
| --- | --- | --- |
| Admin | `poroshdevhub@gmail.com` | `ASDasd123@` |
| Verified operator | `operator1@krishihaat.test`, `operator2@krishihaat.test` | `ASDasd123@` |
| Buyer | `buyer1@krishihaat.test`, `buyer2@krishihaat.test`, `buyer3@krishihaat.test` | `ASDasd123@` |

Public registration can never create an admin; `role: "admin"` is coerced to `user` server-side, and `isVerified` can only be set by an admin.

**Assignment 10 deviation:** Stripe Checkout replaces SSLCommerz per explicit project requirement. BDT presentment is preserved with server-computed totals, atomic stock deduction, `refund_pending` on cancellation, idempotent webhooks and reconciliation fallback. `/payment/fail` redirects to `/payment/cancel`.

---

## 9. Quality & troubleshooting

```bash
npm run typecheck && npm test && npm run lint && npm run build
```

Tests run against `mongodb-memory-server` / replica sets and never call live third-party APIs. See `docs/QA_REPORT.md` and `docs/REMAINING_ISSUES.md`.

| Symptom | Check |
| --- | --- |
| `Operation ... buffering timed out` | `ensureDatabase` awaits `connectDatabase()`; verify `MONGO_URI`, Atlas network access, and `MONGO_SERVER_SELECTION_TIMEOUT_MS` |
| CORS `403` on Vercel | `CORS_ORIGINS` must contain the exact frontend origin |
| Session cookie missing in browser | Frontend must use the `/api/auth/*` rewrite; don't set `AUTH_COOKIE_DOMAIN` across unrelated `vercel.app` subdomains |
| Gemini `429 RESOURCE_EXHAUSTED` | Free-tier daily limit; upgrade quota or wait for reset; intent errors return `503` |
| Payment stuck pending | Configure Stripe webhook URL + signing secret; `/api/payments/verify/:orderId` reconciles paid sessions |

## 10. Design documents

`docs/PROJECT_ANALYSIS.md` · `DATABASE_DESIGN.md` · `API_DOCUMENTATION.md` · `AUTHENTICATION_FLOW.md` · `PAYMENT_FLOW.md` · `CLIENT_AUTH_CONFIG.md` · `AI_ASSISTANT_API.md` · `SEED_DATA.md` · `DEVELOPMENT_ROADMAP.md` · `QA_REPORT.md` · `REMAINING_ISSUES.md`
