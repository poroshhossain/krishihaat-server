import assert from "node:assert/strict";
import express, { type Express } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import Stripe from "stripe";
import { after, before, describe, it } from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";

import { errorHandler } from "../../middlewares/error.middleware.js";
import {
  createAuthMiddlewares,
  type AuthMiddlewares,
} from "../auth/auth.middleware.js";
import { createTokenVerifier } from "../auth/auth.verifier.js";
import { Batch } from "../batch/batch.model.js";
import { Order } from "../order/order.model.js";
import { Payment } from "./payment.model.js";
import { StripeEvent } from "./stripe-event.model.js";
import { createPaymentController } from "./payment.controller.js";
import { createPaymentRouter } from "./payment.route.js";
import { createPaymentService } from "./payment.service.js";
import type { StripeGateway } from "./stripe.client.js";

const ISSUER = "https://auth.example";
const WEBHOOK_SECRET = "whsec_test";
const tag = () => new mongoose.Types.ObjectId().toString().slice(-8);

let replSet: MongoMemoryReplSet;
let server: Server;
let baseUrl: string;
let signToken: (email: string) => Promise<string>;
let validSignature = true;
let lastSession: Stripe.Checkout.Session;
let lastEvent: Stripe.Event;
let createdSessions = 0;

const session = (overrides: Record<string, unknown> = {}): Stripe.Checkout.Session =>
  ({
    id: `cs_test_${tag()}`,
    object: "checkout.session",
    mode: "payment",
    payment_status: "paid",
    currency: "bdt",
    amount_total: 0,
    client_reference_id: "",
    metadata: {},
    payment_intent: `pi_${tag()}`,
    ...overrides,
  }) as Stripe.Checkout.Session;

const fakeGateway: StripeGateway = {
  async createCheckoutSession(params) {
    createdSessions += 1;
    lastSession = session({
      amount_total: params.line_items?.reduce(
        (sum, item) =>
          sum +
          (item.price_data?.unit_amount ?? 0) * (item.quantity ?? 1),
        0,
      ),
      client_reference_id: params.client_reference_id,
      metadata: params.metadata,
      payment_intent_data: params.payment_intent_data,
      success_url: params.success_url,
      cancel_url: params.cancel_url,
    }) as unknown as Stripe.Checkout.Session;
    return { ...lastSession, url: `https://checkout.stripe.test/${lastSession.id}` } as Stripe.Checkout.Session;
  },
  async retrieveSession(id) {
    return { ...lastSession, id } as Stripe.Checkout.Session;
  },
  constructEvent(_payload, _signature, secret) {
    if (!validSignature || secret !== WEBHOOK_SECRET) {
      throw new Error("Invalid signature");
    }
    return lastEvent;
  },
};

const users: Record<string, { id: string; role: string; email: string; name: string; isVerified: boolean }> = {
  "buyer@example.com": { id: "buyer-id", email: "buyer@example.com", role: "user", name: "Buyer", isVerified: false },
  "other@example.com": { id: "other-id", email: "other@example.com", role: "user", name: "Other", isVerified: false },
  "operator@example.com": { id: "op-id", email: "operator@example.com", role: "operator", name: "Op", isVerified: true },
};

type CallOptions = { method?: string; token?: string; body?: unknown; correlationId?: string };
const call = async (path: string, options: CallOptions = {}) => {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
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

const webhook = async (event: Stripe.Event, signature = "test-signature") => {
  // The fake gateway verifies the "signature" and returns the current event.
  lastEvent = event;
  const response = await fetch(`${baseUrl}/api/payments/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: JSON.stringify(event),
  });
  return {
    status: response.status,
    body: (await response.json().catch(() => null)) as Record<string, unknown> | null,
  };
};

const cropId = () => new mongoose.Types.ObjectId();
const makeBatch = async (overrides: Record<string, unknown> = {}) =>
  Batch.create({
    cropId: cropId(),
    cropName: "Mango",
    category: "Fruit",
    title: "Test harvest",
    description: "Fresh mangoes",
    district: "Rajshahi",
    harvestDate: new Date(Date.now() + 8.64e7),
    totalKg: 100,
    availableKg: 100,
    reservedKg: 0,
    pricePerKg: 50,
    minOrderKg: 5,
    deliveryCharge: 20,
    operatorName: "Op",
    operatorEmail: "operator@example.com",
    farmName: "Farm",
    status: "open",
    ...overrides,
  });

const makeOrder = async (overrides: Record<string, unknown> = {}) => {
  const batch = await makeBatch();
  return Order.create({
    batchId: batch._id,
    batchTitle: batch.title,
    cropName: batch.cropName,
    image: batch.image,
    harvestDate: batch.harvestDate,
    operatorEmail: batch.operatorEmail,
    farmName: batch.farmName,
    buyerName: "Buyer",
    buyerEmail: "buyer@example.com",
    quantityKg: 10,
    pricePerKg: batch.pricePerKg,
    deliveryCharge: batch.deliveryCharge,
    totalAmount: 520,
    status: "pending",
    paymentStatus: "unpaid",
    tranId: `KH-${tag()}`,
    ...overrides,
  });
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
    { jwksUrl: `${ISSUER}/api/auth/jwks`, issuer: ISSUER, audience: ISSUER, algorithms: ["EdDSA"] },
    createLocalJWKSet(jwks),
  );
  const auth: AuthMiddlewares = createAuthMiddlewares({
    verifier,
    findUserByEmail: async (email) =>
      users[email]
        ? {
            id: users[email].id,
            name: users[email].name,
            email,
            role: users[email].role as "user" | "operator" | "admin",
            isVerified: users[email].isVerified,
          }
        : null,
  });
  signToken = async (email) =>
    new SignJWT({ email, sub: users[email]?.id ?? email })
      .setProtectedHeader({ alg: "EdDSA", kid: "payment-test-key" })
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

  const stripeConfig = {
    secretKey: "sk_test_fake",
    webhookSecret: WEBHOOK_SECRET,
    currency: "bdt",
    successUrl: "http://localhost:3100/payment/success",
    cancelUrl: "http://localhost:3100/payment/cancel",
    frontendUrl: "http://localhost:3100",
    backendUrl: "http://localhost:5000",
  };
  const service = createPaymentService({ gateway: fakeGateway, stripeConfig });
  const controller = createPaymentController(service);

  const app: Express = express();
  app.post("/api/payments/webhook", express.raw({ type: "application/json" }), (req, res) =>
    controller.webhook(req, res),
  );
  app.use(express.json());
  app.use(
    "/api/payments",
    createPaymentRouter(
      { verifyToken: auth.verifyToken, verifyUser: auth.verifyUser, verifyBuyer: auth.verifyBuyer },
      controller,
    ),
  );
  app.use(errorHandler);

  await new Promise<void>((resolve) => {
    server = createServer(app).listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await mongoose.disconnect();
  await replSet.stop();
});

describe("POST /api/payments/checkout-session", () => {
  it("requires an authenticated buyer and the owning order", async () => {
    const order = await makeOrder();
    assert.equal((await call("/api/payments/checkout-session", { method: "POST", body: { orderId: order._id } })).status, 401);
    for (const email of ["operator@example.com", "other@example.com"]) {
      const response = await call("/api/payments/checkout-session", {
        method: "POST",
        token: await signToken(email),
        body: { orderId: order._id },
      });
      assert.equal(response.status, 403, `${email}: ${JSON.stringify(response.body)}`);
    }
  });

  it("creates a session with server-computed amount and metadata", async () => {
    const order = await makeOrder();
    const response = await call("/api/payments/checkout-session", {
      method: "POST",
      token: await signToken("buyer@example.com"),
      body: { orderId: order._id.toString() },
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const body = response.body as { checkoutUrl: string; amount: number; currency: string; tranId: string };
    assert.ok(body.checkoutUrl.includes("checkout.stripe.test"));
    assert.equal(body.amount, 520);
    assert.equal(body.currency, "bdt");
    assert.equal(body.tranId, order.tranId);
    const payment = await Payment.findOne({ tranId: order.tranId });
    assert.equal(payment?.status, "PENDING");
    assert.equal(payment?.checkoutSessionId, lastSession.id);
  });

  it("refuses already paid orders", async () => {
    const order = await makeOrder({ status: "confirmed", paymentStatus: "paid" });
    const response = await call("/api/payments/checkout-session", {
      method: "POST",
      token: await signToken("buyer@example.com"),
      body: { orderId: order._id.toString() },
    });
    assert.equal(response.status, 409);
  });
});

describe("Stripe webhook", () => {
  it("rejects an invalid signature", async () => {
    const order = await makeOrder();
    lastSession = session({
      metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
      client_reference_id: order._id.toString(),
      amount_total: 52000,
    }) as unknown as Stripe.Checkout.Session;
    validSignature = false;
    const response = await webhook({ id: `evt_${tag()}`, type: "checkout.session.completed", data: { object: lastSession } } as unknown as Stripe.Event);
    assert.equal(response.status, 400);
    validSignature = true;
  });

  it("confirms payment, creates one payment record and deducts stock exactly once", async () => {
    const order = await makeOrder();
    lastSession = session({
      metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
      client_reference_id: order._id.toString(),
      amount_total: 52000,
    }) as unknown as Stripe.Checkout.Session;

    const first = await webhook(lastSession && ({ id: `evt_${tag()}`, type: "checkout.session.completed", data: { object: lastSession } } as Stripe.Event));
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body?.kind, "paid");

    const updated = await Order.findById(order._id);
    assert.equal(updated?.status, "confirmed");
    assert.equal(updated?.paymentStatus, "paid");
    const payments = await Payment.find({ tranId: order.tranId });
    assert.equal(payments.length, 1);
    assert.equal(payments[0].status, "VALID");
    assert.equal(payments[0].provider, "stripe");
    assert.equal(payments[0].amount, 520);
    assert.equal(payments[0].currency, "bdt");
    const batch = await Batch.findById(order.batchId);
    assert.equal(batch?.availableKg, 90, "10 kg deducted once");
    assert.equal(batch?.reservedKg, 0);
  });

  it("is idempotent for duplicate and retried events", async () => {
    const order = await makeOrder();
    const event = {
      id: `evt_${tag()}`,
      type: "checkout.session.completed",
      data: {
        object: session({
          metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
          client_reference_id: order._id.toString(),
          amount_total: 52000,
        }),
      },
    } as Stripe.Event;
    lastSession = event.data.object as Stripe.Checkout.Session;

    const first = await webhook(event);
    const replay = await webhook(event);
    assert.equal(first.body?.kind, "paid");
    assert.equal(replay.body?.kind, "already_processed");
    assert.equal((await Payment.find({ tranId: order.tranId })).length, 1);
    assert.equal((await Batch.findById(order.batchId))?.availableKg, 90);
    assert.equal(await StripeEvent.countDocuments({ eventId: event.id }), 1);
  });

  it("rejects amount and currency mismatches", async () => {
    for (const override of [{ amount_total: 1 }, { currency: "usd" }]) {
      const order = await makeOrder();
      lastSession = session({
        metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
        client_reference_id: order._id.toString(),
        amount_total: 52000,
        ...override,
      }) as unknown as Stripe.Checkout.Session;
      const response = await webhook({ id: `evt_${tag()}`, type: "checkout.session.completed", data: { object: lastSession } } as unknown as Stripe.Event);
      assert.equal(response.status, 400, JSON.stringify(response.body));
      assert.equal((await Order.findById(order._id))?.paymentStatus, "unpaid");
      assert.equal((await Batch.findById(order.batchId))?.availableKg, 100);
    }
  });

  it("handles a failed PaymentIntent without deducting stock", async () => {
    const order = await makeOrder();
    const response = await webhook({
      id: `evt_${tag()}`,
      type: "payment_intent.payment_failed",
      data: {
        object: {
          id: `pi_${tag()}`,
          metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
          last_payment_error: { message: "Card declined" },
        },
      },
    } as unknown as Stripe.Event);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body?.kind, "failed");
    assert.equal((await Order.findById(order._id))?.status, "pending");
    assert.equal((await Order.findById(order._id))?.paymentStatus, "unpaid");
    assert.equal((await Payment.findOne({ tranId: order.tranId }))?.status, "FAILED");
    assert.equal((await Batch.findById(order.batchId))?.availableKg, 100);
  });

  it("handles an expired Checkout Session without deducting stock", async () => {
    const order = await makeOrder();
    const response = await webhook({
      id: `evt_${tag()}`,
      type: "checkout.session.expired",
      data: {
        object: session({
          payment_status: "unpaid",
          metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
          client_reference_id: order._id.toString(),
        }),
      },
    } as unknown as Stripe.Event);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body?.kind, "expired");
    assert.equal((await Order.findById(order._id))?.status, "cancelled");
    assert.equal((await Payment.findOne({ tranId: order.tranId }))?.status, "EXPIRED");
    assert.equal((await Batch.findById(order.batchId))?.availableKg, 100);
  });

  it("ignores out-of-order success after expiry", async () => {
    const order = await makeOrder({ status: "cancelled" });
    lastSession = session({
      metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
      client_reference_id: order._id.toString(),
      amount_total: 52000,
    }) as unknown as Stripe.Checkout.Session;
    const response = await webhook({ id: `evt_${tag()}`, type: "checkout.session.completed", data: { object: lastSession } } as unknown as Stripe.Event);
    assert.equal(response.status, 409);
    assert.equal((await Order.findById(order._id))?.paymentStatus, "unpaid");
  });

  it("allows a safe payment retry after failure", async () => {
    const order = await makeOrder();
    await webhook({
      id: `evt_${tag()}`,
      type: "payment_intent.payment_failed",
      data: {
        object: {
          id: `pi_${tag()}`,
          metadata: { orderId: order._id.toString(), buyerId: order.buyerEmail, tranId: order.tranId },
          last_payment_error: { message: "Card declined" },
        },
      },
    } as unknown as Stripe.Event);
    const retry = await call("/api/payments/checkout-session", {
      method: "POST",
      token: await signToken("buyer@example.com"),
      body: { orderId: order._id.toString() },
    });
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
  });
});

describe("GET /api/payments/verify/:orderId", () => {
  it("returns database state only to the owning buyer", async () => {
    const order = await makeOrder();
    assert.equal((await call(`/api/payments/verify/${order._id}`)).status, 401);
    assert.equal(
      (await call(`/api/payments/verify/${order._id}`, { token: await signToken("other@example.com") })).status,
      404,
    );
    const response = await call(`/api/payments/verify/${order._id}`, {
      token: await signToken("buyer@example.com"),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body?.paymentStatus, "unpaid");
    assert.equal(response.body?.status, "pending");
  });

  it("rejects an invalid order id", async () => {
    const response = await call("/api/payments/verify/not-an-id", {
      token: await signToken("buyer@example.com"),
    });
    assert.equal(response.status, 400);
  });
});
