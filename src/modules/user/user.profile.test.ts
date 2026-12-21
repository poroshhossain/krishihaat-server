import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { after, before, describe, it } from "node:test";
import { User } from "./user.model.js";
import { updateProfileSchema } from "./user.validation.js";
import { userController } from "./user.controller.js";
import type { Request, Response } from "express";

let mongod: MongoMemoryServer;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

const callUpdate = async (userId: string, role: string, body: Record<string, unknown>) => {
  const req = { auth: { userId, role, email: "x@example.com" }, body } as unknown as Request;
  let payload: unknown;
  const res = {
    status() { return this; },
    json(value: unknown) { payload = value; return this; },
  } as unknown as Response;
  await userController.updateMe(req, res);
  return payload as Record<string, unknown>;
};

describe("profile validation", () => {
  it("rejects role, isVerified and unknown fields", () => {
    for (const field of ["role", "isVerified", "email", "admin"]) {
      assert.equal(
        updateProfileSchema.safeParse({ [field]: "admin" }).success,
        false,
        `${field} must be rejected`,
      );
    }
  });

  it("validates name, phone and district", () => {
    assert.equal(updateProfileSchema.safeParse({ name: "A" }).success, false);
    assert.equal(updateProfileSchema.safeParse({ phone: "123" }).success, false);
    assert.equal(updateProfileSchema.safeParse({ district: "Atlantis" }).success, false);
    assert.equal(
      updateProfileSchema.safeParse({ name: "Rahim", phone: "01700000000", district: "Dhaka" }).success,
      true,
    );
  });
});

describe("profile update authorization", () => {
  it("never changes role or isVerified, and limits farmName to operators", async () => {
    const buyer = await User.create({
      name: "Buyer", email: `buyer-${Date.now()}@example.com`, role: "user", isVerified: false,
    });
    const operator = await User.create({
      name: "Operator", email: `op-${Date.now()}@example.com`, role: "operator", isVerified: false,
    });

    const buyerResult = await callUpdate(buyer._id.toString(), "user", {
      name: "Updated Buyer",
      image: "https://example.com/photo.jpg",
      phone: "01711111111",
      district: "Dhaka",
      address: "Mirpur, Dhaka",
      role: "admin",
      isVerified: true,
      farmName: "Hacked Farm",
    });
    assert.equal(buyerResult.name, "Updated Buyer");
    assert.equal(buyerResult.role, "user");
    assert.equal(buyerResult.isVerified, false);
    assert.equal(buyerResult.farmName, undefined);
    const storedBuyer = await User.findById(buyer._id);
    assert.equal(storedBuyer?.role, "user");
    assert.equal(storedBuyer?.isVerified, false);

    const operatorResult = await callUpdate(operator._id.toString(), "operator", {
      farmName: "Green Fields",
      role: "admin",
      isVerified: true,
    });
    assert.equal(operatorResult.farmName, "Green Fields");
    assert.equal(operatorResult.role, "operator");
    assert.equal(operatorResult.isVerified, false);
  });

  it("only updates the authenticated user's own document", async () => {
    const a = await User.create({ name: "A", email: `a-${Date.now()}@example.com`, role: "user" });
    const b = await User.create({ name: "B", email: `b-${Date.now()}@example.com`, role: "user" });
    await callUpdate(a._id.toString(), "user", { name: "A Updated" });
    assert.equal((await User.findById(a._id))?.name, "A Updated");
    assert.equal((await User.findById(b._id))?.name, "B");
  });
});
