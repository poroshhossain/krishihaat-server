import "dotenv/config";

export interface JwtConfig {
  /** Optional at import time; auth middleware must require it before use. */
  secret?: string;
  expiresIn: string;
}

export interface SslCommerzConfig {
  storeId?: string;
  storePassword?: string;
  isSandbox: boolean;
  baseUrl: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl?: string;
}

export interface GeminiConfig {
  apiKey?: string;
  model: string;
}

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  mongoUri: string;
  corsOrigin: string;
  clientUrl: string;
  jwt: JwtConfig;
  sslCommerz: SslCommerzConfig;
  gemini: GeminiConfig;
}

const parseBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value.trim() === "") return fallback;
  const normalized = value.trim().toLowerCase();
  return ["true", "1", "yes", "on"].includes(normalized);
};

const parsePort = (value: string | undefined, fallback: number): number => {
  if (!value || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536
    ? parsed
    : fallback;
};

/**
 * Pure builder kept separate from process.env so configuration can be tested
 * without relying on a real .env file.
 */
export const loadConfig = (env: NodeJS.ProcessEnv): AppConfig => {
  const mongoUri = env.MONGO_URI;
  if (!mongoUri || mongoUri.trim() === "") {
    throw new Error("Missing required environment variable: MONGO_URI");
  }

  const clientUrl = env.CLIENT_URL ?? "http://localhost:3000";
  const isSandbox = parseBoolean(env.SSLCOMMERZ_IS_SANDBOX, true);

  return {
    nodeEnv: env.NODE_ENV ?? "development",
    isProduction: env.NODE_ENV === "production",
    port: parsePort(env.PORT, 5000),
    mongoUri,
    clientUrl,
    corsOrigin: env.CORS_ORIGIN ?? clientUrl,
    jwt: {
      secret: env.JWT_SECRET,
      expiresIn: env.JWT_EXPIRES_IN ?? "7d",
    },
    sslCommerz: {
      storeId: env.SSLCOMMERZ_STORE_ID,
      storePassword: env.SSLCOMMERZ_STORE_PASSWORD,
      isSandbox,
      baseUrl:
        env.SSLCOMMERZ_BASE_URL ??
        (isSandbox
          ? "https://sandbox.sslcommerz.com"
          : "https://secure.sslcommerz.com"),
      successUrl: env.SSLCOMMERZ_SUCCESS_URL ?? `${clientUrl}/payment/success`,
      failUrl: env.SSLCOMMERZ_FAIL_URL ?? `${clientUrl}/payment/fail`,
      cancelUrl: env.SSLCOMMERZ_CANCEL_URL ?? `${clientUrl}/payment/cancel`,
      ipnUrl: env.SSLCOMMERZ_IPN_URL,
    },
    gemini: {
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL ?? "gemini-2.0-flash",
    },
  };
};

/** Fail fast at the point of use for secrets that must not be defaulted. */
export const requireConfigValue = (
  value: string | undefined,
  name: string,
): string => {
  if (!value || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
};

export const config = loadConfig(process.env);
