# KrishiHaat Server — Remaining Issues / Open Items

These are known gaps. They are documented rather than silently assumed.

## Requirement authority

1. **Assignment 10 document was never provided.** Searches covered the workspace, user home, both repos' full git history and stashes. All design docs remain provisional where marked. If the document contains extra requirements, the implementation must be reviewed against it.

## External integrations (not exercised with live credentials)

2. **Live SSLCommerz sandbox smoke test not run.** All callback/idempotency/oversell behaviour is tested with an injected fake gateway and a replica-set MongoDB. Before production, run one real sandbox checkout with `SSLCOMMERZ_*` credentials and confirm `GatewayPageURL`, validation API responses and callback redirects.
3. **Real Gemini API call not made.** Tests inject a fake Gemini client and never spend quota. Verify the configured model (`gemini-4-hydrogen` by default) is available to the deployed API key, and monitor free-tier quota. Error mapping for 429/RESOURCE_EXHAUSTED is implemented but only simulated.
4. **IPN hash verification (`verify_sign`/`verify_key`) is not implemented.** Published algorithms differ across SSLCommerz SDKs. The server relies on the authoritative Validation API, which is sufficient for the success path; add hash verification if the deployed gateway requires it.
5. **Refunds are manual.** `paymentStatus: "refund_pending"` records state only; no refund API call is made. An operations process must issue refunds and reconcile them.

## Authentication / client integration

6. **Better Auth JWT claims must match the client config.** The backend requires verified `sub` and `email` claims and ignores role from the token. The client must include `email` via `definePayload` (documented in `CLIENT_AUTH_CONFIG.md`) and publish JWKS at `AUTH_JWKS_URL`.
7. **Seeded admin sign-in not integration-tested with the client.** The seed writes a Better Auth-compatible credential `account` record using `hashPassword`, but a full browser sign-in through the separate Next.js repo has not been executed from this repository.

## Scalability / operations

8. **AI rate limiting is in-process only.** `createAiRateLimit` is an in-memory fixed window; multiple server instances will not share counters. Use Redis or an API gateway limiter in a multi-instance deployment.
9. **Admin list endpoints are not paginated.** The assignment did not request pagination for `/api/admin/*`; large datasets should add `skip`/`limit` and indexes later.
10. **Reconciliation job for lost SSLCommerz callbacks is not implemented.** The client (`queryByTranId`) exists in `sslcommerz.client.ts`, but no scheduled job invokes it.
11. **No deployment smoke test or CI pipeline.** Build/test/lint are local verification only; add CI with secret scanning and a post-deploy health check.

## Documentation

12. **`docs/PROJECT_ANALYSIS.md` still lists assumptions A1–A20** from before the document was available. Resolve them when Assignment 10 is supplied.
