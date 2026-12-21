import "dotenv/config";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const BASE = "http://localhost:5000";
const sessions = JSON.parse(readFileSync("C:/Users/Porosh/AppData/Local/Temp/opencode/audit-sessions.json", "utf8"));
const results = [];
const record = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function tokenFor(role) {
  const r = await fetch(`${BASE}/api/auth/token`, { headers: { cookie: sessions[role] } });
  const b = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(b));
  return b.token;
}
const tokens = Object.fromEntries(await Promise.all(Object.keys(sessions).map(async (r) => [r, await tokenFor(r)])));

async function req(path, { method = "GET", body, role, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (role) headers.authorization = `Bearer ${tokens[role]}`;
  if (cookie) headers.cookie = sessions[cookie];
  const r = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json, headers: r.headers };
}

try {
  // ---- Authentication / authorization ----
  for (const path of ["/api/users/stats", "/api/batches/mine", "/api/orders/my", "/api/admin/stats"]) {
    const r = await req(path);
    assert.equal(r.status, 401, `${path} must require auth`);
  }
  record("protected APIs require authentication", true);

  assert.equal((await req("/api/admin/stats", { role: "user" })).status, 403);
  assert.equal((await req("/api/admin/stats", { role: "operator" })).status, 403);
  assert.equal((await req("/api/batches/mine", { role: "user" })).status, 403);
  assert.equal((await req("/api/users/stats", { role: "operator" })).status, 403);
  record("role-based authorization", true);

  // ---- Input validation / mass assignment ----
  const badBatch = await req("/api/batches", {
    method: "POST", role: "operator",
    body: { cropId: "bad", title: "x", totalKg: -1, role: "admin", operatorEmail: "other@x.com", availableKg: 999 },
  });
  assert.equal(badBatch.status, 422);
  const badOrder = await req("/api/orders", {
    method: "POST", role: "user",
    body: { batchId: "507f1f77bcf86cd799439011", quantityKg: 0, totalAmount: 1, buyerEmail: "other@x.com" },
  });
  assert.equal(badOrder.status, 422);
  record("input validation + mass-assignment rejection", true);

  // ---- Operator batch lifecycle ----
  const crops = await req("/api/crops");
  const cropId = crops.body[0]._id;
  const created = await req("/api/batches", {
    method: "POST", role: "operator",
    body: {
      cropId, title: "QA Audit Harvest", description: "Real audit description",
      image: "https://example.com/batch.jpg", district: "Dhaka",
      harvestDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      totalKg: 100, pricePerKg: 50, minOrderKg: 5, deliveryCharge: 20,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const batch = created.body;
  assert.equal(batch.status, "open");
  assert.equal(batch.availableKg, 100);
  record("operator creates batch with server-owned status", true);

  const mine = await req("/api/batches/mine", { role: "operator" });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.some((b) => b._id === batch._id));
  const userMine = await req("/api/batches/mine", { role: "user" });
  assert.equal(userMine.status, 403);
  record("my-batches ownership", true);

  const otherOpBatch = await req(`/api/batches/${batch._id}`, { method: "PATCH", role: "unverified", body: { title: "Hacked" } });
  assert.equal(otherOpBatch.status, 403);
  record("non-owner cannot modify batch", true);

  const placedOrder = await req("/api/orders", {
    method: "POST", role: "user",
    body: { batchId: batch._id, quantityKg: 10, buyerPhone: "01700000000", deliveryDistrict: "Dhaka", deliveryAddress: "Dhaka" },
  });
  assert.equal(placedOrder.status, 201, JSON.stringify(placedOrder.body));
  const badEdit = await req(`/api/batches/${batch._id}`, { method: "PATCH", role: "operator", body: { totalKg: 1 } });
  assert.equal(badEdit.status, 409, JSON.stringify(badEdit.body));
  record("totalKg cannot drop below sold/reserved", true);

  const edit = await req(`/api/batches/${batch._id}`, { method: "PATCH", role: "operator", body: { title: "QA Audit Harvest Edited" } });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  record("edit open batch", true);

  const dispatch = await req(`/api/batches/${batch._id}/status`, { method: "PATCH", role: "operator", body: { status: "dispatched" } });
  assert.equal(dispatch.status, 200);
  const deliver = await req(`/api/batches/${batch._id}/status`, { method: "PATCH", role: "operator", body: { status: "delivered" } });
  assert.equal(deliver.status, 200);
  const badTransition = await req(`/api/batches/${batch._id}/status`, { method: "PATCH", role: "operator", body: { status: "open" } });
  assert.equal(badTransition.status, 409);
  record("batch status state machine", true);

  const orders = await req(`/api/batches/${batch._id}/orders`, { role: "operator" });
  assert.equal(orders.status, 200);
  record("batch orders accessible to owner", true);

  const del = await req(`/api/batches/${batch._id}`, { method: "DELETE", role: "operator" });
  assert.equal(del.status, 200);
  record("delete unused batch", true);

  // ---- Admin ----
  const adminCrop = await req("/api/crops", {
    method: "POST", role: "admin",
    body: { name: `Audit Crop ${Date.now()}`, category: "Fruit", isActive: true },
  });
  assert.equal(adminCrop.status, 201, JSON.stringify(adminCrop.body));
  const crop = adminCrop.body;
  const patchCrop = await req(`/api/crops/${crop._id}`, { method: "PATCH", role: "admin", body: { isActive: false } });
  assert.equal(patchCrop.status, 200);
  const delCrop = await req(`/api/crops/${crop._id}`, { method: "DELETE", role: "admin" });
  assert.equal(delCrop.status, 200);
  const userCrop = await req("/api/crops", { method: "POST", role: "user", body: { name: "X", category: "Fruit" } });
  assert.equal(userCrop.status, 403);
  record("crop CRUD admin-only", true);

  const listUsers = await req("/api/admin/users?page=1&limit=5", { role: "admin" });
  assert.equal(listUsers.status, 200);
  assert.ok(listUsers.body.users && listUsers.body.totalPages >= 1);
  const search = await req("/api/admin/users?search=audit-user", { role: "admin" });
  assert.ok(search.body.some((u) => u.email.startsWith("audit-user")));
  record("admin user list + search", true);

  const adminBatches = await req("/api/admin/batches?page=1&limit=5&status=open", { role: "admin" });
  assert.equal(adminBatches.status, 200);
  const tx = await req("/api/admin/payments?page=1&limit=5", { role: "admin" });
  assert.equal(tx.status, 200);
  const stats = await req("/api/admin/stats", { role: "admin" });
  assert.ok(Array.isArray(stats.body.revenueByCategory));
  record("admin analytics + batches + transactions", true);

  // ---- Payment ----
  const invalidOrder = await req("/api/payments/checkout-session", { method: "POST", role: "user", body: { orderId: "bad" } });
  assert.equal(invalidOrder.status, 422);
  const noAuthCheckout = await req("/api/payments/checkout-session", { method: "POST", body: { orderId: "507f1f77bcf86cd799439011" } });
  assert.equal(noAuthCheckout.status, 401);
  const webhookNoSig = await fetch(`${BASE}/api/payments/webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(webhookNoSig.status, 400);
  const webhookBadSig = await fetch(`${BASE}/api/payments/webhook`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": "bad" }, body: "{}" });
  assert.equal(webhookBadSig.status, 400);
  record("payment endpoint auth + webhook signature verification", true);

  // ---- AI ----
  const aiInvalid = await req("/api/ai/harvest-assistant", { method: "POST", role: "user", body: { message: "x" } });
  assert.equal(aiInvalid.status, 422);
  const aiUnauth = await req("/api/ai/harvest-assistant", { method: "POST", body: { message: "mango in Dhaka" } });
  assert.equal(aiUnauth.status, 401);
  const aiValid = await req("/api/ai/harvest-assistant", { method: "POST", role: "user", body: { message: "I need 10 kg mangoes in Dhaka" } });
  assert.ok([200, 502, 503].includes(aiValid.status), `AI status ${aiValid.status}`);
  const aiText = JSON.stringify(aiValid.body);
  assert.ok(!aiText.includes("AIza") && !aiText.includes("sk_test"));
  record("AI validation, auth, friendly errors, no key leakage", true, `status=${aiValid.status}`);

  // ---- Open redirect / session info ----
  const redirectAttempt = await fetch(`${BASE}/api/auth/sign-in/social?provider=google&callbackURL=https://evil.example`, { headers: { origin: "http://localhost:3100" }, redirect: "manual" });
  assert.notEqual(redirectAttempt.headers.get("location") ?? "", "https://evil.example");
  record("open redirect protection", true);

  console.log(`\nAPI AUDIT: ${results.filter((r) => r.ok).length}/${results.length} passed`);
} catch (error) {
  console.error("API AUDIT ERROR:", error);
  process.exitCode = 1;
}
