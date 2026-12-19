import "dotenv/config";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";

const BASE = "http://localhost:5000";
const ORIGIN = "http://localhost:3100";
const DB_NAME = "krishihaat-audit-1797679665";
const stamp = Date.now();
const results = [];
const record = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

async function req(path, { method = "GET", body, cookie, token } = {}) {
  const headers = { origin: ORIGIN, accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return {
    status: response.status,
    body: json,
    cookies: response.headers.getSetCookie?.() ?? [],
  };
}
const cookieOf = (response) => response.cookies.map((c) => c.split(";")[0]).join("; ");
const errorMessage = (response) =>
  response.body?.error?.message ?? response.body?.message ?? JSON.stringify(response.body).slice(0, 120);

const signupBody = (email, role = "user", password = "PassWord1", extra = {}) => ({
  name: "QA Person",
  email,
  password,
  phone: "01700000001",
  district: "Dhaka",
  role,
  ...extra,
});

try {
  // 1. Register as user.
  const userEmail = `qa-user-${stamp}@example.com`;
  const r1 = await req("/api/auth/sign-up/email", { method: "POST", body: signupBody(userEmail) });
  assert.equal(r1.status, 200, errorMessage(r1));
  assert.equal(r1.body.user.role, "user");
  assert.equal(r1.body.user.isVerified, false);
  const userCookie = cookieOf(r1);
  assert.match(userCookie, /session_token/);
  record("1 Register as user", true);

  // 2. Register as operator.
  const opEmail = `qa-op-${stamp}@example.com`;
  const r2 = await req("/api/auth/sign-up/email", {
    method: "POST", body: signupBody(opEmail, "operator", "PassWord1", { farmName: "QA Growers" }),
  });
  assert.equal(r2.status, 200, errorMessage(r2));
  assert.equal(r2.body.user.role, "operator");
  assert.equal(r2.body.user.farmName, "QA Growers");
  assert.equal(r2.body.user.isVerified, false);
  const opCookie = cookieOf(r2);
  const opId = r2.body.user.id;
  record("2 Register as operator", true);

  // 3. Operator registration without farm name → downgraded to user.
  const r3 = await req("/api/auth/sign-up/email", {
    method: "POST", body: signupBody(`qa-nofarm-${stamp}@example.com`, "operator"),
  });
  assert.equal(r3.status, 200, errorMessage(r3));
  assert.equal(r3.body.user.role, "user");
  record("3 Operator without farm name rejected/downgraded", true, "role=user");

  // 4. Duplicate email.
  const r4 = await req("/api/auth/sign-up/email", { method: "POST", body: signupBody(userEmail) });
  assert.ok(r4.status >= 400 && r4.status < 500, `status ${r4.status}`);
  record("4 Duplicate email", true, `${r4.status}: ${errorMessage(r4)}`);

  // 5. Invalid email.
  const r5 = await req("/api/auth/sign-up/email", { method: "POST", body: signupBody("not-an-email") });
  assert.ok(r5.status >= 400 && r5.status < 500);
  record("5 Invalid email", true, `${r5.status}`);

  // 6. Password <6.
  const r6 = await req("/api/auth/sign-up/email", {
    method: "POST", body: signupBody(`qa-short-${stamp}@example.com`, "user", "Ab1"),
  });
  assert.ok(r6.status >= 400 && r6.status < 500);
  assert.match(errorMessage(r6), /at least 6|too short|Password/i);
  record("6 Password shorter than 6", true, errorMessage(r6));

  // 7. No uppercase.
  const r7 = await req("/api/auth/sign-up/email", {
    method: "POST", body: signupBody(`qa-noup-${stamp}@example.com`, "user", "lowercase1"),
  });
  assert.ok(r7.status >= 400 && r7.status < 500);
  assert.match(errorMessage(r7), /uppercase/i);
  record("7 Password without uppercase", true, errorMessage(r7));

  // 8. No lowercase.
  const r8 = await req("/api/auth/sign-up/email", {
    method: "POST", body: signupBody(`qa-nolow-${stamp}@example.com`, "user", "UPPERCASE1"),
  });
  assert.ok(r8.status >= 400 && r8.status < 500);
  assert.match(errorMessage(r8), /lowercase/i);
  record("8 Password without lowercase", true, errorMessage(r8));

  // 9. Attempt to register as admin.
  const r9 = await req("/api/auth/sign-up/email", {
    method: "POST", body: signupBody(`qa-admin-${stamp}@example.com`, "admin"),
  });
  assert.equal(r9.status, 200, errorMessage(r9));
  assert.equal(r9.body.user.role, "user");
  record("9 Admin registration blocked", true);

  // 10. Manipulated role payload.
  const r10 = await req("/api/auth/sign-up/email", {
    method: "POST", body: signupBody(`qa-manip-${stamp}@example.com`, "user", "PassWord1", { role: { value: "admin" }, isVerified: true }),
  });
  if (r10.status === 200) assert.equal(r10.body.user.role, "user");
  else assert.ok(r10.status >= 400 && r10.status < 500);
  record("10 Manipulated role payload", true, `status ${r10.status}`);

  // 11. Correct login.
  const r11 = await req("/api/auth/sign-in/email", {
    method: "POST", body: { email: userEmail, password: "PassWord1" },
  });
  assert.equal(r11.status, 200, errorMessage(r11));
  const loginCookie = cookieOf(r11);
  assert.match(loginCookie, /session_token/);
  record("11 Correct email/password", true);

  // 12. Incorrect password.
  const r12 = await req("/api/auth/sign-in/email", {
    method: "POST", body: { email: userEmail, password: "WrongPass1" },
  });
  assert.ok(r12.status >= 400 && r12.status < 500);
  record("12 Incorrect password", true, `${r12.status}: ${errorMessage(r12)}`);

  // 13. Nonexistent email.
  const r13 = await req("/api/auth/sign-in/email", {
    method: "POST", body: { email: `missing-${stamp}@example.com`, password: "PassWord1" },
  });
  assert.ok(r13.status >= 400 && r13.status < 500);
  record("13 Nonexistent email", true, `${r13.status}`);

  // 15. Session retrieval.
  const r15 = await req("/api/auth/get-session", { cookie: loginCookie });
  assert.equal(r15.status, 200);
  assert.equal(r15.body?.user?.email, userEmail);
  record("15 Session retrieval", true);

  // 16. Logout.
  const r16 = await req("/api/auth/sign-out", { method: "POST", cookie: loginCookie });
  assert.equal(r16.status, 200);
  const r16b = await req("/api/auth/get-session", { cookie: loginCookie });
  assert.equal(r16b.body?.user ?? null, null);
  record("16 Logout", true);

  // Admin login from seed.
  const adminLogin = await req("/api/auth/sign-in/email", {
    method: "POST", body: { email: "qa-admin@krishihaat.test", password: "qa-admin-password-123456" },
  });
  assert.equal(adminLogin.status, 200, `admin login: ${errorMessage(adminLogin)}`);
  const adminCookie = cookieOf(adminLogin);
  const adminTokenResponse = await req("/api/auth/token", { cookie: adminCookie });
  assert.equal(adminTokenResponse.status, 200, errorMessage(adminTokenResponse));
  const adminToken = adminTokenResponse.body.token;

  // Operator token (unverified).
  const opLogin = await req("/api/auth/sign-in/email", {
    method: "POST", body: { email: opEmail, password: "PassWord1" },
  });
  assert.equal(opLogin.status, 200, errorMessage(opLogin));
  const opToken = (await req("/api/auth/token", { cookie: cookieOf(opLogin) })).body.token;
  const userToken = (await req("/api/auth/token", {
    cookie: cookieOf(await req("/api/auth/sign-in/email", {
      method: "POST", body: { email: userEmail, password: "PassWord1" },
    })),
  })).body.token;

  const crops = await req("/api/crops");
  assert.equal(crops.status, 200);
  const cropId = crops.body[0]._id;
  const batchBody = {
    cropId,
    title: "QA Mango Harvest",
    description: "A detailed QA harvest description",
    image: "https://example.com/mango.jpg",
    district: "Dhaka",
    harvestDate: new Date(Date.now() + 30 * 86400000).toISOString(),
    totalKg: 100,
    pricePerKg: 50,
    minOrderKg: 5,
    deliveryCharge: 0,
  };

  // 20. Unverified operator direct batch creation.
  const r20 = await req("/api/batches", { method: "POST", token: opToken, body: batchBody });
  assert.equal(r20.status, 403, `status ${r20.status}`);
  record("20 Unverified operator batch API → 403", true);

  // Unverified operator cannot access operator area.
  const r20b = await req("/api/operator/stats", { token: opToken });
  assert.equal(r20b.status, 403);
  record("18/19 Unverified operator operator-area API → 403", true);

  // 22. Regular user attempts operator route / batch creation.
  const r22 = await req("/api/operator/stats", { token: userToken });
  assert.equal(r22.status, 403);
  const r22b = await req("/api/batches", { method: "POST", token: userToken, body: batchBody });
  assert.equal(r22b.status, 403);
  record("22 Regular user blocked from operator routes", true);

  // 23. Operator attempts admin route; admin route works for admin.
  const r23 = await req("/api/admin/users", { token: opToken });
  assert.equal(r23.status, 403);
  const r23b = await req("/api/admin/users", { token: adminToken });
  assert.equal(r23b.status, 200, errorMessage(r23b));
  record("23 Operator blocked from admin route / admin allowed", true);

  // Admin verifies operator.
  const verify = await req(`/api/admin/users/${opId}/verify`, {
    method: "PATCH", token: adminToken, body: { isVerified: true },
  });
  assert.equal(verify.status, 200, errorMessage(verify));
  record("Admin verification endpoint", true);

  // 21. Verified operator creates a batch.
  const r21 = await req("/api/batches", { method: "POST", token: opToken, body: batchBody });
  assert.equal(r21.status, 201, `status ${r21.status}: ${errorMessage(r21)}`);
  assert.equal(r21.body.operatorEmail, opEmail);
  record("21 Verified operator creates batch", true);
  const r21b = await req("/api/operator/stats", { token: opToken });
  assert.equal(r21b.status, 200);
  record("Verified operator operator-area API → 200", true);

  // 27. User attempts to change role.
  const freshUserLogin = await req("/api/auth/sign-in/email", {
    method: "POST", body: { email: userEmail, password: "PassWord1" },
  });
  const freshCookie = cookieOf(freshUserLogin);
  const r27 = await req("/api/auth/update-user", { method: "POST", cookie: freshCookie, body: { role: "admin" } });
  assert.equal(r27.status, 200, errorMessage(r27));
  const after27 = await req("/api/auth/get-session", { cookie: freshCookie });
  assert.equal(after27.body.user.role, "user");
  record("27 Role change blocked", true);

  // 28. User attempts to change isVerified.
  const r28 = await req("/api/auth/update-user", { method: "POST", cookie: freshCookie, body: { isVerified: true } });
  assert.equal(r28.status, 200, errorMessage(r28));
  const after28 = await req("/api/auth/get-session", { cookie: freshCookie });
  assert.equal(after28.body.user.isVerified, false);
  record("28 isVerified change blocked", true);

  // 30. Expired/invalidated session.
  const client = new MongoClient(process.env.MONGO_URI);
  await client.connect();
  const db = client.db(DB_NAME);
  await db.collection("session").updateMany({ userId: after28.body.user.id }, { $set: { expiresAt: new Date(0) } });
  await client.close();
  const r30 = await req("/api/auth/get-session", { cookie: freshCookie });
  assert.equal(r30.body?.user ?? null, null);
  record("30 Expired session rejected", true);

  console.log(`\nAPI RESULTS: ${results.filter((r) => r.ok).length}/${results.length} passed`);
} catch (error) {
  console.error("AUDIT SCRIPT ERROR:", error);
  process.exitCode = 1;
}
