import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadConfig, requireConfigValue } from "./env.js";

const baseEnv: NodeJS.ProcessEnv = {
  MONGO_URI: "mongodb://127.0.0.1:27017/krishihaat",
};

describe("loadConfig", () => {
  it("requires MONGO_URI", () => {
    assert.throws(() => loadConfig({}), /Missing required environment variable: MONGO_URI/);
  });

  it("applies safe defaults", () => {
    const config = loadConfig(baseEnv);
    assert.equal(config.port, 5000);
    assert.equal(config.nodeEnv, "development");
    assert.equal(config.isProduction, false);
    assert.equal(config.clientUrl, "http://localhost:3000");
    assert.equal(config.corsOrigin, config.clientUrl);
    assert.equal(config.dbName, "krishihaat-db");
    // Auth is hosted by this server, so defaults point at its own origin.
    assert.equal(config.auth.baseUrl, "http://localhost:5000");
    assert.equal(config.auth.jwksUrl, "http://localhost:5000/api/auth/jwks");
    assert.equal(config.auth.issuer, "http://localhost:5000");
    assert.equal(config.auth.audience, "http://localhost:5000");
    assert.ok(config.auth.secret.length >= 32);
    assert.deepEqual(config.auth.algorithms, ["EdDSA"]);
    assert.equal(config.auth.rateLimitMax, 30);
    assert.equal(config.sslCommerz.isSandbox, true);
    assert.equal(config.sslCommerz.baseUrl, "https://sandbox.sslcommerz.com");
    assert.equal(config.gemini.model, "gemini-4-hydrogen");
    assert.equal(config.gemini.rateLimitMax, 10);
    assert.equal(config.gemini.rateLimitWindowMs, 3600000);
  });

  it("derives SSLCommerz return URLs from CLIENT_URL", () => {
    const config = loadConfig({
      ...baseEnv,
      CLIENT_URL: "https://krishihaat.example",
    });
    assert.equal(config.sslCommerz.successUrl, "https://krishihaat.example/payment/success");
    assert.equal(config.sslCommerz.failUrl, "https://krishihaat.example/payment/fail");
    assert.equal(config.sslCommerz.cancelUrl, "https://krishihaat.example/payment/cancel");
  });

  it("uses the live SSLCommerz host when sandbox is disabled", () => {
    const config = loadConfig({
      ...baseEnv,
      SSLCOMMERZ_IS_SANDBOX: "false",
    });
    assert.equal(config.sslCommerz.isSandbox, false);
    assert.equal(config.sslCommerz.baseUrl, "https://securepay.sslcommerz.com");
  });

  it("respects explicitly provided values", () => {
    const config = loadConfig({
      ...baseEnv,
      PORT: "8080",
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: "a-production-secret-that-is-at-least-32-chars",
      CORS_ORIGIN: "https://client.example",
      AUTH_BASE_URL: "https://auth.example",
      AUTH_JWKS_URL: "https://auth.example/custom/jwks",
      AUTH_JWT_ISSUER: "https://issuer.example",
      AUTH_JWT_AUDIENCE: "https://audience.example",
      AUTH_JWT_ALGORITHMS: "EdDSA, ES256",
      SSLCOMMERZ_BASE_URL: "https://custom.example",
      GEMINI_API_KEY: "key",
      GEMINI_MODEL: "gemini-2.5-flash",
    });
    assert.equal(config.port, 8080);
    assert.equal(config.isProduction, true);
    assert.equal(config.corsOrigin, "https://client.example");
    assert.equal(config.auth.secret, "a-production-secret-that-is-at-least-32-chars");
    assert.equal(config.auth.jwksUrl, "https://auth.example/custom/jwks");
    assert.equal(config.auth.issuer, "https://issuer.example");
    assert.equal(config.auth.audience, "https://audience.example");
    assert.deepEqual(config.auth.algorithms, ["EdDSA", "ES256"]);
    assert.equal(config.sslCommerz.baseUrl, "https://custom.example");
    assert.equal(config.gemini.apiKey, "key");
    assert.equal(config.gemini.model, "gemini-2.5-flash");
  });

  it("falls back to defaults for an invalid port", () => {
    assert.equal(loadConfig({ ...baseEnv, PORT: "abc" }).port, 5000);
    assert.equal(loadConfig({ ...baseEnv, PORT: "0" }).port, 5000);
  });

  it("accepts multiple CORS origins", () => {
    const config = loadConfig({
      ...baseEnv,
      CORS_ORIGINS: "https://a.example, https://b.example ,",
      CORS_ORIGIN: "https://ignored.example",
    });
    assert.deepEqual(config.corsOrigins, ["https://a.example", "https://b.example"]);
    assert.equal(config.corsOrigin, "https://a.example");
  });

  it("requires a strong BETTER_AUTH_SECRET in production", () => {
    assert.throws(
      () => loadConfig({ ...baseEnv, NODE_ENV: "production" }),
      /BETTER_AUTH_SECRET/,
    );
    assert.throws(
      () => loadConfig({ ...baseEnv, NODE_ENV: "production", BETTER_AUTH_SECRET: "short" }),
      /BETTER_AUTH_SECRET/,
    );
  });

  it("loads Google OAuth credentials when provided", () => {
    const config = loadConfig({
      ...baseEnv,
      GOOGLE_CLIENT_ID: "client-id",
      GOOGLE_CLIENT_SECRET: "client-secret",
    });
    assert.equal(config.auth.googleClientId, "client-id");
    assert.equal(config.auth.googleClientSecret, "client-secret");
  });

  it("rejects an invalid NODE_ENV", () => {
    assert.throws(() => loadConfig({ ...baseEnv, NODE_ENV: "staging" }));
  });
});

describe("requireConfigValue", () => {
  it("returns a non-empty value", () => {
    assert.equal(requireConfigValue("value", "JWT_SECRET"), "value");
  });

  it("throws for missing or blank values", () => {
    assert.throws(
      () => requireConfigValue(undefined, "JWT_SECRET"),
      /Missing required environment variable: JWT_SECRET/,
    );
    assert.throws(
      () => requireConfigValue("   ", "JWT_SECRET"),
      /Missing required environment variable: JWT_SECRET/,
    );
  });
});
