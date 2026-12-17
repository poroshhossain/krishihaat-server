import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NextFunction, Request, Response } from "express";
import { ZodError, z } from "zod";
import { AppError, ValidationError } from "../errors/AppError.js";
import { errorHandler, notFoundHandler } from "./error.middleware.js";

interface MockResponse {
  statusCode: number;
  body: unknown;
  status(code: number): MockResponse;
  json(payload: unknown): MockResponse;
}

const createMockResponse = (): MockResponse & Response => {
  const mock: MockResponse = {
    statusCode: 200,
    body: undefined,
    status(code: number): MockResponse {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown): MockResponse {
      this.body = payload;
      return this;
    },
  };
  return mock as MockResponse & Response;
};

const nextMock = (): {
  next: NextFunction;
  calls: unknown[];
} => {
  const calls: unknown[] = [];
  const next = ((error?: unknown): void => {
    calls.push(error);
  }) as NextFunction;
  return { next, calls };
};

describe("notFoundHandler", () => {
  it("forwards a NotFoundError", () => {
    const { next, calls } = nextMock();
    const request = {
      method: "GET",
      originalUrl: "/api/missing",
    } as Request;

    notFoundHandler(request, createMockResponse(), next);

    assert.equal(calls.length, 1);
    assert.ok(calls[0] instanceof AppError);
    const error = calls[0] as AppError;
    assert.equal(error.statusCode, 404);
    assert.equal(error.message, "Route not found");
    assert.deepEqual(error.details, {
      method: "GET",
      path: "/api/missing",
    });
  });
});

describe("errorHandler", () => {
  const run = (error: unknown): MockResponse & Response => {
    const response = createMockResponse();
    errorHandler(error, {} as Request, response, (() => {}) as NextFunction);
    return response;
  };

  it("uses an AppError's status and code", () => {
    const response = run(new ValidationError("Invalid order", { field: "kg" }));
    assert.equal(response.statusCode, 422);
    assert.deepEqual(response.body, {
      message: "Invalid order",
      code: "VALIDATION_ERROR",
      details: { field: "kg" },
    });
  });

  it("maps ZodError to 422 with issues", () => {
    const schema = z.object({ name: z.string() });
    const parsed = schema.safeParse({ name: 1 });
    assert.ok(!parsed.success);
    const response = run(parsed.error);

    assert.equal(response.statusCode, 422);
    const body = response.body as { code: string; details: unknown[] };
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.ok(body.details.length > 0);
    assert.ok(parsed.error instanceof ZodError);
  });

  it("maps a Mongoose CastError to 400", () => {
    const error = Object.assign(new Error("Cast failed"), {
      name: "CastError",
      path: "batchId",
      value: "bad-id",
    });
    const response = run(error);
    assert.equal(response.statusCode, 400);
    assert.match((response.body as { message: string }).message, /batchId/);
  });

  it("maps a Mongoose ValidationError to 400 with fields", () => {
    const error = Object.assign(new Error("Validation failed"), {
      name: "ValidationError",
      errors: {
        name: { path: "name", message: "Path `name` is required." },
      },
    });
    const response = run(error);
    assert.equal(response.statusCode, 400);
    assert.deepEqual((response.body as { details: unknown }).details, [
      { field: "name", message: "Path `name` is required." },
    ]);
  });

  it("maps a duplicate key error to 409", () => {
    const error = Object.assign(new Error("E11000 duplicate key"), {
      code: 11000,
      keyPattern: { email: 1 },
    });
    const response = run(error);
    assert.equal(response.statusCode, 409);
    assert.match((response.body as { message: string }).message, /email/);
  });

  it("maps HTTP-aware errors to their own 4xx status", () => {
    const error = Object.assign(new Error("Unexpected token in JSON"), {
      status: 400,
      type: "entity.parse.failed",
    });
    const response = run(error);
    assert.equal(response.statusCode, 400);
    assert.equal((response.body as { code: string }).code, "BAD_REQUEST");
  });

  it("maps unknown errors to 500", () => {
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      const response = run(new Error("unexpected"));
      assert.equal(response.statusCode, 500);
      assert.equal((response.body as { code: string }).code, "INTERNAL_ERROR");
    } finally {
      console.error = originalConsoleError;
    }
  });
});
