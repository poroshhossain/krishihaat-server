import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PaymentError,
  UnauthorizedError,
  ValidationError,
} from "./AppError.js";

describe("AppError", () => {
  it("stores status, code and details", () => {
    const error = new AppError("nope", 400, "BAD_REQUEST", { field: "x" });
    assert.equal(error.message, "nope");
    assert.equal(error.statusCode, 400);
    assert.equal(error.code, "BAD_REQUEST");
    assert.deepEqual(error.details, { field: "x" });
    assert.equal(error.isOperational, true);
    assert.ok(error instanceof Error);
  });
});

describe("AppError subclasses", () => {
  const cases = [
    [BadRequestError, 400, "BAD_REQUEST"],
    [UnauthorizedError, 401, "UNAUTHORIZED"],
    [ForbiddenError, 403, "FORBIDDEN"],
    [NotFoundError, 404, "NOT_FOUND"],
    [ConflictError, 409, "CONFLICT"],
    [ValidationError, 422, "VALIDATION_ERROR"],
    [PaymentError, 502, "PAYMENT_ERROR"],
  ] as const;

  for (const [ErrorClass, statusCode, code] of cases) {
    it(`${ErrorClass.name} maps to ${statusCode} ${code}`, () => {
      const error = new ErrorClass("message");
      assert.equal(error.statusCode, statusCode);
      assert.equal(error.code, code);
      assert.equal(error.name, ErrorClass.name);
      assert.ok(error instanceof AppError);
    });
  }
});
