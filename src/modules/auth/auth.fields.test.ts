import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  hasProtectedUserFields,
  normalizeRegistrationRole,
  sanitizeRegistrationData,
  stripProtectedUserFields,
} from "./auth.fields.js";

describe("role normalization", () => {
  it("accepts only public roles", () => {
    assert.equal(normalizeRegistrationRole("operator"), "operator");
    assert.equal(normalizeRegistrationRole("user"), "user");
  });

  it("falls back to user for admin, malformed or missing values", () => {
    assert.equal(normalizeRegistrationRole("admin"), "user");
    assert.equal(normalizeRegistrationRole({ role: "admin" }), "user");
    assert.equal(normalizeRegistrationRole(undefined), "user");
    assert.equal(normalizeRegistrationRole(42), "user");
  });
});

describe("sanitizeRegistrationData", () => {
  it("forces a safe role and unverified status", () => {
    const result = sanitizeRegistrationData({
      name: "Farmer",
      role: "admin",
      isVerified: true,
      farmName: "My Farm",
    });
    assert.equal(result.role, "user");
    assert.equal(result.isVerified, false);
    assert.equal(result.farmName, undefined);
  });

  it("downgrades an operator without a farm/group name", () => {
    const result = sanitizeRegistrationData({ role: "operator", farmName: "   " });
    assert.equal(result.role, "user");
    assert.equal(result.farmName, undefined);
  });

  it("keeps farmName for operators and validates district", () => {
    const result = sanitizeRegistrationData({
      role: "operator",
      farmName: " My Farm ",
      district: "Dhaka",
      phone: " 01700000000 ",
    });
    assert.equal(result.role, "operator");
    assert.equal(result.farmName, "My Farm");
    assert.equal(result.district, "Dhaka");
    assert.equal(result.phone, "01700000000");

    const invalid = sanitizeRegistrationData({ role: "user", district: "Atlantis" });
    assert.equal(invalid.district, undefined);
  });
});

describe("protected update fields", () => {
  it("detects privileged fields in user updates", () => {
    assert.equal(hasProtectedUserFields({ role: "admin" }), true);
    assert.equal(hasProtectedUserFields({ isVerified: true }), true);
    assert.equal(hasProtectedUserFields({ name: "Updated", phone: "01700000000" }), false);
  });

  it("removes privileged fields from user updates", () => {
    const result = stripProtectedUserFields({
      name: "Updated",
      phone: "01700000000",
      role: "admin",
      isVerified: true,
    });
    assert.deepEqual(result, {
      name: "Updated",
      phone: "01700000000",
    });
  });
});
