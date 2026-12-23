import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import { MongoClient } from "mongodb";

import { config } from "../config/env.js";
import { sanitizeRegistrationData, stripProtectedUserFields } from "../modules/auth/auth.fields.js";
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

    // Secure cookies are mandatory in production; HTTP development still works.
    useSecureCookies: config.isProduction,
    cookiePrefix: "krishihaat",
    trustedOrigins,
    ...(config.auth.cookieDomain
      ? {
          advanced: {
            crossSubDomainCookies: {
              enabled: true,
              domain: config.auth.cookieDomain,
            },
          },
        }
      : {}),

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
        "/token": { window: 60, max: config.auth.rateLimitMax * 2 },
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
          // `role` has input: true so signup can request "operator". Every
          // update-user call must therefore have it stripped here.
          before: async (user) => ({ data: stripProtectedUserFields(user) }),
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
