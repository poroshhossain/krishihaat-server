import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type Express } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import mongoose from "mongoose";
import { after, before, describe, it } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server";
import { errorHandler } from "../../middlewares/error.middleware.js";
import {
  createAuthMiddlewares,
  type AuthMiddlewares,
  type AuthUserRecord,
} from "../auth/auth.middleware.js";
import { createTokenVerifier } from "../auth/auth.verifier.js";
import { createOperatorRouter } from "../batch/operator.route.js";
import { Batch } from "../batch/batch.model.js";
import { Crop } from "../crop/crop.model.js";
import { Payment } from "../payment/payment.model.js";
import { createPaymentRouter } from "../payment/payment.route.js";
import { Order } from "./order.model.js";
import { createOrderRouter } from "./order.route.js";

const ISSUER = "https://auth.example";
const tag = () => randomUUID().slice(0, 8);
const future = (days: number) => new Date(Date.now() + days * 86400000);

const users: Record<string, AuthUserRecord> = {
  "buyer@example.com": {
    id: "b1",
    name: "Buyer One",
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
  "buyer3@example.com": {
    id: "b3",
    name: "Buyer Three",
    email: "buyer3@example.com",
    role: "user",
    isVerified: false,
  },
  "operator@example.com": {
    id: "o1",
    name: "Operator One",
    email: "operator@example.com",
    role: "operator",
    isVerified: true,
    farmName: "Farm One",
  },
  "other@example.com": {
    id: "o2",
    name: "Operator Two",
    email: "other@example.com",
    role: "operator",
    isVerified: true,
    farmName: "Farm Two",
  },
  "new@example.com": {
    id: "o3",
    name: "New Operator",
    email: "new@example.com",
    role: "operator",
    isVerified: false,
    farmName: "New Farm",
  },
  "admin@example.com": {
    id: "a1",
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
    isVerified: false,
  },
};

let mongod: MongoMemoryServer;
let server: Server;
let baseUrl: string;
let signToken: (email: string) => Promise<string>;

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

const createOpenBatch = async (overrides: Record<string, unknown> = {}) => {
  const crop = await Crop.create({ name: `Order-Crop-${tag()}`, category: "Fruit" });
  return Batch.create({
    cropId: crop._id,
    cropName: crop.name,
    category: crop.category,
    title: `Batch-${tag()}`,
    description: "Fresh mangoes packed with care",
    image: "https://example.com/batch.jpg",
    district: "Rajshahi",
    harvestDate: future(20),
    totalKg: 100,
    availableKg: 100,
    pricePerKg: 50,
    minOrderKg: 5,
    deliveryCharge: 20,
    operatorName: "Operator One",
    operatorEmail: "operator@example.com",
    farmName: "Farm One",
    status: "open",
    ...overrides,
  });
};

const orderBody = (batchId: unknown, quantityKg = 10, extra: Record<string, unknown> = {}) => ({
  batchId: String(batchId),
  quantityKg,
  buyerPhone: "01700000000",
  deliveryAddress: "Dhaka",
  deliveryDistrict: "Dhaka",
  ...extra,
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "order-test-key";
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
      .setProtectedHeader({ alg: "EdDSA", kid: "order-test-key" })
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

  const app: Express = express();
  app.use(express.json());
  app.use("/api/orders", createOrderRouter(auth));
  app.use("/api/operator", createOperatorRouter(auth));
  app.use("/api/payments", createPaymentRouter(auth));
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
  await mongod.stop();
});

describe("POST /api/orders — buyer-only creation", () => {
  it("requires an authenticated buyer", async () => {
    const batch = await createOpenBatch();
    const token = await signToken("buyer@example.com");
    assert.equal(
      (await call("/api/orders", { method: "POST", body: orderBody(batch._id) })).status,
      401,
    );
    for (const email of ["operator@example.com", "new@example.com", "admin@example.com"]) {
      assert.equal(
        (
          await call("/api/orders", {
            method: "POST",
            token: await signToken(email),
            body: orderBody(batch._id),
          })
        ).status,
        403,
      );
    }
    assert.ok(token);
  });

  it("creates an unpaid pending order with server-controlled data", async () => {
    const batch = await createOpenBatch();
    const response = await call("/api/orders", {
      method: "POST",
      token: await signToken("buyer@example.com"),
      body: orderBody(batch._id, 10),
    });
    assert.equal(response.status, 201);
    const order = response.body as {
      batchTitle: string;
      cropName: string;
      image: string;
      harvestDate: string;
      operatorEmail: string;
      farmName: string;
      pricePerKg: number;
      deliveryCharge: number;
      quantityKg: number;
      totalAmount: number;
      status: string;
      paymentStatus: string;
      buyerEmail: string;
      tranId: string;
    };
    assert.equal(order.batchTitle, batch.title);
    assert.equal(order.cropName, batch.cropName);
    assert.equal(order.image, batch.image);
    assert.equal(order.operatorEmail, "operator@example.com");
    assert.equal(order.farmName, "Farm One");
    assert.equal(order.pricePerKg, 50);
    assert.equal(order.deliveryCharge, 20);
    assert.equal(order.totalAmount, 520);
    assert.equal(order.status, "pending");
    assert.equal(order.paymentStatus, "unpaid");
    assert.equal(order.buyerEmail, "buyer@example.com");
    assert.ok(order.tranId.startsWith("KH-"));

    const unchanged = await Batch.findById(batch._id);
    assert.equal(unchanged?.availableKg, 100);
    assert.equal(unchanged?.reservedKg, 10, "pending order must reserve stock atomically");
  });

  it("generates a distinct tranId per order", async () => {
    const batch = await createOpenBatch();
    const token = await signToken("buyer@example.com");
    const first = await call("/api/orders", { method: "POST", token, body: orderBody(batch._id) });
    const second = await call("/api/orders", { method: "POST", token, body: orderBody(batch._id) });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.notEqual(
      (first.body as { tranId: string }).tranId,
      (second.body as { tranId: string }).tranId,
    );
  });

  it("prevents concurrent orders from overselling stock", async () => {
    const batch = await createOpenBatch({ availableKg: 100, minOrderKg: 1 });
    const token = await signToken("buyer@example.com");
    const first = await call("/api/orders", { method: "POST", token, body: orderBody(batch._id, 60) });
    const second = await call("/api/orders", { method: "POST", token, body: orderBody(batch._id, 60) });
    assert.equal(first.status, 201);
    assert.equal(second.status, 409);
    const after = await Batch.findById(batch._id);
    assert.equal(after?.reservedKg, 60);
    assert.equal(after?.availableKg, 100);
  });

  it("validates batch state and quantity rules", async () => {
    const token = await signToken("buyer@example.com");
    const cases: Array<[unknown, number, number]> = [
      [new mongoose.Types.ObjectId(), 10, 404], // missing batch
      [(await createOpenBatch({ status: "dispatched" }))._id, 10, 409],
      [(await createOpenBatch({ harvestDate: future(-1) }))._id, 10, 409],
      [(await createOpenBatch({ availableKg: 0 }))._id, 10, 409],
      [(await createOpenBatch({ minOrderKg: 20 }))._id, 10, 409],
      [(await createOpenBatch({ availableKg: 5 }))._id, 10, 409],
    ];
    for (const [batchId, quantity, status] of cases) {
      const response = await call("/api/orders", {
        method: "POST",
        token,
        body: orderBody(batchId, quantity),
      });
      assert.equal(response.status, status);
    }
    const fractional = await createOpenBatch();
    assert.equal(
      (await call("/api/orders", { method: "POST", token, body: orderBody(fractional._id, 2.5) }))
        .status,
      422,
    );
  });

  it("never trusts client-supplied money or identity fields", async () => {
    const batch = await createOpenBatch({ pricePerKg: 50 });
    const response = await call("/api/orders", {
      method: "POST",
      token: await signToken("buyer@example.com"),
      body: orderBody(batch._id, 10, {
        totalAmount: 1,
        pricePerKg: 1,
        deliveryCharge: 0,
        buyerEmail: "attacker@example.com",
        operatorEmail: "attacker@example.com",
        status: "delivered",
        paymentStatus: "paid",
      }),
    });
    assert.equal(response.status, 422);
    assert.equal((response.body as { code: string }).code, "VALIDATION_ERROR");
  });
});

describe("GET /api/orders/my and GET /api/orders/:id", () => {
  it("shows buyers only their own orders with pagination", async () => {
    const batch = await createOpenBatch();
    const token = await signToken("buyer3@example.com");
    for (let i = 0; i < 12; i += 1) {
      await Order.create({
        batchId: batch._id,
        batchTitle: batch.title,
        cropName: batch.cropName,
        harvestDate: batch.harvestDate,
        operatorEmail: batch.operatorEmail,
        farmName: batch.farmName,
        buyerName: "Buyer Three",
        buyerEmail: "buyer3@example.com",
        quantityKg: 5,
        pricePerKg: 50,
        deliveryCharge: 20,
        tranId: `KH-${tag()}-${i}`,
      });
    }
    await Order.create({
      batchId: batch._id,
      batchTitle: batch.title,
      cropName: batch.cropName,
      harvestDate: batch.harvestDate,
      operatorEmail: batch.operatorEmail,
      farmName: batch.farmName,
      buyerName: "Buyer Two",
      buyerEmail: "buyer2@example.com",
      quantityKg: 5,
      pricePerKg: 50,
      deliveryCharge: 20,
      tranId: `KH-${tag()}-other`,
    });

    const first = await call("/api/orders/my?page=1&limit=5", { token });
    assert.equal(first.status, 200);
    const page = first.body as unknown as {
      orders: Array<{ buyerEmail: string }>;
      total: number;
      page: number;
      totalPages: number;
    };
    assert.equal(page.orders.length, 5);
    assert.equal(page.total, 12);
    assert.equal(page.page, 1);
    assert.equal(page.totalPages, 3);
    assert.ok(page.orders.every((order) => order.buyerEmail === "buyer3@example.com"));

    const third = await call("/api/orders/my?page=3&limit=5", { token });
    assert.equal((third.body as unknown as { orders: unknown[] }).orders.length, 2);
    const beyond = await call("/api/orders/my?page=99&limit=5", { token });
    const beyondBody = beyond.body as unknown as {
      orders: unknown[];
      total: number;
      totalPages: number;
    };
    assert.deepEqual(beyondBody.orders, []);
    assert.equal(beyondBody.total, 12);

    for (const path of ["/api/orders/my?page=0", "/api/orders/my?limit=51"]) {
      assert.equal((await call(path, { token })).status, 422);
    }
    assert.equal((await call("/api/orders/my")).status, 401);
    assert.equal(
      (await call("/api/orders/my", { token: await signToken("operator@example.com") })).status,
      403,
    );
  });

  it("scopes order detail reads", async () => {
    const batch = await createOpenBatch();
    const created = await call("/api/orders", {
      method: "POST",
      token: await signToken("buyer@example.com"),
      body: orderBody(batch._id),
    });
    const id = (created.body as { _id: string })._id;

    assert.equal(
      (await call(`/api/orders/${id}`, { token: await signToken("buyer@example.com") })).status,
      200,
    );
    assert.equal(
      (await call(`/api/orders/${id}`, { token: await signToken("buyer2@example.com") })).status,
      404,
    );
    assert.equal((await call(`/api/orders/${id}`)).status, 401);
  });
});

describe("GET /api/operator/batches/:id/orders", () => {
  it("allows only the owning operator, with pagination", async () => {
    const batch = await createOpenBatch();
    for (let i = 0; i < 3; i += 1) {
      await Order.create({
        batchId: batch._id,
        batchTitle: batch.title,
        cropName: batch.cropName,
        harvestDate: batch.harvestDate,
        operatorEmail: batch.operatorEmail,
        farmName: batch.farmName,
        buyerName: "Buyer One",
        buyerEmail: "buyer@example.com",
        quantityKg: 5,
        pricePerKg: 50,
        deliveryCharge: 20,
        tranId: `KH-${tag()}-op-${i}`,
      });
    }

    const owner = await call(`/api/operator/batches/${batch._id}/orders?page=1&limit=2`, {
      token: await signToken("operator@example.com"),
    });
    assert.equal(owner.status, 200);
    const page = owner.body as unknown as {
      orders: unknown[];
      total: number;
      page: number;
      totalPages: number;
    };
    assert.equal(page.orders.length, 2);
    assert.equal(page.total, 3);
    assert.equal(page.totalPages, 2);

    assert.equal(
      (
        await call(`/api/operator/batches/${batch._id}/orders`, {
          token: await signToken("other@example.com"),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(`/api/operator/batches/${batch._id}/orders`, {
          token: await signToken("buyer@example.com"),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(`/api/operator/batches/${batch._id}/orders`, {
          token: await signToken("new@example.com"),
        })
      ).status,
      403,
    );
    assert.equal((await call(`/api/operator/batches/${batch._id}/orders`)).status, 401);
    assert.equal(
      (
        await call("/api/operator/batches/not-an-id/orders", {
          token: await signToken("operator@example.com"),
        })
      ).status,
      400,
    );
  });
});

describe("GET /api/payments/my", () => {
  it("returns only the buyer's payments with pagination", async () => {
    const batch = await createOpenBatch();
    for (let i = 0; i < 3; i += 1) {
      const order = await Order.create({
        batchId: batch._id,
        batchTitle: batch.title,
        cropName: batch.cropName,
        harvestDate: batch.harvestDate,
        operatorEmail: batch.operatorEmail,
        farmName: batch.farmName,
        buyerName: "Buyer One",
        buyerEmail: "buyer@example.com",
        quantityKg: 5,
        pricePerKg: 50,
        deliveryCharge: 20,
        tranId: `KH-${tag()}-pay-${i}`,
      });
      await Payment.create({
        orderId: order._id,
        batchId: batch._id,
        tranId: order.tranId,
        amount: order.totalAmount,
        status: "VALID",
        currency: "bdt",
        provider: "stripe",
        buyerEmail: "buyer@example.com",
        operatorEmail: batch.operatorEmail,
        cropName: batch.cropName,
      });
    }
    await Payment.create({
      orderId: new mongoose.Types.ObjectId(),
      batchId: batch._id,
      tranId: `KH-${tag()}-other-pay`,
      amount: 100,
      status: "VALID",
        currency: "bdt",
        provider: "stripe",
      buyerEmail: "buyer2@example.com",
    });

    const response = await call("/api/payments/my?page=1&limit=2", {
      token: await signToken("buyer@example.com"),
    });
    assert.equal(response.status, 200);
    const page = response.body as unknown as {
      payments: Array<{ buyerEmail: string }>;
      total: number;
      page: number;
      totalPages: number;
    };
    assert.equal(page.payments.length, 2);
    assert.equal(page.total, 3);
    assert.equal(page.totalPages, 2);
    assert.ok(page.payments.every((payment) => payment.buyerEmail === "buyer@example.com"));

    assert.equal((await call("/api/payments/my")).status, 401);
    assert.equal(
      (await call("/api/payments/my", { token: await signToken("operator@example.com") })).status,
      403,
    );
    assert.equal(
      (await call("/api/payments/my?page=0", { token: await signToken("buyer@example.com") }))
        .status,
      422,
    );
  });
});
