import "dotenv/config";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { parseList } from "../utils/parseList.js";

export interface AuthConfig {
  /** Public base URL of this server (Better Auth baseURL + JWT issuer/audience). */
  baseUrl: string;
  /** Secret used by Better Auth for session tokens and encryption. */
  secret: string;
  /** Public JWKS endpoint exposed by the Better Auth JWT plugin. */
  jwksUrl: string;
  issuer: string;
  audience: string;
  algorithms: string[];
  /** Google OAuth credentials (server-only). */
  googleClientId?: string;
  googleClientSecret?: string;
  /** Optional cookie domain for cross-subdomain deployments. */
  cookieDomain?: string;
  /** Global request budget per window for Better Auth endpoints. */
  rateLimitMax: number;
}

export interface StripeConfig {
  /** Server-only Stripe secret key. */
  secretKey?: string;
  /** Server-only webhook signing secret. */
  webhookSecret?: string;
  /** Lowercase ISO currency code. BDT is a supported Stripe presentment currency. */
  currency: string;
  successUrl: string;
  cancelUrl: string;
  /** Public origins used to validate redirect URLs. */
  frontendUrl: string;
  backendUrl: string;
}

export interface GeminiConfig {
  apiKey?: string;
  model: string;
  timeoutMs: number;
  rateLimitMax: number;
  rateLimitWindowMs: number;
}

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  isProduction: boolean;
  port: number;
  mongoUri: string;
  /** Explicit database name shared by Mongoose and the Better Auth adapter. */
  dbName: string;
  /** Server selection budget for a cold serverless connection. */
  mongoServerSelectionTimeoutMs: number;
  /** Upper bound on pooled sockets per serverless instance. */
  mongoMaxPoolSize: number;
  clientUrl: string;
  corsOrigin: string;
  corsOrigins: string[];
  auth: AuthConfig;
  stripe: StripeConfig;
  gemini: GeminiConfig;
}

const REQUIRED_MONGO_ERROR =
  "Missing required environment variable: MONGO_URI (or MONGODB_URI)";
const REQUIRED_SECRET_ERROR =
  "Missing or too short required environment variable: BETTER_AUTH_SECRET (minimum 32 characters)";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.string().optional(),
  MONGO_URI: z.string().optional(),
  // Common deployment-alias; MONGO_URI takes precedence when both are set.
  MONGODB_URI: z.string().optional(),
  DB_NAME: z.string().default("krishihaat-db"),
  MONGO_SERVER_SELECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  MONGO_MAX_POOL_SIZE: z.coerce.number().int().positive().default(10),
  BETTER_AUTH_SECRET: z.string().optional(),
  CORS_ORIGIN: z.string().optional(),
  CORS_ORIGINS: z.string().optional(),
  CLIENT_URL: z.string().default("http://localhost:3000"),
  AUTH_BASE_URL: z.string().optional(),
  // Better Auth documentation alias; AUTH_BASE_URL takes precedence.
  BETTER_AUTH_URL: z.string().optional(),
  AUTH_JWKS_URL: z.string().optional(),
  AUTH_JWT_ISSUER: z.string().optional(),
  AUTH_JWT_AUDIENCE: z.string().optional(),
  AUTH_JWT_ALGORITHMS: z.string().default("EdDSA"),
  AUTH_COOKIE_DOMAIN: z.string().optional(),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_CURRENCY: z.string().default("bdt"),
  STRIPE_SUCCESS_URL: z.string().optional(),
  STRIPE_CANCEL_URL: z.string().optional(),
  FRONTEND_URL: z.string().optional(),
  BACKEND_URL: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.1-flash-lite"),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().positive().default(12000),
  AI_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(3600000),
});

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (!value || value.trim() === "") return fallback;
  return ["true", "1", "yes", "on"].includes(value.trim().toLowerCase());
};

const parsePort = (value: string | undefined, fallback: number): number => {
  if (!value || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : fallback;
};

/**
 * Secrets must come from the environment in production. In development/test a
 * random per-process secret is generated so the app never ships a hardcoded
 * fallback and local sessions simply expire on restart.
 */
const resolveAuthSecret = (value: string | undefined, isProduction: boolean): string => {
  if (value && value.trim().length >= 32) return value;
  if (isProduction) throw new Error(REQUIRED_SECRET_ERROR);
  return randomBytes(32).toString("hex");
};

/**
 * Pure, validated builder kept separate from process.env so configuration can
 * be tested without a real .env file.
 */
export const loadConfig = (env: NodeJS.ProcessEnv): AppConfig => {
  const parsed = envSchema.parse(env);
  const mongoUri = parsed.MONGO_URI || parsed.MONGODB_URI;
  if (!mongoUri) throw new Error(REQUIRED_MONGO_ERROR);
  const isProduction = parsed.NODE_ENV === "production";
  const port = parsePort(parsed.PORT, 5000);
  const corsOrigins = parseList(parsed.CORS_ORIGINS ?? parsed.CORS_ORIGIN ?? parsed.CLIENT_URL);
  const frontendUrl = parsed.FRONTEND_URL ?? parsed.CLIENT_URL;
  const backendUrl = parsed.BACKEND_URL ?? `http://localhost:${port}`;
  // Auth is now hosted by this server; default to its own origin, not the client.
  const authBaseUrl =
    parsed.AUTH_BASE_URL ?? parsed.BETTER_AUTH_URL ?? `http://localhost:${port}`;
  const configuredAlgorithms = parseList(parsed.AUTH_JWT_ALGORITHMS);

  return {
    nodeEnv: parsed.NODE_ENV,
    isProduction,
    port,
    mongoUri,
    dbName: parsed.DB_NAME,
    mongoServerSelectionTimeoutMs: parsed.MONGO_SERVER_SELECTION_TIMEOUT_MS,
    mongoMaxPoolSize: parsed.MONGO_MAX_POOL_SIZE,
    clientUrl: parsed.CLIENT_URL,
    corsOrigin: corsOrigins[0] ?? parsed.CLIENT_URL,
    corsOrigins: corsOrigins.length > 0 ? corsOrigins : [parsed.CLIENT_URL],
    auth: {
      baseUrl: authBaseUrl,
      secret: resolveAuthSecret(parsed.BETTER_AUTH_SECRET, isProduction),
      jwksUrl: parsed.AUTH_JWKS_URL ?? `${authBaseUrl.replace(/\/$/, "")}/api/auth/jwks`,
      issuer: parsed.AUTH_JWT_ISSUER ?? authBaseUrl,
      audience: parsed.AUTH_JWT_AUDIENCE ?? authBaseUrl,
      algorithms: configuredAlgorithms.length > 0 ? configuredAlgorithms : ["EdDSA"],
      googleClientId: parsed.GOOGLE_CLIENT_ID,
      googleClientSecret: parsed.GOOGLE_CLIENT_SECRET,
      cookieDomain: parsed.AUTH_COOKIE_DOMAIN,
      rateLimitMax: parsed.AUTH_RATE_LIMIT_MAX,
    },
    stripe: {
      secretKey: parsed.STRIPE_SECRET_KEY,
      webhookSecret: parsed.STRIPE_WEBHOOK_SECRET,
      currency: parsed.STRIPE_CURRENCY.trim().toLowerCase(),
      successUrl: parsed.STRIPE_SUCCESS_URL ?? `${frontendUrl}/payment/success`,
      cancelUrl: parsed.STRIPE_CANCEL_URL ?? `${frontendUrl}/payment/cancel`,
      frontendUrl,
      backendUrl,
    },
    gemini: {
      apiKey: parsed.GEMINI_API_KEY,
      model: parsed.GEMINI_MODEL,
      timeoutMs: parsed.GEMINI_TIMEOUT_MS,
      rateLimitMax: parsed.AI_RATE_LIMIT_MAX,
      rateLimitWindowMs: parsed.AI_RATE_LIMIT_WINDOW_MS,
    },
  };
};

/** Fail fast at the point of use for secrets that must not be defaulted. */
export const requireConfigValue = (value: string | undefined, name: string): string => {
  if (!value || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
};

export const config = loadConfig(process.env);
