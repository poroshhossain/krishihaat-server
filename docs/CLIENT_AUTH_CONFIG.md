# Required Better Auth configuration in `krishihaat-client`

This document is written from the **server's** perspective so the separate Next.js repository can be configured to match. The client repository currently contains no auth code, so these are the exact settings the backend expects — not a guess about an existing token format.

## Verified Better Auth facts (official JWT-plugin documentation)

- `jwt()` issues tokens through `authClient.token()` / `GET /api/auth/token`.
- Tokens are signed with a locally managed key pair; **default algorithm `EdDSA` (Ed25519)**.
- Public keys are published at `GET {baseURL}/api/auth/jwks`, with `kid` in the JWT header.
- Default `iss` and `aud` are the Better Auth `baseURL`; default expiry is **15 minutes**.
- `sub` is the user id by default.
- The whole user object is placed in the payload unless `definePayload` narrows it.
- The plugin stores JWKS in an auth-managed `jwks` collection. It is **not** a business collection.

The backend therefore verifies with `jose`: `createRemoteJWKSet(AUTH_JWKS_URL)` + `jwtVerify(token, JWKS, { issuer, audience, algorithms })`. It never uses a shared JWT secret and never decodes without verifying.

## Exact server expectations

| Server env var                                            | Must equal in the client                                  |
| --------------------------------------------------------- | --------------------------------------------------------- |
| `AUTH_JWKS_URL` (default `{AUTH_BASE_URL}/api/auth/jwks`) | `betterAuth({ baseURL })` + `/api/auth/jwks`              |
| `AUTH_JWT_ISSUER` (default `AUTH_BASE_URL`)               | `jwt({ jwt: { issuer } })` or `betterAuth({ baseURL })`   |
| `AUTH_JWT_AUDIENCE` (default `AUTH_BASE_URL`)             | `jwt({ jwt: { audience } })` or `betterAuth({ baseURL })` |
| `AUTH_JWT_ALGORITHMS` (default `EdDSA`)                   | `jwt({ jwks: { keyPairConfig: { alg } } })` if changed    |
| Verified claim `sub`                                      | user id (default `getSubject`)                            |
| Verified claim `email`                                    | must be present in the payload                            |

## Client `auth.ts`

```ts
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { jwt } from "better-auth/plugins";
import { MongoClient } from "mongodb";

const mongo = new MongoClient(process.env.MONGO_URI!);

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL!, // e.g. http://localhost:3000
  secret: process.env.BETTER_AUTH_SECRET!, // session/encryption only — NEVER sent to the backend
  database: mongodbAdapter(mongo.db()),

  // Better Auth uses the singular `user` collection. This IS the application's
  // users collection — do not create a second one and do not duplicate records.
  user: {
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "user", input: false },
      phone: { type: "string", required: false },
      district: { type: "string", required: false },
      address: { type: "string", required: false },
      farmName: { type: "string", required: false },
      isVerified: { type: "boolean", required: false, defaultValue: false, input: false },
    },
  },

  plugins: [
    jwt({
      jwt: {
        issuer: process.env.BETTER_AUTH_URL!,
        audience: process.env.BETTER_AUTH_URL!,
        expirationTime: "15m",
        // Keep the payload narrow. `sub` is added by the plugin itself.
        definePayload: ({ user }) => ({
          id: user.id,
          email: user.email,
        }),
      },
    }),
  ],
});
```

> `input: false` prevents clients from supplying `role` / `isVerified` during signup. If the installed Better Auth version does not support that option, remove it and rely on the server's admin-only verification endpoint plus database defaults. Run `npx auth migrate` / `npx auth generate` after changing `additionalFields`.

## Client `auth-client.ts` and API calls

```ts
import { createAuthClient } from "better-auth/client";
import { jwtClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_BETTER_AUTH_URL,
  plugins: [jwtClient()],
});

export async function backendHeaders(): Promise<HeadersInit> {
  const { data } = await authClient.token();
  if (!data?.token) throw new Error("No JWT available");
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${data.token}`,
  };
}
```

Every protected REST call must send `Authorization: Bearer <JWT>`. The backend rejects missing/invalid tokens with `401 UNAUTHORIZED` and wrong roles with `403 FORBIDDEN`.

## Role lifecycle

1. Registration creates a user with `role: "user"`, `isVerified: false`.
2. An admin uses `PATCH /api/admin/users/:id/verify` with `{ "isVerified": true }` (or `false` to unverify) — server-side, admin-only.
3. Only then can that operator create/manage batches.

The backend reads `role` and `isVerified` from the database on **every** request; token role claims (if any) are ignored. A demotion takes effect immediately without waiting for token expiry.

## Do not do these

- Do not send `BETTER_AUTH_SECRET` to the backend (it is not the JWT key in JWKS mode).
- Do not sign tokens yourself or decode them without JWKS verification.
- Do not put the token in a query string.
- Do not change `iss`/`aud`/algorithm in the client without changing the matching server env vars.
