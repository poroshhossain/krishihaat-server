import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  availableForOrder,
  calculateOrderAmount,
  validateOrderRequest,
  type OrderableBatch,
} from "./order.rules.js";

const now = Date.parse("2026-06-01T00:00:00.000Z");
const future = new Date(now + 30 * 86400000);

const batch = (overrides: Partial<OrderableBatch> = {}): OrderableBatch => ({
  status: "open",
  harvestDate: future,
  availableKg: 100,
  reservedKg: 0,
  minOrderKg: 5,
  pricePerKg: 50,
  deliveryCharge: 20,
  ...overrides,
});

describe("order amount calculation", () => {
  it("computes subtotal and total server-side", () => {
    assert.deepEqual(calculateOrderAmount(10, 50, 20), { subtotal: 500, total: 520 });
    assert.deepEqual(calculateOrderAmount(2, 33.33, 0), { subtotal: 66.66, total: 66.66 });
  });
});

describe("order availability", () => {
  it("subtracts reserved kg from available kg", () => {
    assert.equal(availableForOrder(batch({ availableKg: 100, reservedKg: 30 })), 70);
    assert.equal(availableForOrder(batch({ availableKg: 10, reservedKg: 20 })), 0);
  });
});

describe("validateOrderRequest", () => {
  it("accepts a valid whole-number order", () => {
    const result = validateOrderRequest(batch(), 10, now);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.subtotal, 500);
      assert.equal(result.total, 520);
    }
  });

  it("rejects fractional and non-positive quantities", () => {
    assert.match(
      (validateOrderRequest(batch(), 2.5, now) as { message: string }).message,
      /whole number/,
    );
    assert.equal(validateOrderRequest(batch(), 0, now).ok, false);
    assert.equal(validateOrderRequest(batch(), -3, now).ok, false);
  });

  it("rejects orders below minOrderKg", () => {
    const result = validateOrderRequest(batch({ minOrderKg: 5 }), 4, now) as { message: string };
    assert.match(result.message, /Minimum order is 5 kg/);
  });

  it("rejects orders above available or reserved stock", () => {
    const result = validateOrderRequest(batch({ availableKg: 10, reservedKg: 4 }), 7, now);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.message, /Only 6 kg/);
  });

  it("rejects sold-out batches", () => {
    const result = validateOrderRequest(batch({ availableKg: 5, reservedKg: 5 }), 5, now);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.message, /sold out/);
  });

  it("rejects batches that are not open", () => {
    const result = validateOrderRequest(batch({ status: "dispatched" }), 10, now);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.message, /not open/);
  });

  it("rejects past harvest dates", () => {
    const result = validateOrderRequest(batch({ harvestDate: new Date(now - 1000) }), 10, now);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.message, /Harvest date has passed/);
  });
});
