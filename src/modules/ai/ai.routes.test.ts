import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type Express } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import mongoose from "mongoose";
import { after, before, describe, it } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server";
import { config } from "../../config/env.js";
import { errorHandler } from "../../middlewares/error.middleware.js";
import {
  createAuthMiddlewares,
  type AuthMiddlewares,
  type AuthUserRecord,
} from "../auth/auth.middleware.js";
import { createTokenVerifier } from "../auth/auth.verifier.js";
import { Batch } from "../batch/batch.model.js";
import { Crop } from "../crop/crop.model.js";
import { createAiController } from "./ai.controller.js";
import { createAiRateLimit } from "./ai.rateLimit.js";
import { createAiRouter } from "./ai.route.js";
import { createAiService } from "./ai.service.js";
import type { GeminiClient, GeminiRequest } from "./gemini.client.js";

const ISSUER = "https://auth.example";
const tag = () => randomUUID().slice(0, 8);
const currentMonth = new Date().toISOString().slice(0, 7);

const users: Record<string, AuthUserRecord> = {
  "buyer@example.com": {
    id: "b1",
    name: "Buyer",
    email: "buyer@example.com",
    role: "user",
    isVerified: false,
  },
  "operator@example.com": {
    id: "o1",
    name: "Operator",
    email: "operator@example.com",
    role: "operator",
    isVerified: true,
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
let scripted: Array<string | Error> = [];
let requests: GeminiRequest[] = [];

const fakeGemini: GeminiClient = {
  async generate(request) {
    requests.push(request);
    const next = scripted.shift();
    if (next === undefined) throw new Error("No scripted Gemini response");
    if (next instanceof Error) throw next;
    return next;
  },
};

const intent = (values: Record<string, unknown> = {}) =>
  JSON.stringify({
    crop: "mango",
    district: "Dhaka",
    quantityKg: 10,
    harvestMonth: currentMonth,
    ...values,
  });

type CallOptions = { token?: string; body?: unknown };
const ask = async (body: unknown, options: CallOptions = {}) => {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const response = await fetch(`${baseUrl}/api/ai/harvest-assistant`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    body: (await response.json().catch(() => null)) as Record<string, unknown> | null,
  };
};

const buyer = () => signToken("buyer@example.com");

const createBatch = async (overrides: Record<string, unknown> = {}) => {
  const crop = await Crop.create({ name: `AI-Crop-${tag()}`, category: "Fruit" });
  return Batch.create({
    cropId: crop._id,
    cropName: "Himsagar Mango",
    category: "Fruit",
    title: "Dhaka early mango harvest",
    description: "Fresh mangoes packed with care",
    image: "https://example.com/batch.jpg",
    district: "Dhaka",
    harvestDate: new Date(Date.now() + 3 * 86400000),
    totalKg: 100,
    availableKg: 50,
    pricePerKg: 60,
    minOrderKg: 5,
    deliveryCharge: 20,
    operatorName: "Operator",
    operatorEmail: "operator@example.com",
    farmName: "Farm",
    status: "open",
    ...overrides,
  });
};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "ai-test-key";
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
      .setProtectedHeader({ alg: "EdDSA", kid: "ai-test-key" })
      .setIssuer(ISSUER)
      .setAudience(ISSUER)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(privateKey);

  const service = createAiService({ gemini: fakeGemini, model: "test-model" });
  const controller = createAiController(service);
  const app: Express = express();
  app.use(express.json());
  app.use(
    "/api/ai",
    createAiRouter(auth, controller, (_req, _res, next) => next()),
  );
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

describe("harvest assistant authorization and validation", () => {
  it("requires an authenticated buyer", async () => {
    const body = { message: "I need 10 kg of mango in Dhaka" };
    assert.equal((await ask(body)).status, 401);
    assert.equal((await ask(body, { token: await signToken("operator@example.com") })).status, 403);
    assert.equal((await ask(body, { token: await signToken("admin@example.com") })).status, 403);
  });

  it("validates and bounds the message", async () => {
    const token = await buyer();
    for (const body of [
      {},
      { message: "hi" },
      { message: "x".repeat(501) },
      { message: "ok", role: "admin" },
    ]) {
      const response = await ask(body, { token });
      assert.equal(response.status, 422);
    }
    scripted = [intent()];
    const valid = await ask({ message: "I need 10 kg of mango in Dhaka this month" }, { token });
    assert.equal(valid.status, 200);
    scripted = [];
  });
});

describe("harvest assistant recommendations", () => {
  it("uses real open batches and never invents data", async () => {
    const match = await createBatch();
    await createBatch({ district: "Rajshahi", title: "Rajshahi early batch" });
    await createBatch({ status: "dispatched", title: "Dispatched mango batch" });
    await createBatch({ availableKg: 2, title: "Small mango batch" });
    await createBatch({
      cropName: "Rice",
      category: "Rice & Grain",
      title: "Dhaka rice batch",
    });

    scripted = [
      intent(),
      JSON.stringify({
        answer: "I found a fresh mango harvest in Dhaka with enough stock for you.",
        rankedIds: [match._id.toString(), "invented-id"],
      }),
    ];
    const response = await ask(
      { message: "I need 10 kg of good mango in Dhaka this month" },
      { token: await buyer() },
    );
    assert.equal(response.status, 200);
    const body = response.body as {
      answer: string;
      intent: { crop: string; district: string; quantityKg: number };
      batches: Array<Record<string, unknown>>;
      meta: { model: string; matched: number };
    };
    assert.equal(body.answer, "I found a fresh mango harvest in Dhaka with enough stock for you.");
    assert.equal(body.intent.crop, "mango");
    assert.equal(body.intent.district, "Dhaka");
    assert.equal(body.intent.quantityKg, 10);
    assert.equal(body.batches.length, 1);
    assert.equal(body.batches[0].id, match._id.toString());
    assert.equal(body.batches[0].link, `/batches/${match._id}`);
    assert.equal(body.batches[0].pricePerKg, 60);
    assert.equal(body.batches[0].availableKg, 50);
    assert.equal(body.batches[0].district, "Dhaka");
    assert.equal(body.meta.model, "test-model");
    assert.equal(body.meta.matched, 1);

    const prompt = requests[requests.length - 1].prompt;
    assert.ok(prompt.includes(match._id.toString()));
    assert.ok(prompt.includes("60"));
    requests = [];
  });

  it("returns a friendly empty result when nothing matches", async () => {
    requests = [];
    scripted = [intent({ crop: "jackfruit" })];
    const response = await ask(
      { message: "Do you have jackfruit in Sylhet?" },
      { token: await buyer() },
    );
    assert.equal(response.status, 200);
    const body = response.body as { batches: unknown[]; answer: string; meta: { matched: number } };
    assert.deepEqual(body.batches, []);
    assert.equal(body.meta.matched, 0);
    assert.match(body.answer, /couldn't find any open batches/i);
    assert.equal(requests.length, 1); // no second Gemini call
    requests = [];
  });
});

describe("missing configuration", () => {
  it("returns a friendly error when GEMINI_API_KEY is absent", async () => {
    const original = config.gemini.apiKey;
    config.gemini.apiKey = undefined;
    try {
      const service = createAiService();
      await assert.rejects(
        () => service.harvestAssistant("I need mangoes in Dhaka"),
        (error: { statusCode?: number; message?: string }) =>
          error.statusCode === 503 && /not configured/i.test(error.message ?? ""),
      );
    } finally {
      config.gemini.apiKey = original;
    }
  });
});

describe("Gemini failure handling", () => {
  const message = "I need 10 kg of mango in Dhaka this month";

  it("maps free-tier rate limits to 503", async () => {
    const quotaError = Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 });
    scripted = [quotaError];
    const response = await ask({ message }, { token: await buyer() });
    assert.equal(response.status, 503);
    assert.equal((response.body as { code: string }).code, "AI_ERROR");
    requests = [];
  });

  it("maps generic SDK failures to 502 without leaking keys", async () => {
    scripted = [new Error("GEMINI_API_KEY=super-secret should never appear")];
    const response = await ask({ message }, { token: await buyer() });
    assert.equal(response.status, 502);
    assert.equal(JSON.stringify(response.body).includes("super-secret"), false);
    requests = [];
  });

  it("rejects unreadable or invalid Gemini output", async () => {
    scripted = ["not json"];
    assert.equal((await ask({ message }, { token: await buyer() })).status, 502);

    scripted = [intent(), "not json"];
    assert.equal((await ask({ message }, { token: await buyer() })).status, 502);

    scripted = [intent(), JSON.stringify({ rankedIds: [] })];
    assert.equal((await ask({ message }, { token: await buyer() })).status, 502);
    requests = [];
  });
});

describe("Gemini provider resilience", () => {
  const prompt = "I need 10 kg of mango in Dhaka";

  it("falls back to database-grounded batches when ranking is throttled", async () => {
    const batch = await createBatch({ title: "Throttled-ranking mango batch" });
    const quotaError = Object.assign(new Error("429 RESOURCE_EXHAUSTED"), { status: 429 });
    scripted = [intent(), quotaError];
    const response = await ask({ message: prompt }, { token: await buyer() });
    assert.equal(response.status, 200);
    const body = response.body as { answer: string; batches: Array<{ id: string }> };
    assert.ok(body.answer.includes("Throttled-ranking mango batch"));
    assert.ok(body.batches.some((item) => item.id === batch._id.toString()));
    scripted = [];
  });

  it("returns 504 when Gemini times out on intent extraction", async () => {
    const timeoutError = Object.assign(new Error("Gemini request timed out"), {
      name: "GeminiTimeoutError",
      status: 504,
    });
    scripted = [timeoutError];
    const response = await ask({ message: prompt }, { token: await buyer() });
    assert.equal(response.status, 504);
    assert.equal(response.body?.code, "AI_ERROR");
    scripted = [];
  });
});

describe("AI rate limiting", () => {
  it("limits repeated requests per buyer", async () => {
    let time = 100000;
    const auth: AuthMiddlewares = createAuthMiddlewares({
      verifier: async () => ({ sub: "b1", email: "buyer@example.com" }),
      findUserByEmail: async (email) => users[email] ?? null,
    });
    const controller = createAiController(createAiService({ gemini: fakeGemini }));
    const app = express();
    app.use(express.json());
    app.use(
      "/api/ai",
      createAiRouter(
        auth,
        controller,
        createAiRateLimit({ max: 1, windowMs: 60000, now: () => time }),
      ),
    );
    app.use(errorHandler);
    const local = createServer(app);
    await new Promise<void>((resolve) => local.listen(0, "127.0.0.1", () => resolve()));
    const port = (local.address() as AddressInfo).port;
    const token = await buyer();
    const body = JSON.stringify({ message: "I need mango in Dhaka" });

    try {
      const recommendation = JSON.stringify({ answer: "Here is a batch.", rankedIds: [] });
      scripted = [intent(), recommendation];
      const first = await fetch(`http://127.0.0.1:${port}/api/ai/harvest-assistant`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
        body,
      });
      const second = await fetch(`http://127.0.0.1:${port}/api/ai/harvest-assistant`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
        body,
      });
      assert.equal(first.status, 200);
      assert.equal(second.status, 503);
      assert.equal(((await second.json()) as { code: string }).code, "AI_ERROR");

      time += 61000;
      scripted = [intent(), recommendation];
      const afterWindow = await fetch(`http://127.0.0.1:${port}/api/ai/harvest-assistant`, {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
        body,
      });
      assert.equal(afterWindow.status, 200);
    } finally {
      await new Promise<void>((resolve) => local.close(() => resolve()));
      requests = [];
      scripted = [];
    }
  });
});
