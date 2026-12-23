import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canAccessAdminArea,
  canAccessBuyerArea,
  canAccessOperatorArea,
  canManageBatches,
  type AuthIdentity,
} from "./auth.permissions.js";

const buyer: AuthIdentity = { role: "user", isVerified: false };
const newOperator: AuthIdentity = { role: "operator", isVerified: false };
const verifiedOperator: AuthIdentity = { role: "operator", isVerified: true };
const admin: AuthIdentity = { role: "admin", isVerified: false };

describe("centralized permissions", () => {
  it("allows only admins into admin areas", () => {
    assert.equal(canAccessAdminArea(admin), true);
    assert.equal(canAccessAdminArea(verifiedOperator), false);
    assert.equal(canAccessAdminArea(buyer), false);
    assert.equal(canAccessAdminArea(null), false);
  });

  it("allows only buyers into buyer areas", () => {
    assert.equal(canAccessBuyerArea(buyer), true);
    assert.equal(canAccessBuyerArea(newOperator), false);
    assert.equal(canAccessBuyerArea(admin), false);
  });

  it("requires a verified operator for operator-only areas", () => {
    assert.equal(canAccessOperatorArea(verifiedOperator), true);
    assert.equal(canAccessOperatorArea(newOperator), false);
    assert.equal(canAccessOperatorArea(buyer), false);
    assert.equal(canAccessOperatorArea(admin), false);
  });

  it("allows verified operators and admins to manage batches", () => {
    assert.equal(canManageBatches(verifiedOperator), true);
    assert.equal(canManageBatches(admin), true);
    assert.equal(canManageBatches(newOperator), false, "unverified operators cannot create batches");
    assert.equal(canManageBatches(buyer), false);
    assert.equal(canManageBatches(null), false);
  });
});
