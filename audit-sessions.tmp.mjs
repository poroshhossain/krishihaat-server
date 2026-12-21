import "dotenv/config";
import { writeFileSync } from "node:fs";
import { MongoClient, ObjectId } from "mongodb";
import { hashPassword } from "better-auth/crypto";

const client = new MongoClient(process.env.MONGO_URI);
await client.connect();
const db = client.db("krishihaat-audit-1797679665");
const stamp = Date.now();

async function makeUser(role, email, verified = true) {
  const id = new ObjectId().toString();
  const now = new Date();
  await db.collection("user").insertOne({
    _id: new ObjectId(id), name: `QA ${role}`, email, emailVerified: true,
    role, isVerified: verified, farmName: role === "operator" ? "QA Audit Farm" : undefined,
    district: "Dhaka", createdAt: now, updatedAt: now,
  });
  await db.collection("account").insertOne({
    userId: new ObjectId(id), providerId: "credential", accountId: id,
    password: await hashPassword("PassWord1"), createdAt: now, updatedAt: now,
  });
  return email;
}

const userEmail = await makeUser("user", `audit-user-${stamp}@example.com`);
const opEmail = await makeUser("operator", `audit-op-${stamp}@example.com`);
const unverifiedEmail = await makeUser("operator", `audit-newop-${stamp}@example.com`, false);
const adminEmail = await makeUser("admin", `audit-admin-${stamp}@example.com`);
await client.close();

async function login(email) {
  const r = await fetch("http://localhost:5000/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3100" },
    body: JSON.stringify({ email, password: "PassWord1" }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`${email}: ${JSON.stringify(body)}`);
  return (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
}

writeFileSync("C:/Users/Porosh/AppData/Local/Temp/opencode/audit-sessions.json", JSON.stringify({
  user: await login(userEmail),
  operator: await login(opEmail),
  unverified: await login(unverifiedEmail),
  admin: await login(adminEmail),
}));
console.log("sessions ready");
