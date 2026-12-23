import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import "./test-env.js";
import app from "./app.js";
import { config } from "./config/env.js";

let server: Server;
let baseUrl: string;

before(async () => {
  await new Promise<void>((resolve) => {
    server = createServer(app).listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

describe("app (HTTP level)", () => {
  it("answers both health-check paths", async () => {
    for (const path of ["/health", "/api/health"]) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: "ok" });
    }
  });

  it("sets Helmet security headers", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.ok(response.headers.get("x-dns-prefetch-control"));
  });

  it("allows configured origins and rejects unknown ones", async () => {
    const allowedOrigin = config.corsOrigins[0] ?? "http://localhost:3000";
    const allowed = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: allowedOrigin },
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), allowedOrigin);

    const blocked = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: "https://evil.example" },
    });
    assert.equal(blocked.status, 403);
    const body = (await blocked.json()) as { code: string };
    assert.equal(body.code, "FORBIDDEN");
  });

  it("returns the uniform 404 payload", async () => {
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      message: "Route not found",
      code: "NOT_FOUND",
      details: { method: "GET", path: "/api/does-not-exist" },
    });
  });

  it("rejects unauthenticated access to protected routes with 401", async () => {
    const requests = [
      fetch(`${baseUrl}/api/users/me`),
      fetch(`${baseUrl}/api/orders`),
      fetch(`${baseUrl}/api/payments`),
      fetch(`${baseUrl}/api/batches/mine`),
      fetch(`${baseUrl}/api/crops`, { method: "POST" }),
    ];
    for (const response of await Promise.all(requests)) {
      assert.equal(response.status, 401);
      const body = (await response.json()) as { code: string };
      assert.equal(body.code, "UNAUTHORIZED");
    }
  });

  it("maps malformed JSON to 400 instead of 500", async () => {
    const response = await fetch(`${baseUrl}/api/crops`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json",
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { code: string };
    assert.equal(body.code, "BAD_REQUEST");
  });
});
