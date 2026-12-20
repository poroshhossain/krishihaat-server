import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadConfig } from "./env.js";

const baseEnv: NodeJS.ProcessEnv = { MONGO_URI: "mongodb://127.0.0.1:27017/krishihaat" };

describe("Stripe configuration", () => {
  it("defaults to BDT with frontend-derived redirect URLs", () => {
    const config = loadConfig({ ...baseEnv, CLIENT_URL: "https://krishihaat.example" });
    assert.equal(config.stripe.currency, "bdt");
    assert.equal(config.stripe.successUrl, "https://krishihaat.example/payment/success");
    assert.equal(config.stripe.cancelUrl, "https://krishihaat.example/payment/cancel");
    assert.equal(config.stripe.frontendUrl, "https://krishihaat.example");
  });

  it("honors explicit Stripe settings", () => {
    const config = loadConfig({
      ...baseEnv,
      STRIPE_SECRET_KEY: "sk_test_123",
      STRIPE_WEBHOOK_SECRET: "whsec_123",
      STRIPE_CURRENCY: "USD",
      STRIPE_SUCCESS_URL: "https://shop.example/done",
      STRIPE_CANCEL_URL: "https://shop.example/cancel",
      FRONTEND_URL: "https://shop.example",
      BACKEND_URL: "https://api.example",
    });
    assert.equal(config.stripe.secretKey, "sk_test_123");
    assert.equal(config.stripe.webhookSecret, "whsec_123");
    assert.equal(config.stripe.currency, "usd");
    assert.equal(config.stripe.successUrl, "https://shop.example/done");
    assert.equal(config.stripe.cancelUrl, "https://shop.example/cancel");
    assert.equal(config.stripe.frontendUrl, "https://shop.example");
    assert.equal(config.stripe.backendUrl, "https://api.example");
  });
});
