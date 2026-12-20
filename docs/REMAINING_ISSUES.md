# KrishiHaat Server — Remaining Issues / Open Items

These are known gaps. They are documented rather than silently assumed.

## Requirement authority

1. **Assignment 10 document was never provided.** Searches covered the workspace, user home, both repos' full git history and stashes. All design docs remain provisional where marked. If the document contains extra requirements, the implementation must be reviewed against it.

## External integrations (not exercised with live credentials)

2. **Live Stripe test-mode checkout not run.** Webhook/idempotency/oversell behaviour is tested with an injected fake gateway and a replica-set MongoDB. Before production, run one real test-mode checkout with Stripe CLI webhook forwarding and confirm Checkout Session metadata, signature verification and one-time stock deduction.
3. **Real Gemini API call not made.** Tests inject a fake Gemini client and never spend quota. Verify the configured model (`gemini-4-hydrogen` by default) is available to the deployed API key, and monitor free-tier quota. Error mapping for 429/RESOURCE_EXHAUSTED is implemented but only simulated.
4. **Stripe webhook signing secret must be configured** in every environment; unsigned events are rejected.
5. **Refunds are manual.** `paymentStatus: "refund_pending"` records state only; no refund API call is made. An operations process must issue refunds and reconcile them.

## Authentication / client integration

6. ~~Better Auth JWT claims must match the client config.~~ Resolved: Better Auth now lives on this server; `definePayload` includes `email`, and `AUTH_JWKS_URL` points to this server's own `/api/auth/jwks`. See `CLIENT_AUTH_CONFIG.md`.
7. **Seeded admin sign-in not integration-tested end to end.** The seed writes a Better Auth-compatible credential `account` record using `hashPassword`. Run `npm run test:auth` from the client against a running server and sign in with the seeded admin to close this item.

## Scalability / operations

8. **AI rate limiting is in-process only.** `createAiRateLimit` is an in-memory fixed window; multiple server instances will not share counters. Use Redis or an API gateway limiter in a multi-instance deployment.
9. **Admin list endpoints are not paginated.** The assignment did not request pagination for `/api/admin/*`; large datasets should add `skip`/`limit` and indexes later.
10. **Reconciliation job for lost Stripe webhooks is not implemented.** Add a scheduled job that retrieves Checkout Sessions for orders still `pending`/`unpaid`.
11. **No deployment smoke test or CI pipeline.** Build/test/lint are local verification only; add CI with secret scanning and a post-deploy health check.

## Documentation

12. **`docs/PROJECT_ANALYSIS.md` still lists assumptions A1–A20** from before the document was available. Resolve them when Assignment 10 is supplied.
