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
    assert.equal(config.jwt.expiresIn, "7d");
    assert.equal(config.sslCommerz.isSandbox, true);
    assert.equal(config.sslCommerz.baseUrl, "https://sandbox.sslcommerz.com");
    assert.equal(config.gemini.model, "gemini-2.0-flash");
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
      CORS_ORIGIN: "https://client.example",
      JWT_SECRET: "secret",
      JWT_EXPIRES_IN: "1d",
      SSLCOMMERZ_BASE_URL: "https://custom.example",
      GEMINI_API_KEY: "key",
      GEMINI_MODEL: "gemini-2.5-flash",
    });
    assert.equal(config.port, 8080);
    assert.equal(config.isProduction, true);
    assert.equal(config.corsOrigin, "https://client.example");
    assert.equal(config.jwt.secret, "secret");
    assert.equal(config.jwt.expiresIn, "1d");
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
