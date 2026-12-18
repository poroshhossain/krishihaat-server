import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type Express } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import mongoose, { type Types } from "mongoose";
import { after, before, describe, it } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server";
import { errorHandler } from "../../middlewares/error.middleware.js";
import {
  createAuthMiddlewares,
  type AuthMiddlewares,
  type AuthUserRecord,
} from "../auth/auth.middleware.js";
import { createTokenVerifier } from "../auth/auth.verifier.js";
import { Crop } from "../crop/crop.model.js";
import { Order, type OrderDoc } from "../order/order.model.js";
import { Batch } from "./batch.model.js";
import { createBatchRouter } from "./batch.route.js";
import { createOperatorRouter } from "./operator.route.js";

const ISSUER = "https://auth.example";
const tag = () => randomUUID().slice(0, 8);
const futureDate = () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

const users: Record<string, AuthUserRecord> = {
  "admin@example.com": {
    id: "admin-id",
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
    isVerified: false,
  },
  "buyer@example.com": {
    id: "buyer-id",
    name: "Buyer",
    email: "buyer@example.com",
    role: "user",
    isVerified: false,
  },
  "operator@example.com": {
    id: "operator-id",
    name: "Operator One",
    email: "operator@example.com",
    role: "operator",
    isVerified: true,
    farmName: "Farm One",
  },
  "other@example.com": {
    id: "other-id",
    name: "Operator Two",
    email: "other@example.com",
    role: "operator",
    isVerified: true,
    farmName: "Farm Two",
  },
  "new@example.com": {
    id: "new-id",
    name: "New Operator",
    email: "new@example.com",
    role: "operator",
    isVerified: false,
    farmName: "New Farm",
  },
};

let mongod: MongoMemoryServer;
let server: Server;
let baseUrl: string;
let signToken: (email: string) => Promise<string>;

type CallOptions = {
  method?: string;
  token?: string;
  body?: unknown;
};

const call = async (path: string, options: CallOptions = {}) => {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body } as {
    status: number;
    body: Record<string, unknown> | null;
  };
};

const createCrop = async (isActive = true, name = `Crop-${tag()}`) =>
  Crop.create({ name, category: "Fruit", isActive });

const batchBody = (cropId: unknown, overrides: Record<string, unknown> = {}) => ({
  cropId: String(cropId),
  title: "Mango harvest",
  description: "Fresh mangoes packed with care",
  image: "https://example.com/batch.jpg",
  district: "Rajshahi",
  harvestDate: futureDate(),
  totalKg: 100,
  pricePerKg: 50,
  minOrderKg: 5,
  deliveryCharge: 20,
  ...overrides,
});

const createBatchDoc = async (overrides: Record<string, unknown> = {}) => {
  const crop = await createCrop();
  return Batch.create({
    cropId: crop._id,
    cropName: crop.name,
    category: crop.category,
    title: "Existing batch",
    description: "Fresh mangoes packed with care",
    image: "https://example.com/batch.jpg",
    district: "Rajshahi",
    harvestDate: new Date(futureDate()),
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

type CreatedOrder = OrderDoc & { _id: Types.ObjectId };

const createOrderDoc = async (
  batch: {
    _id: Types.ObjectId;
    cropName: string;
    title: string;
    harvestDate: Date;
    operatorEmail: string;
    farmName: string;
    pricePerKg: number;
    deliveryCharge: number;
  },
  overrides: Record<string, unknown> = {},
): Promise<CreatedOrder> =>
  Order.create({
    batchId: batch._id,
    batchTitle: batch.title,
    cropName: batch.cropName,
    harvestDate: batch.harvestDate,
    operatorEmail: batch.operatorEmail,
    farmName: batch.farmName,
    buyerName: "Buyer",
    buyerEmail: "buyer@example.com",
    quantityKg: 20,
    pricePerKg: batch.pricePerKg,
    deliveryCharge: batch.deliveryCharge,
    tranId: `KH-${tag()}`,
    ...overrides,
  } as never) as unknown as Promise<CreatedOrder>;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "batch-test-key";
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
      .setProtectedHeader({ alg: "EdDSA", kid: "batch-test-key" })
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

  const app: Express = express();
  app.use(express.json());
  app.use("/api/batches", createBatchRouter(auth));
  app.use("/api/operator", createOperatorRouter(auth));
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

describe("GET /api/batches — search, filter, sort, pagination", () => {
  it("returns a paginated envelope and supports filters", async () => {
    const crop = await createCrop();
    await createBatchDoc({ title: "Alpha Mango", district: "Dhaka", pricePerKg: 10 });
    await createBatchDoc({ title: "Beta Rice", district: "Dhaka", pricePerKg: 30 });
    await createBatchDoc({
      title: "Gamma Fish",
      district: "Khulna",
      pricePerKg: 20,
      cropId: crop._id,
      cropName: crop.name,
    });

    const response = await call("/api/batches?limit=2&page=1");
    assert.equal(response.status, 200);
    const page = response.body as {
      items: unknown[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
    assert.equal(page.items.length, 2);
    assert.ok(page.total >= 3);
    assert.equal(page.page, 1);
    assert.equal(page.limit, 2);
    assert.ok(page.totalPages >= 2);

    const search = await call("/api/batches?search=Alpha");
    const searchBody = search.body as unknown as { items: Array<{ title: string }> };
    assert.ok(searchBody.items.every((item) => item.title.includes("Alpha")));

    const filtered = await call("/api/batches?district=Khulna&sortBy=pricePerKg&order=desc");
    const filteredBody = filtered.body as { items: Array<{ district: string }> };
    assert.ok(filteredBody.items.length > 0);
    assert.ok(filteredBody.items.every((item) => item.district === "Khulna"));
  });

  it("rejects invalid query params with 422", async () => {
    for (const path of [
      "/api/batches?limit=101",
      "/api/batches?district=Atlantis",
      "/api/batches?sortBy=status",
    ]) {
      const response = await call(path);
      assert.equal(response.status, 422);
    }
  });

  it("gets a batch by id", async () => {
    const batch = await createBatchDoc();
    assert.equal((await call(`/api/batches/${batch._id}`)).status, 200);
    assert.equal((await call(`/api/batches/${new mongoose.Types.ObjectId()}`)).status, 404);
    assert.equal((await call("/api/batches/not-an-id")).status, 400);
  });
});

describe("POST /api/batches — verified operators only", () => {
  it("enforces authentication and verification", async () => {
    const crop = await createCrop();
    assert.equal(
      (await call("/api/batches", { method: "POST", body: batchBody(crop._id) })).status,
      401,
    );
    assert.equal(
      (
        await call("/api/batches", {
          method: "POST",
          token: await signToken("buyer@example.com"),
          body: batchBody(crop._id),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("/api/batches", {
          method: "POST",
          token: await signToken("new@example.com"),
          body: batchBody(crop._id),
        })
      ).status,
      403,
    );
  });

  it("creates an open batch with server-owned identity and stock", async () => {
    const crop = await createCrop();
    const response = await call("/api/batches", {
      method: "POST",
      token: await signToken("operator@example.com"),
      body: batchBody(crop._id),
    });
    assert.equal(response.status, 201);
    const batch = response.body as {
      status: string;
      availableKg: number;
      totalKg: number;
      operatorEmail: string;
      cropName: string;
      farmName: string;
    };
    assert.equal(batch.status, "open");
    assert.equal(batch.availableKg, batch.totalKg);
    assert.equal(batch.operatorEmail, "operator@example.com");
    assert.equal(batch.cropName, crop.name);
    assert.equal(batch.farmName, "Farm One");
  });

  it("rejects inactive/missing crops and invalid payloads", async () => {
    const token = await signToken("operator@example.com");
    const inactive = await createCrop(false);
    assert.equal(
      (await call("/api/batches", { method: "POST", token, body: batchBody(inactive._id) })).status,
      409,
    );
    assert.equal(
      (
        await call("/api/batches", {
          method: "POST",
          token,
          body: batchBody(new mongoose.Types.ObjectId()),
        })
      ).status,
      404,
    );

    const invalidBodies = [
      batchBody(await createCrop().then((c) => c._id), { harvestDate: "2020-01-01T00:00:00.000Z" }),
      batchBody(await createCrop().then((c) => c._id), { district: "Atlantis" }),
      batchBody(await createCrop().then((c) => c._id), { image: "not-a-url" }),
      batchBody(await createCrop().then((c) => c._id), { description: "short" }),
      batchBody(await createCrop().then((c) => c._id), { pricePerKg: -5 }),
      batchBody(await createCrop().then((c) => c._id), { operatorEmail: "attacker@example.com" }),
      batchBody(await createCrop().then((c) => c._id), { availableKg: 999 }),
    ];
    for (const body of invalidBodies) {
      const response = await call("/api/batches", { method: "POST", token, body });
      assert.equal(response.status, 422);
    }
  });
});

describe("PATCH /api/batches/:id — edit and stock consistency", () => {
  it("blocks other operators, closed batches and overselling edits", async () => {
    const batch = await createBatchDoc();
    const owner = await signToken("operator@example.com");
    const other = await signToken("other@example.com");

    assert.equal(
      (
        await call(`/api/batches/${batch._id}`, {
          method: "PATCH",
          token: other,
          body: { title: "Hacked" },
        })
      ).status,
      403,
    );
    assert.equal(
      (await call(`/api/batches/${batch._id}`, { method: "PATCH", body: { title: "No auth" } }))
        .status,
      401,
    );

    await createOrderDoc(batch, { status: "confirmed", paymentStatus: "paid", quantityKg: 20 });
    const lower = await call(`/api/batches/${batch._id}`, {
      method: "PATCH",
      token: owner,
      body: { totalKg: 10 },
    });
    assert.equal(lower.status, 409);

    const raised = await call(`/api/batches/${batch._id}`, {
      method: "PATCH",
      token: owner,
      body: { totalKg: 150 },
    });
    assert.equal(raised.status, 200);
    const updated = raised.body as { totalKg: number; availableKg: number };
    assert.equal(updated.totalKg, 150);
    assert.equal(updated.availableKg, 130);

    const closed = await createBatchDoc({ status: "dispatched" });
    assert.equal(
      (
        await call(`/api/batches/${closed._id}`, {
          method: "PATCH",
          token: owner,
          body: { title: "Nope" },
        })
      ).status,
      409,
    );
  });
});

describe("DELETE /api/batches/:id", () => {
  it("deletes unused batches but protects confirmed orders", async () => {
    const owner = await signToken("operator@example.com");
    const unused = await createBatchDoc();
    assert.equal(
      (await call(`/api/batches/${unused._id}`, { method: "DELETE", token: owner })).status,
      200,
    );

    const used = await createBatchDoc();
    await createOrderDoc(used, { status: "confirmed", paymentStatus: "paid" });
    assert.equal(
      (await call(`/api/batches/${used._id}`, { method: "DELETE", token: owner })).status,
      409,
    );
    assert.equal(
      (
        await call(`/api/batches/${used._id}`, {
          method: "DELETE",
          token: await signToken("admin@example.com"),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call(`/api/batches/${used._id}`, {
          method: "DELETE",
          token: await signToken("other@example.com"),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(`/api/batches/${new mongoose.Types.ObjectId()}`, {
          method: "DELETE",
          token: owner,
        })
      ).status,
      404,
    );
  });
});

describe("PATCH /api/batches/:id/status — state machine", () => {
  const move = (id: unknown, status: string, token?: string) =>
    call(`/api/batches/${id}/status`, { method: "PATCH", token, body: { status } });

  it("open -> dispatched cascades confirmed orders", async () => {
    const batch = await createBatchDoc();
    const order = await createOrderDoc(batch, { status: "confirmed", paymentStatus: "paid" });
    const response = await move(batch._id, "dispatched", await signToken("operator@example.com"));
    assert.equal(response.status, 200);
    assert.equal((response.body as { status: string }).status, "dispatched");
    const updated = await Order.findById(order._id);
    assert.equal(updated?.status, "dispatched");
  });

  it("dispatched -> delivered cascades dispatched orders", async () => {
    const batch = await createBatchDoc({ status: "dispatched" });
    const order = await createOrderDoc(batch, { status: "dispatched", paymentStatus: "paid" });
    const response = await move(batch._id, "delivered", await signToken("operator@example.com"));
    assert.equal(response.status, 200);
    assert.equal((await Order.findById(order._id))?.status, "delivered");
  });

  it("open -> cancelled refunds confirmed orders", async () => {
    const batch = await createBatchDoc();
    const order = await createOrderDoc(batch, { status: "confirmed", paymentStatus: "paid" });
    const response = await move(batch._id, "cancelled", await signToken("operator@example.com"));
    assert.equal(response.status, 200);
    const updated = await Order.findById(order._id);
    assert.equal(updated?.status, "cancelled");
    assert.equal(updated?.paymentStatus, "refund_pending");
  });

  it("rejects invalid transitions and final states", async () => {
    const owner = await signToken("operator@example.com");
    const open = await createBatchDoc();
    assert.equal((await move(open._id, "delivered", owner)).status, 409);
    assert.equal((await move(open._id, "open", owner)).status, 409);

    const cancelled = await createBatchDoc({ status: "cancelled" });
    assert.equal((await move(cancelled._id, "open", owner)).status, 409);
    assert.equal((await move(cancelled._id, "dispatched", owner)).status, 409);

    const delivered = await createBatchDoc({ status: "delivered" });
    assert.equal((await move(delivered._id, "dispatched", owner)).status, 409);

    const dispatched = await createBatchDoc({ status: "dispatched" });
    assert.equal((await move(dispatched._id, "cancelled", owner)).status, 409);
    assert.equal(
      (await move(open._id, "dispatched", await signToken("other@example.com"))).status,
      403,
    );
  });
});

describe("GET /api/batches/:id/orders", () => {
  it("allows the owner operator and admin, denies others", async () => {
    const batch = await createBatchDoc();
    const order = await createOrderDoc(batch, { status: "confirmed", paymentStatus: "paid" });

    const owner = await call(`/api/batches/${batch._id}/orders`, {
      token: await signToken("operator@example.com"),
    });
    assert.equal(owner.status, 200);
    const orders = owner.body as unknown as Array<{ tranId: string }>;
    assert.equal(orders.length, 1);
    assert.equal(orders[0].tranId, order.tranId);

    assert.equal(
      (
        await call(`/api/batches/${batch._id}/orders`, {
          token: await signToken("other@example.com"),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(`/api/batches/${batch._id}/orders`, {
          token: await signToken("admin@example.com"),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call(`/api/batches/${batch._id}/orders`, {
          token: await signToken("buyer@example.com"),
        })
      ).status,
      403,
    );
  });
});

describe("GET /api/operator/stats — aggregation", () => {
  it("returns per-batch revenue and kg sold for the verified operator", async () => {
    const batch = await createBatchDoc();
    await createOrderDoc(batch, {
      status: "confirmed",
      paymentStatus: "paid",
      quantityKg: 10,
      totalAmount: 520,
    });
    await createOrderDoc(batch, {
      status: "confirmed",
      paymentStatus: "paid",
      quantityKg: 5,
      totalAmount: 270,
    });

    const response = await call("/api/operator/stats", {
      token: await signToken("operator@example.com"),
    });
    assert.equal(response.status, 200);
    const stats = response.body as unknown as Array<{
      kgSold: number;
      revenue: number;
      orders: number;
    }>;
    const row = stats.find((item) => item.orders === 2);
    assert.ok(row);
    assert.equal(row.kgSold, 15);
    assert.equal(row.revenue, 790);

    assert.equal((await call("/api/operator/stats")).status, 401);
    assert.equal(
      (await call("/api/operator/stats", { token: await signToken("new@example.com") })).status,
      403,
    );
    assert.equal(
      (await call("/api/operator/stats", { token: await signToken("buyer@example.com") })).status,
      403,
    );
  });
});
