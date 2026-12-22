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
import { Batch } from "../batch/batch.model.js";
import { Crop } from "../crop/crop.model.js";
import { Payment } from "../payment/payment.model.js";
import { User } from "../user/user.model.js";
import { createAdminRouter } from "./admin.route.js";

const ISSUER = "https://auth.example";
const tag = () => randomUUID().slice(0, 8);

const users: Record<string, AuthUserRecord> = {
  "admin@example.com": {
    id: "a1",
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
    isVerified: false,
  },
  "buyer@example.com": {
    id: "b1",
    name: "Buyer",
    email: "buyer@example.com",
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
  "pending@example.com": {
    id: "o2",
    name: "Pending Operator",
    email: "pending@example.com",
    role: "operator",
    isVerified: false,
    farmName: "Farm Two",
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

const admin = () => signToken("admin@example.com");

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "admin-test-key";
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
      .setProtectedHeader({ alg: "EdDSA", kid: "admin-test-key" })
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

  // Simulate Better Auth's extra private fields in the shared user collection.
  for (const user of Object.values(users)) {
    await User.create({
      name: user.name,
      email: user.email,
      role: user.role,
      isVerified: user.isVerified,
      farmName: user.farmName,
      district: "Dhaka",
    });
    await User.collection.updateOne(
      { email: user.email },
      {
        $set: {
          passwordHash: `hash-${tag()}`,
          sessionToken: `session-${tag()}`,
          accessToken: `token-${tag()}`,
          verify_key: "secret",
        },
      },
    );
  }

  const crop = await Crop.create({ name: `Admin-Crop-${tag()}`, category: "Fruit" });
  for (const [status, availableKg] of [
    ["open", 70],
    ["open", 100],
    ["dispatched", 40],
  ] as const) {
    await Batch.create({
      cropId: crop._id,
      cropName: crop.name,
      category: crop.category,
      title: `Batch-${tag()}-${status}`,
      description: "Fresh mangoes packed with care",
      image: "https://example.com/batch.jpg",
      district: "Rajshahi",
      harvestDate: new Date(Date.now() + 20 * 86400000),
      totalKg: 100,
      availableKg,
      pricePerKg: 50,
      minOrderKg: 5,
      deliveryCharge: 20,
      operatorName: "Operator One",
      operatorEmail: "operator@example.com",
      farmName: "Farm One",
      status,
    });
  }

  const paymentBatch = await Batch.findOne();
  assert.ok(paymentBatch);
  for (const [status, amount] of [
    ["VALID", 100],
    ["VALID", 200],
    ["FAILED", 50],
    ["CANCELLED", 20],
  ] as const) {
    await Payment.create({
      orderId: new mongoose.Types.ObjectId(),
      batchId: paymentBatch._id,
      tranId: `KH-${tag()}`,
      amount,
      status,
      currency: "bdt",
      buyerEmail: "buyer@example.com",
      operatorEmail: "operator@example.com",
      cropName: crop.name,
    });
  }

  const app: Express = express();
  app.use(express.json());
  app.use("/api/admin", createAdminRouter(auth));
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

describe("admin authorization", () => {
  const paths = [
    "/api/admin/users",
    "/api/admin/batches",
    "/api/admin/payments",
    "/api/admin/stats",
  ];

  it("rejects unauthenticated requests with 401", async () => {
    for (const path of paths) {
      assert.equal((await call(path)).status, 401);
    }
  });

  it("rejects non-admin roles with 403", async () => {
    for (const email of ["buyer@example.com", "operator@example.com"]) {
      const token = await signToken(email);
      for (const path of paths) {
        assert.equal((await call(path, { token })).status, 403);
      }
    }
  });
});

describe("admin user management", () => {
  it("lists users without private auth fields", async () => {
    const response = await call("/api/admin/users", { token: await admin() });
    assert.equal(response.status, 200);
    const list = response.body as unknown as Array<Record<string, unknown>>;
    assert.equal(list.length, 4);
    for (const user of list) {
      for (const secret of ["passwordHash", "sessionToken", "accessToken", "verify_key", "__v"]) {
        assert.equal(user[secret], undefined);
      }
      assert.ok(user.email);
      assert.ok(user.role);
      assert.ok("isVerified" in user);
      assert.equal(typeof user.id, "string");
      assert.equal(user.id, String(user._id));
    }
  });

  it("returns a usable id in paginated user lists for verify actions", async () => {
    const response = await call("/api/admin/users?page=1&limit=9", { token: await admin() });
    assert.equal(response.status, 200);
    const body = response.body as unknown as { users: Array<{ id: string; _id: string }> };
    assert.equal(body.users.length, 4);
    for (const row of body.users) assert.equal(row.id, String(row._id));
  });

  it("filters by role and verification status", async () => {
    const operators = await call("/api/admin/users?role=operator", { token: await admin() });
    assert.equal((operators.body as unknown as unknown[]).length, 2);

    const waiting = await call("/api/admin/users?role=operator&isVerified=false", {
      token: await admin(),
    });
    const waitingList = waiting.body as unknown as Array<{ email: string }>;
    assert.equal(waitingList.length, 1);
    assert.equal(waitingList[0].email, "pending@example.com");

    assert.equal(
      (await call("/api/admin/users?role=manager", { token: await admin() })).status,
      422,
    );
  });

  it("verifies and unverifies operators only", async () => {
    const token = await admin();
    const pending = await User.findOne({ email: "pending@example.com" });

    const verified = await call(`/api/admin/users/${pending?._id}/verify`, {
      method: "PATCH",
      token,
      body: { isVerified: true },
    });
    assert.equal(verified.status, 200);
    assert.equal((verified.body as { isVerified: boolean }).isVerified, true);

    const unverified = await call(`/api/admin/users/${pending?._id}/verify`, {
      method: "PATCH",
      token,
      body: { isVerified: false },
    });
    assert.equal(unverified.status, 200);
    assert.equal((unverified.body as { isVerified: boolean }).isVerified, false);

    const buyer = await User.findOne({ email: "buyer@example.com" });
    assert.equal(
      (
        await call(`/api/admin/users/${buyer?._id}/verify`, {
          method: "PATCH",
          token,
          body: { isVerified: true },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("/api/admin/users/not-an-id/verify", {
          method: "PATCH",
          token,
          body: { isVerified: true },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call(`/api/admin/users/${pending?._id}/verify`, {
          method: "PATCH",
          body: { isVerified: true },
        })
      ).status,
      401,
    );
  });
});

describe("admin batch and payment views", () => {
  it("shows operator, crop and sold/total quantity", async () => {
    const response = await call("/api/admin/batches", { token: await admin() });
    assert.equal(response.status, 200);
    const batches = response.body as unknown as Array<{
      status: string;
      operator: string;
      crop: string;
      soldKg: number;
      totalKg: number;
    }>;
    assert.equal(batches.length, 3);
    const sold = batches.find((batch) => batch.soldKg === 30);
    assert.ok(sold);
    assert.equal(sold.totalKg, 100);
    assert.equal(sold.operator, "Operator One");
    assert.ok(sold.crop.startsWith("Admin-Crop"));

    const filtered = await call("/api/admin/batches?status=dispatched", { token: await admin() });
    const filteredList = filtered.body as unknown as Array<{ status: string }>;
    assert.equal(filteredList.length, 1);
    assert.equal(filteredList[0].status, "dispatched");
  });

  it("shows transaction fields and filters by payment status", async () => {
    const response = await call("/api/admin/payments", { token: await admin() });
    assert.equal(response.status, 200);
    const payments = response.body as unknown as Array<Record<string, unknown>>;
    assert.equal(payments.length, 4);
    for (const payment of payments) {
      for (const key of [
        "tranId",
        "buyerEmail",
        "operatorEmail",
        "cropName",
        "amount",
        "provider",
        "createdAt",
      ]) {
        assert.ok(key in payment, `missing ${key}`);
      }
    }

    const failed = await call("/api/admin/payments?status=FAILED", { token: await admin() });
    const failedList = failed.body as unknown as Array<{ status: string }>;
    assert.equal(failedList.length, 1);
    assert.equal(failedList[0].status, "FAILED");
    assert.equal(
      (await call("/api/admin/payments?status=UNKNOWN", { token: await admin() })).status,
      422,
    );
  });
});

describe("admin statistics", () => {
  it("aggregates counts, VALID-only revenue and one chart dataset", async () => {
    const response = await call("/api/admin/stats", { token: await admin() });
    assert.equal(response.status, 200);
    const stats = response.body as {
      totalUsers: number;
      totalOperators: number;
      waitingForVerification: number;
      totalBatches: number;
      totalValidRevenue: number;
      chart: Array<{ label: string; revenue: number }>;
    };

    assert.equal(stats.totalUsers, 4);
    assert.equal(stats.totalOperators, 2);
    assert.equal(stats.waitingForVerification, 1);
    assert.equal(stats.totalBatches, 3);
    assert.equal(stats.totalValidRevenue, 300); // only VALID: 100 + 200
    assert.ok(Array.isArray(stats.chart));
    assert.equal(
      stats.chart.reduce((sum, point) => sum + point.revenue, 0),
      300,
    );
    const currentMonth = new Date().toISOString().slice(0, 7);
    assert.ok(stats.chart.some((point) => point.label === currentMonth));
  });

  it("uses existing admin indexes", async () => {
    await Promise.all([User.init(), Payment.init()]);
    const userIndexes = await User.collection.indexes();
    assert.ok(userIndexes.some((index) => index.name === "role_1_isVerified_1"));
    const paymentIndexes = await Payment.collection.indexes();
    assert.ok(paymentIndexes.some((index) => index.name === "status_1_createdAt_-1"));
  });
});
