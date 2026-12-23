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
import { createBatchRouter } from "../batch/batch.route.js";
import { Batch } from "../batch/batch.model.js";
import { Crop } from "./crop.model.js";
import { createCropRouter } from "./crop.route.js";

const ISSUER = "https://auth.example";
const tag = () => randomUUID().slice(0, 8);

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
    name: "Operator",
    email: "operator@example.com",
    role: "operator",
    isVerified: true,
    farmName: "Test Farm",
  },
};

let mongod: MongoMemoryServer;
let server: Server;
let baseUrl: string;
let signToken: (email: string) => Promise<string>;
let auth: AuthMiddlewares;

const request = async (path: string, options: RequestInit = {}) => {
  const response = await fetch(`${baseUrl}${path}`, options);
  const body = await response.json().catch(() => null);
  return { status: response.status, body } as {
    status: number;
    body: Record<string, unknown> | null;
  };
};

const as = (token: string): RequestInit => ({
  headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
});
const json = (data: unknown, token?: string): RequestInit => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(data),
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
    crv: "Ed25519",
  });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "crop-test-key";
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
  auth = createAuthMiddlewares({
    verifier,
    findUserByEmail: async (email) => users[email] ?? null,
  });
  signToken = async (email) =>
    new SignJWT({ email, sub: users[email]?.id ?? email })
      .setProtectedHeader({ alg: "EdDSA", kid: "crop-test-key" })
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

  const app: Express = express();
  app.use(express.json());
  app.use("/api/crops", createCropRouter(auth));
  app.use("/api/batches", createBatchRouter(auth));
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

describe("GET /api/crops", () => {
  it("shows only active crops to anonymous visitors", async () => {
    await Crop.create({ name: `Active-${tag()}`, category: "Fruit" });
    const inactive = await Crop.create({
      name: `Inactive-${tag()}`,
      category: "Vegetable",
      isActive: false,
    });

    const response = await request("/api/crops");
    assert.equal(response.status, 200);
    const crops = response.body as unknown as Array<{ name: string; isActive: boolean }>;
    assert.ok(crops.every((crop) => crop.isActive));
    assert.equal(
      crops.some((crop) => crop.name === inactive.name),
      false,
    );
  });

  it("filters by category", async () => {
    const name = `Spice-${tag()}`;
    await Crop.create({ name, category: "Spice" });
    const response = await request("/api/crops?category=Spice");
    assert.equal(response.status, 200);
    const crops = response.body as unknown as Array<{ name: string }>;
    assert.ok(crops.every((crop) => crop.name.startsWith("Spice-")));
  });

  it("lets admins see inactive crops and filter on isActive", async () => {
    const token = await signToken("admin@example.com");
    const all = await request("/api/crops", as(token));
    assert.equal(all.status, 200);
    const allCrops = all.body as unknown as Array<{ isActive: boolean }>;
    assert.ok(allCrops.some((crop) => crop.isActive === false));

    const inactive = await request("/api/crops?isActive=false", as(token));
    assert.equal(inactive.status, 200);
    const inactiveCrops = inactive.body as unknown as Array<{ isActive: boolean }>;
    assert.ok(inactiveCrops.length > 0);
    assert.ok(inactiveCrops.every((crop) => crop.isActive === false));
  });

  it("rejects invalid query params with 422", async () => {
    const response = await request("/api/crops?category=Meat");
    assert.equal(response.status, 422);
    assert.equal((response.body as { code: string }).code, "VALIDATION_ERROR");
  });
});

describe("GET /api/crops/:id", () => {
  it("hides inactive crops from the public but not from admins", async () => {
    const crop = await Crop.create({
      name: `Hidden-${tag()}`,
      category: "Fish",
      isActive: false,
    });
    const publicResponse = await request(`/api/crops/${crop._id}`);
    assert.equal(publicResponse.status, 404);

    const adminResponse = await request(
      `/api/crops/${crop._id}`,
      as(await signToken("admin@example.com")),
    );
    assert.equal(adminResponse.status, 200);
    assert.equal((adminResponse.body as { name: string }).name, crop.name);
  });

  it("returns 404 for a missing crop and 400 for a malformed id", async () => {
    assert.equal((await request(`/api/crops/${new mongoose.Types.ObjectId()}`)).status, 404);
    assert.equal((await request("/api/crops/not-an-id")).status, 400);
  });
});

describe("POST /api/crops", () => {
  const validCrop = () => ({
    name: `Created-${tag()}`,
    category: "Fruit",
    image: "https://example.com/crop.jpg",
    season: "May to July",
    description: "Sweet mango",
  });

  it("requires authentication and the admin role", async () => {
    assert.equal((await request("/api/crops", json(validCrop()))).status, 401);
    assert.equal(
      (await request("/api/crops", json(validCrop(), await signToken("buyer@example.com")))).status,
      403,
    );
  });

  it("creates a crop for an admin with 201", async () => {
    const response = await request(
      "/api/crops",
      json(validCrop(), await signToken("admin@example.com")),
    );
    assert.equal(response.status, 201);
    assert.equal((response.body as { isActive: boolean }).isActive, true);
  });

  it("rejects duplicate names with 409", async () => {
    const crop = validCrop();
    const token = await signToken("admin@example.com");
    assert.equal((await request("/api/crops", json(crop, token))).status, 201);
    const duplicate = await request("/api/crops", json(crop, token));
    assert.equal(duplicate.status, 409);
    assert.equal((duplicate.body as { code: string }).code, "CONFLICT");
  });

  it("validates category, image, required fields and unknown keys", async () => {
    const token = await signToken("admin@example.com");
    const cases = [
      { name: "X", category: "Meat" },
      { name: "X", category: "Fruit", image: "not-a-url" },
      { category: "Fruit" },
      { name: "X", category: "Fruit", role: "admin" },
    ];
    for (const body of cases) {
      const response = await request("/api/crops", json(body, token));
      assert.equal(response.status, 422);
      assert.equal((response.body as { code: string }).code, "VALIDATION_ERROR");
    }
  });
});

describe("PATCH /api/crops/:id", () => {
  it("lets an admin edit and deactivate a crop", async () => {
    const crop = await Crop.create({ name: `Edit-${tag()}`, category: "Fruit" });
    const response = await fetch(`${baseUrl}/api/crops/${crop._id}`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${await signToken("admin@example.com")}`,
      },
      body: JSON.stringify({ isActive: false, season: "June" }),
    });
    assert.equal(response.status, 200);
    const updated = (await response.json()) as { isActive: boolean; season: string };
    assert.equal(updated.isActive, false);
    assert.equal(updated.season, "June");
  });

  it("enforces permissions and validation", async () => {
    const crop = await Crop.create({ name: `Patch-${tag()}`, category: "Fruit" });
    const patch = (body: unknown, token?: string): RequestInit => {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      return { method: "PATCH", headers, body: JSON.stringify(body) };
    };

    assert.equal(
      (await fetch(`${baseUrl}/api/crops/${crop._id}`, patch({ name: "A" }))).status,
      401,
    );
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/crops/${crop._id}`,
          patch({ name: "A" }, await signToken("buyer@example.com")),
        )
      ).status,
      403,
    );
    const invalid = await fetch(
      `${baseUrl}/api/crops/${crop._id}`,
      patch({ category: "Meat" }, await signToken("admin@example.com")),
    );
    assert.equal(invalid.status, 422);
    const missing = await fetch(
      `${baseUrl}/api/crops/${new mongoose.Types.ObjectId()}`,
      patch({ name: "A" }, await signToken("admin@example.com")),
    );
    assert.equal(missing.status, 404);
  });
});

describe("DELETE /api/crops/:id", () => {
  it("deletes an unused crop for an admin", async () => {
    const crop = await Crop.create({ name: `Unused-${tag()}`, category: "Fruit" });
    const response = await fetch(`${baseUrl}/api/crops/${crop._id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${await signToken("admin@example.com")}` },
    });
    assert.equal(response.status, 200);
    assert.equal(await Crop.findById(crop._id), null);
  });

  it("refuses to delete a crop used by a batch", async () => {
    const crop = await Crop.create({ name: `Used-${tag()}`, category: "Fruit" });
    await Batch.create({
      cropId: crop._id,
      cropName: crop.name,
      category: crop.category,
      title: "Harvest",
      district: "Dhaka",
      harvestDate: new Date("2026-08-01T00:00:00.000Z"),
      totalKg: 100,
      pricePerKg: 10,
      minOrderKg: 1,
      deliveryCharge: 0,
      operatorName: "Operator",
      operatorEmail: "operator@example.com",
      farmName: "Test Farm",
    });

    const response = await fetch(`${baseUrl}/api/crops/${crop._id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${await signToken("admin@example.com")}` },
    });
    assert.equal(response.status, 409);
    const error = (await response.json()) as { code: string };
    assert.equal(error.code, "CONFLICT");
  });

  it("enforces permissions and handles missing crops", async () => {
    const crop = await Crop.create({ name: `Delete-${tag()}`, category: "Fruit" });
    const remove = (token?: string): RequestInit => ({
      method: "DELETE",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });

    assert.equal((await fetch(`${baseUrl}/api/crops/${crop._id}`, remove())).status, 401);
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/crops/${crop._id}`,
          remove(await signToken("buyer@example.com")),
        )
      ).status,
      403,
    );
    const missing = await fetch(
      `${baseUrl}/api/crops/${new mongoose.Types.ObjectId()}`,
      remove(await signToken("admin@example.com")),
    );
    assert.equal(missing.status, 404);
  });

  it("blocks new batches for inactive crops", async () => {
    const crop = await Crop.create({
      name: `Blocked-${tag()}`,
      category: "Fruit",
      isActive: false,
    });
    const response = await request(
      "/api/batches",
      json(
        {
          cropId: crop._id.toString(),
          title: "Should fail",
          description: "This crop is inactive",
          image: "https://example.com/crop.jpg",
          district: "Dhaka",
          harvestDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          totalKg: 50,
          pricePerKg: 10,
          minOrderKg: 1,
        },
        await signToken("operator@example.com"),
      ),
    );
    assert.equal(response.status, 409);
  });
});
