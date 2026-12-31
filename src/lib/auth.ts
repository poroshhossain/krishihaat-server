import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { MongoClient } from "mongodb";

import { config } from "../config/env.js";
import {
  hasProtectedUserFields,
  sanitizeRegistrationData,
  stripProtectedUserFields,
} from "../modules/auth/auth.fields.js";
import { passwordPolicy } from "../modules/auth/password-policy.js";

/**
 * The single Better Auth instance for KrishiHaat.
 *
 * It owns the singular `user` collection (shared with the Mongoose User model),
 * issues EdDSA JWTs for the Express REST API via the JWT plugin, and is mounted
 * on this server at `/api/auth/*`. The Next.js client consumes these endpoints;
 * it must not host a second Better Auth instance.
 *
 * Initialization is lazy: the MongoDB adapter creates indexes at startup, so
 * building the instance only on the first auth request keeps imports (tests,
 * tooling) free of database connections.
 */
const trustedOrigins = Array.from(
  new Set([...config.corsOrigins, config.clientUrl, config.auth.baseUrl.replace(/\/$/, "")]),
);

const createAuth = () => {
  const mongoClient = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
  const database = mongoClient.db(config.dbName);

  return betterAuth({
    appName: "KrishiHaat",
    baseURL: config.auth.baseUrl,
    secret: config.auth.secret,

    database: mongodbAdapter(database, {
      client: mongoClient,
      // Standalone local MongoDB has no replica set; Atlas (production) does.
      transaction: config.isProduction,
    }),

    trustedOrigins,
    // Better Auth 1.7 reads these from `advanced`; top-level keys are ignored.
    // Secure cookies are mandatory in production; HTTP development still works.
    advanced: {
      useSecureCookies: config.isProduction,
      cookiePrefix: "krishihaat",
      ...(config.auth.cookieDomain
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: config.auth.cookieDomain,
            },
          }
        : {}),
    },

    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 6,
      maxPasswordLength: 128,
    },

    socialProviders:
      config.auth.googleClientId && config.auth.googleClientSecret
        ? {
            google: {
              clientId: config.auth.googleClientId,
              clientSecret: config.auth.googleClientSecret,
            },
          }
        : {},

    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },

    rateLimit: {
      enabled: true,
      window: 60,
      max: config.auth.rateLimitMax,
      customRules: {
        "/sign-in/email": { window: 60, max: Math.max(10, Math.floor(config.auth.rateLimitMax / 3)) },
        "/sign-up/email": { window: 60, max: config.auth.rateLimitMax },
        // Read-only session/token calls happen on every page load and refresh;
        // keep them generous so normal browsing never looks like a logout.
        "/token": { window: 60, max: config.auth.rateLimitMax * 10 },
        "/get-session": { window: 60, max: config.auth.rateLimitMax * 10 },
      },
    },

    user: {
      additionalFields: {
        role: {
          type: ["user", "operator", "admin"],
          required: false,
          defaultValue: "user",
          // Public signup may request "operator"; the create hook below flips
          // anything else (including "admin") back to "user".
          input: true,
          returned: true,
        },
        phone: { type: "string", required: false },
        district: { type: "string", required: false },
        address: { type: "string", required: false },
        farmName: { type: "string", required: false },
        isVerified: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
          returned: true,
        },
      },
    },

    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({ data: sanitizeRegistrationData(user) }),
        },
        update: {
          // `role` has input: true so signup can request "operator". Better Auth
          // merges `result.data` back into the original payload, so deleting a
          // key here would NOT prevent the update — reject the request instead.
          before: async (user) => {
            if (hasProtectedUserFields(user)) {
              throw new APIError("FORBIDDEN", {
                message: "Role and verification status cannot be changed through this endpoint",
              });
            }
            return { data: stripProtectedUserFields(user) };
          },
        },
      },
    },

    plugins: [
      passwordPolicy(),
      jwt({
        jwt: {
          issuer: config.auth.issuer,
          audience: config.auth.audience,
          expirationTime: "15m",
          // `sub` is added by the plugin. The Express verifier requires `email`.
          definePayload: ({ user: signedUser }) => ({
            id: signedUser.id,
            email: signedUser.email,
          }),
        },
      }),
    ],
  });
};

/** Cache on globalThis so warm serverless invocations reuse the MongoClient. */
const authCache = globalThis as typeof globalThis & {
  __krishihaatAuth?: ReturnType<typeof createAuth>;
};

/** Returns the process-wide Better Auth instance, creating it on first use. */
export const getAuth = (): ReturnType<typeof createAuth> =>
  (authCache.__krishihaatAuth ??= createAuth());
