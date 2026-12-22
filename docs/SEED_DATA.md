# KrishiHaat development seed data

The seed script creates a realistic, internally consistent Bangladesh agricultural dataset for local development and QA. It is **development-only** and refuses to run in production.

## What it creates

| Record | Count | Notes |
| --- | --- | --- |
| Crops | 8+ | Mango, rice, chilli, vegetables, etc. with real Bangladeshi names/seasons |
| Operators | 2 | Verified grower groups with deterministic ids and BetterAuth credential accounts |
| Buyers + admin | several | Admin only from protected env vars |
| Batches | 10+ | Open, sold-out (`availableKg: 0`), dispatched and delivered |
| Paid orders | 5+ | Server-computed totals, unique `tranId`, linked to real batches/buyers/operators |
| Payments | 7+ | Stripe-shaped `VALID`, `FAILED` and `CANCELLED` records linked to orders and batches |

## Safety rules

- Refuses when `NODE_ENV=production`.
- Refuses unless `SEED_ALLOW=true`.
- `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` must be set; password must be 10+ characters and is hashed before storage.
- The admin, operators and buyers all receive a BetterAuth credential account using `SEED_ADMIN_PASSWORD`, so every seeded user signs in with the same password.
- Uses deterministic ids (`$setOnInsert`) so rerunning **never overwrites** existing documents.
- If the admin email already exists with a non-admin role, seeding aborts.
- No credentials are hardcoded in source; `.env` is gitignored.

## Run

```bash
cd krishihaat-server
cp .env.example .env
# set SEED_ALLOW=true, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD
npm run seed
```

Use a database you are comfortable resetting, for example:

```env
MONGO_URI=mongodb://127.0.0.1:27017
DB_NAME=krishihaat-dev
```

## Verify relationships

The automated suite verifies counts, status coverage and references:

```bash
npm test
# see src/seed/seed.test.ts — "creates the required dataset" and
# "seeded relationships are consistent"
```

Manual spot-check:

```bash
mongosh "mongodb://127.0.0.1:27017/krishihaat-dev" \
  --eval 'db.batches.find({status:"open",availableKg:0}).count()'
```
