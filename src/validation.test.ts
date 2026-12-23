import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBatchSchema } from "./modules/batch/batch.validation.js";
import { createOrderSchema } from "./modules/order/order.validation.js";
import { updateProfileSchema, verifyOperatorSchema } from "./modules/user/user.validation.js";

describe("request validation blocks privilege escalation", () => {
  it("rejects role/verification fields in profile updates", () => {
    assert.equal(updateProfileSchema.safeParse({ name: "Updated" }).success, true);
    assert.equal(updateProfileSchema.safeParse({ role: "admin" }).success, false);
    assert.equal(updateProfileSchema.safeParse({ isVerified: true }).success, false);
    assert.equal(updateProfileSchema.safeParse({ email: "other@example.com" }).success, false);
  });

  it("only allows an admin to set isVerified to true", () => {
    assert.equal(verifyOperatorSchema.safeParse({ isVerified: true }).success, true);
    assert.equal(verifyOperatorSchema.safeParse({ isVerified: false }).success, false);
  });

  it("does not accept server-controlled batch fields", () => {
    const valid = {
      cropId: "507f1f77bcf86cd799439011",
      title: "Fresh Batch",
      description: "A carefully packed harvest",
      image: "https://example.com/batch.jpg",
      district: "Dhaka",
      harvestDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      totalKg: 100,
      pricePerKg: 50,
      minOrderKg: 5,
    };
    assert.equal(createBatchSchema.safeParse(valid).success, true);
    assert.equal(createBatchSchema.safeParse({ ...valid, availableKg: 999 }).success, false);
    assert.equal(
      createBatchSchema.safeParse({ ...valid, operatorEmail: "other@example.com" }).success,
      false,
    );
  });

  it("does not accept buyer identity or money fields in an order", () => {
    assert.equal(
      createOrderSchema.safeParse({
        batchId: "507f1f77bcf86cd799439011",
        quantityKg: 10,
      }).success,
      true,
    );
    assert.equal(
      createOrderSchema.safeParse({
        batchId: "507f1f77bcf86cd799439011",
        quantityKg: 10,
        buyerEmail: "attacker@example.com",
        role: "admin",
      }).success,
      false,
    );
    assert.equal(
      createOrderSchema.safeParse({
        batchId: "507f1f77bcf86cd799439011",
        quantityKg: 10,
        totalAmount: 1,
      }).success,
      false,
    );
  });
});
