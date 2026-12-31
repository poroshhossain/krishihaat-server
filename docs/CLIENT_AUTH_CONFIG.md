# Better Auth configuration — current implementation

> **Status:** Implemented. The **single** Better Auth instance is hosted by
> `krishihaat-server` at `/api/auth/*`. The Next.js client consumes it and must
> **not** host its own instance or a `/api/auth/[...all]` route.

## Server implementation

`src/lib/auth.ts`:

- `betterAuth({ baseURL: AUTH_BASE_URL, secret: BETTER_AUTH_SECRET })`.
- `mongodbAdapter` from `@better-auth/mongo-adapter` connected to `DB_NAME`.
- `emailAndPassword`: enabled, password 6–128 chars, `autoSignIn: true`.
- `socialProviders.google`: enabled when `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are set.
- `user.additionalFields`: `role`, `phone`, `district`, `address`, `farmName`, `isVerified`.
- `databaseHooks.user.create.before`: normalizes role to `user`/`operator` (anything else,
  including `admin`, becomes `user`) and forces `isVerified: false`. Applies to Google signups too.
- `databaseHooks.user.update.before`: strips `role`, `isVerified`, `emailVerified`, `email` from
  every `update-user` call, preventing self-promotion/mass assignment.
- `jwt()` plugin: EdDSA, 15m, issuer/audience = `AUTH_BASE_URL`, payload `{ id, email }`
  (`sub` added by the plugin). JWKS published at `{AUTH_BASE_URL}/api/auth/jwks`.
- Production cookies: `advanced.useSecureCookies`, `advanced.cookiePrefix: "krishihaat"`,
  `trustedOrigins` from `CORS_ORIGINS`, optional `AUTH_COOKIE_DOMAIN` for cross-subdomain deployments.
  Cookie names are `krishihaat.session_token` (HTTP dev) and
  `__Secure-krishihaat.session_token` (HTTPS production).
- Rate limits on sign-in/sign-up/token endpoints.

Mounted in `src/app.ts` via `toNodeHandler(auth)` **before** the JSON body parsers.

## Client implementation

`krishihaat-client/src/lib/auth-client.ts` uses the Next.js same-origin rewrite
(`/api/auth/*` → `${NEXT_PUBLIC_AUTH_URL}/api/auth/*`) so the session cookie is
first-party on the frontend origin:

```ts
createAuthClient({
  baseURL: `${window.location.origin}/api/auth`,
  fetchOptions: { credentials: "include" },
  plugins: [jwtClient(), inferAdditionalFields({ user: { /* mirrored schema */ } } as const)],
});
```

Endpoints used: `/sign-up/email`, `/sign-in/email`, `/sign-in/social`, `/sign-out`,
`/get-session`, `/token`, `/update-user`. JWTs from `/token` are sent as
`Authorization: Bearer` to the Express REST API.

## Required environment match

| Server variable | Client equivalent |
| --- | --- |
| `AUTH_BASE_URL` | `NEXT_PUBLIC_AUTH_URL` |
| `CORS_ORIGINS` / `CLIENT_URL` | browser origin of the Next.js app |
| `DB_NAME` | must match the shared database name |
| `AUTH_JWT_ISSUER` / `AUTH_JWT_AUDIENCE` | default to `AUTH_BASE_URL` |

Google redirect URI to register: `{AUTH_BASE_URL}/api/auth/callback/google`.

## Do not

- Do not re-create a Better Auth instance in the client.
- Do not send `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET` or `MONGO_URI` to the browser.
- Do not sign/decoded JWTs yourself; verify via the published JWKS.
- Do not change issuer/audience/algorithm on one side only.
