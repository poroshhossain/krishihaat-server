import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type Express } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { after, before, describe, it } from "node:test";
import { errorHandler } from "../../middlewares/error.middleware.js";
import {
  createAuthMiddlewares,
  type AuthMiddlewares,
  type AuthUserRecord,
} from "../auth/auth.middleware.js";
import { createTokenVerifier } from "../auth/auth.verifier.js";
import { Batch } from "../batch/batch.model.js";
import { Crop } from "../crop/crop.model.js";
import { Order } from "../order/order.model.js";
import { Payment } from "./payment.model.js";
import { createPaymentController } from "./payment.controller.js";
import { createPaymentRouter } from "./payment.route.js";
import { createPaymentService } from "./payment.service.js";
import type { SslCommerzClient, ValidationResponse } from "./sslcommerz.client.js";

const ISSUER = "https://auth.example";
const tag = () => randomUUID().slice(0, 8);

const users: Record<string, AuthUserRecord> = {
  "buyer@example.com": {
    id: "b1",
    name: "Buyer",
    email: "buyer@example.com",
    role: "user",
    isVerified: false,
  },
  "buyer2@example.com": {
    id: "b2",
    name: "Buyer Two",
    email: "buyer2@example.com",
    role: "user",
    isVerified: false,
  },
  "operator@example.com": {
    id: "o1",
    name: "Operator",
    email: "operator@example.com",
    role: "operator",
    isVerified: true,
    farmName: "Farm",
  },
  "admin@example.com": {
    id: "a1",
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
    isVerified: false,
  },
};

let replSet: MongoMemoryReplSet;
let server: Server;
let baseUrl: string;
let signToken: (email: string) => Promise<string>;
let validation: ValidationResponse;
let sessionCalls = 0;

const fakeClient: SslCommerzClient = {
  async createSession(input) {
    sessionCalls += 1;
    return {
      gatewayPageUrl: `https://sandbox.sslcommerz.example/${input.tranId}`,
      sessionKey: "fake-session-key",
    };
  },
  async validate(valId) {
    return { ...validation, valId };
  },
  async queryByTranId(tranId) {
    return { status: "VALID", tranId, amount: validation.amount, currency: "BDT" };
  },
};

type CallOptions = { method?: string; token?: string; body?: unknown };
const call = async (path: string, options: CallOptions = {}) => {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return {
    status: response.status,
    body: (await response.json().catch(() => null)) as Record<string, unknown> | null,
  };
};

const setValidation = (
  tranId: string,
  amount: number,
  overrides: Partial<ValidationResponse> = {},
) => {
  validation = {
    status: "VALID",
    tranId,
    valId: `val-${tag()}`,
    amount,
    currency: "BDT",
    cardType: "VISA",
    ...overrides,
  };
};

const successBody = (tranId: string, amount: number) => ({
  val_id: validation.valId,
  tran_id: tranId,
  amount: String(amount),
  currency: "BDT",
  status: "VALID",
});

const createFixture = async (overrides: Record<string, unknown> = {}) => {
  const crop = await Crop.create({ name: `Pay-Crop-${tag()}`, category: "Fruit" });
  const batch = await Batch.create({
    cropId: crop._id,
    cropName: crop.name,
    category: crop.category,
    title: `Pay Batch ${tag()}`,
    description: "Fresh mangoes packed with care",
    image: "https://example.com/batch.jpg",
    district: "Rajshahi",
    harvestDate: new Date(Date.now() + 20 * 86400000),
    totalKg: 100,
    availableKg: 10,
    pricePerKg: 50,
    minOrderKg: 1,
    deliveryCharge: 20,
    operatorName: "Operator",
    operatorEmail: "operator@example.com",
    farmName: "Farm",
    status: "open",
    ...overrides,
  });
  const quantityKg = 2;
  const pricePerKg = batch.pricePerKg;
  const deliveryCharge = batch.deliveryCharge;
  const order = await Order.create({
    batchId: batch._id,
    batchTitle: batch.title,
    cropName: batch.cropName,
    image: batch.image,
    harvestDate: batch.harvestDate,
    operatorEmail: batch.operatorEmail,
    farmName: batch.farmName,
    buyerName: "Buyer",
    buyerEmail: "buyer@example.com",
    quantityKg,
    pricePerKg,
    deliveryCharge,
    totalAmount: quantityKg * pricePerKg + deliveryCharge,
    status: "pending",
    paymentStatus: "unpaid",
    tranId: `KH-${tag()}`,
    ...overrides,
  });
  return { batch, order, amount: order.totalAmount };
};

before(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());

  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "payment-test-key";
  publicJwk.alg = "EdDSA";
  const jwks: JSONWebKeySet = { keys: [publicJwk] };
  const verifier = createTokenVerifier(
    {
      jwksUrl: `${ISSUER}/api/auth/jwks`,
      issuer: ISSUER,
      audience: ISSUER,
      algorithms: ["EdDSA"],
    },
    createLocalJWKSet(jwks),
  );
  const auth: AuthMiddlewares = createAuthMiddlewares({
    verifier,
    findUserByEmail: async (email) => users[email] ?? null,
  });
  signToken = async (email) =>
    new SignJWT({ email, sub: users[email]?.id ?? email })
      .setProtectedHeader({ alg: "EdDSA", kid: "payment-test-key" })
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

  const service = createPaymentService({ client: fakeClient });
  const controller = createPaymentController(service);
  const app: Express = express();
  app.use(express.json());
  app.use("/api/payments", createPaymentRouter(auth, controller));
  app.use(errorHandler);
  await new Promise<void>((resolve) => {
    server = createServer(app).listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await mongoose.disconnect();
  await replSet.stop();
});

describe("POST /api/payments/initiate", () => {
  it("requires the owning buyer and returns the gateway URL", async () => {
    const { order, amount } = await createFixture();
    const before = sessionCalls;
    assert.equal(
      (await call("/api/payments/initiate", { method: "POST", body: { orderId: order._id } }))
        .status,
      401,
    );
    assert.equal(
      (
        await call("/api/payments/initiate", {
          method: "POST",
          token: await signToken("operator@example.com"),
          body: { orderId: order._id },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("/api/payments/initiate", {
          method: "POST",
          token: await signToken("buyer2@example.com"),
          body: { orderId: order._id },
        })
      ).status,
      403,
    );

    const response = await call("/api/payments/initiate", {
      method: "POST",
      token: await signToken("buyer@example.com"),
      body: { orderId: order._id },
    });
    assert.equal(response.status, 200);
    const body = response.body as { gatewayPageUrl: string; tranId: string; amount: number };
    assert.equal(body.tranId, order.tranId);
    assert.equal(body.amount, amount);
    assert.ok(body.gatewayPageUrl.includes(order.tranId));
    assert.equal(sessionCalls, before + 1);
  });

  it("refuses sold-out, non-open and already-paid orders", async () => {
    const soldOut = await createFixture({ availableKg: 0 });
    assert.equal(
      (
        await call("/api/payments/initiate", {
          method: "POST",
          token: await signToken("buyer@example.com"),
          body: { orderId: soldOut.order._id },
        })
      ).status,
      409,
    );

    const closed = await createFixture({ status: "dispatched" });
    assert.equal(
      (
        await call("/api/payments/initiate", {
          method: "POST",
          token: await signToken("buyer@example.com"),
          body: { orderId: closed.order._id },
        })
      ).status,
      409,
    );

    const paid = await createFixture();
    await Order.updateOne({ _id: paid.order._id }, { $set: { paymentStatus: "paid" } });
    assert.equal(
      (
        await call("/api/payments/initiate", {
          method: "POST",
          token: await signToken("buyer@example.com"),
          body: { orderId: paid.order._id },
        })
      ).status,
      409,
    );
  });
});

describe("success callbacks", () => {
  it("validates with the gateway, confirms the order and deducts stock atomically", async () => {
    const { batch, order, amount } = await createFixture();
    setValidation(order.tranId, amount);

    const response = await call("/api/payments/success", {
      method: "POST",
      body: successBody(order.tranId, amount),
    });
    assert.equal(response.status, 200);
    assert.equal((response.body as { kind: string }).kind, "paid");

    const updatedOrder = await Order.findById(order._id);
    const updatedBatch = await Batch.findById(batch._id);
    assert.equal(updatedOrder?.status, "confirmed");
    assert.equal(updatedOrder?.paymentStatus, "paid");
    assert.equal(updatedBatch?.availableKg, 8);

    const payments = await Payment.find({ tranId: order.tranId });
    assert.equal(payments.length, 1);
    assert.equal(payments[0].status, "VALID");
    assert.equal(payments[0].valId, validation.valId);
    assert.equal(payments[0].amount, amount);
    assert.equal(payments[0].currency, "BDT");
  });

  it("is idempotent for duplicate callbacks", async () => {
    const { batch, order, amount } = await createFixture();
    setValidation(order.tranId, amount);
    const body = successBody(order.tranId, amount);

    const first = await call("/api/payments/success", { method: "POST", body });
    const second = await call("/api/payments/success", { method: "POST", body });
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal((second.body as { kind: string }).kind, "already_processed");
    assert.equal((await Batch.findById(batch._id))?.availableKg, 8);
    assert.equal((await Payment.find({ tranId: order.tranId })).length, 1);
  });

  it("handles concurrent success callbacks with one deduction", async () => {
    const { batch, order, amount } = await createFixture();
    setValidation(order.tranId, amount);
    const body = successBody(order.tranId, amount);

    const results = await Promise.all([
      call("/api/payments/success", { method: "POST", body }),
      call("/api/payments/success", { method: "POST", body }),
    ]);
    assert.ok(results.every((result) => result.status === 200));
    assert.equal((await Batch.findById(batch._id))?.availableKg, 8);
    assert.equal((await Payment.find({ tranId: order.tranId })).length, 1);
    assert.equal((await Order.findById(order._id))?.paymentStatus, "paid");
  });

  it("rejects invalid amount, currency and gateway status", async () => {
    const amountFixture = await createFixture();
    setValidation(amountFixture.order.tranId, amountFixture.amount + 1);
    const badAmount = await call("/api/payments/success", {
      method: "POST",
      body: successBody(amountFixture.order.tranId, amountFixture.amount),
    });
    assert.equal(badAmount.status, 409);
    assert.equal((await Order.findById(amountFixture.order._id))?.paymentStatus, "unpaid");
    assert.equal((await Payment.find({ tranId: amountFixture.order.tranId })).length, 0);

    const currencyFixture = await createFixture();
    setValidation(currencyFixture.order.tranId, currencyFixture.amount, { currency: "USD" });
    assert.equal(
      (
        await call("/api/payments/success", {
          method: "POST",
          body: successBody(currencyFixture.order.tranId, currencyFixture.amount),
        })
      ).status,
      409,
    );

    const statusFixture = await createFixture();
    setValidation(statusFixture.order.tranId, statusFixture.amount, {
      status: "INVALID_TRANSACTION",
    });
    assert.equal(
      (
        await call("/api/payments/success", {
          method: "POST",
          body: successBody(statusFixture.order.tranId, statusFixture.amount),
        })
      ).status,
      502,
    );
  });

  it("requires val_id", async () => {
    const response = await call("/api/payments/success", {
      method: "POST",
      body: { tran_id: "KH-anything" },
    });
    assert.equal(response.status, 422);
  });

  it("keeps a VALID payment and reports refund_pending when stock is gone", async () => {
    const first = await createFixture({ availableKg: 1, quantityKg: 1 });
    const second = await createFixture({ availableKg: 1, quantityKg: 1 });
    // Both fixtures independently have 1 kg; simulate a shared batch race by
    // pointing the second order at the first batch with no stock left.
    await Order.updateOne(
      { _id: second.order._id },
      { $set: { batchId: first.batch._id, pricePerKg: 50, deliveryCharge: 20, totalAmount: 70 } },
    );

    setValidation(first.order.tranId, first.order.totalAmount);
    const firstResult = await call("/api/payments/success", {
      method: "POST",
      body: successBody(first.order.tranId, first.order.totalAmount),
    });
    assert.equal((firstResult.body as { kind: string }).kind, "paid");

    setValidation(second.order.tranId, 70);
    const secondResult = await call("/api/payments/success", {
      method: "POST",
      body: successBody(second.order.tranId, 70),
    });
    assert.equal(secondResult.status, 200);
    assert.equal((secondResult.body as { kind: string }).kind, "refund_pending");
    assert.match(String(secondResult.body?.message), /refund pending/i);
    assert.match(String(secondResult.body?.message), /manual refund/i);

    const refundedOrder = await Order.findById(second.order._id);
    assert.equal(refundedOrder?.status, "cancelled");
    assert.equal(refundedOrder?.paymentStatus, "refund_pending");
    const payment = await Payment.findOne({ tranId: second.order.tranId });
    assert.equal(payment?.status, "VALID");
    assert.equal((await Batch.findById(first.batch._id))?.availableKg, 0);
  });
});

describe("failure and cancellation callbacks", () => {
  it("records FAILED and marks the order failed", async () => {
    const { batch, order } = await createFixture();
    const response = await call("/api/payments/fail", {
      method: "POST",
      body: { tran_id: order.tranId, status: "FAILED" },
    });
    assert.equal(response.status, 200);
    assert.equal((response.body as { kind: string }).kind, "failed");
    assert.equal((await Order.findById(order._id))?.status, "failed");
    assert.equal((await Batch.findById(batch._id))?.availableKg, 10);
    assert.equal((await Payment.findOne({ tranId: order.tranId }))?.status, "FAILED");

    const duplicate = await call("/api/payments/fail", {
      method: "POST",
      body: { tran_id: order.tranId },
    });
    assert.equal((duplicate.body as { kind: string }).kind, "already_processed");
    assert.equal((await Payment.find({ tranId: order.tranId })).length, 1);
  });

  it("records CANCELLED and marks the order failed", async () => {
    const { order } = await createFixture();
    const response = await call("/api/payments/cancel", {
      method: "POST",
      body: { tran_id: order.tranId, status: "CANCELLED" },
    });
    assert.equal(response.status, 200);
    assert.equal((response.body as { kind: string }).kind, "cancelled");
    assert.equal((await Order.findById(order._id))?.status, "failed");
    assert.equal((await Payment.findOne({ tranId: order.tranId }))?.status, "CANCELLED");
  });

  it("a late failure callback cannot flip a paid order", async () => {
    const { order, amount } = await createFixture();
    setValidation(order.tranId, amount);
    await call("/api/payments/success", {
      method: "POST",
      body: successBody(order.tranId, amount),
    });
    const late = await call("/api/payments/fail", {
      method: "POST",
      body: { tran_id: order.tranId },
    });
    assert.equal((late.body as { kind: string }).kind, "already_processed");
    assert.equal((await Order.findById(order._id))?.paymentStatus, "paid");
    assert.equal((await Payment.findOne({ tranId: order.tranId }))?.status, "VALID");
  });
});

describe("payment record immutability", () => {
  it("does not expose PATCH or DELETE for payment records", async () => {
    const { order } = await createFixture();
    const token = await signToken("admin@example.com");
    assert.equal(
      (
        await call(`/api/payments/${order._id}`, {
          method: "PATCH",
          token,
          body: { status: "VALID" },
        })
      ).status,
      404,
    );
    assert.equal(
      (await call(`/api/payments/${order._id}`, { method: "DELETE", token })).status,
      404,
    );
  });
});
