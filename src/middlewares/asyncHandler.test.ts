import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NextFunction, Request, Response } from "express";
import { asyncHandler } from "./asyncHandler.js";

const createArgs = () => {
  const errors: unknown[] = [];
  const next = ((error?: unknown): void => {
    if (error !== undefined) errors.push(error);
  }) as NextFunction;
  return {
    req: {} as Request,
    res: {} as Response,
    next,
    errors,
  };
};

describe("asyncHandler", () => {
  it("does not forward a resolved handler", async () => {
    const { req, res, next, errors } = createArgs();
    let called = false;
    const handler = asyncHandler(async () => {
      called = true;
    });

    handler(req, res, next);
    await Promise.resolve();

    assert.equal(called, true);
    assert.equal(errors.length, 0);
  });

  it("forwards a rejected handler to next", async () => {
    const { req, res, next, errors } = createArgs();
    const failure = new Error("boom");
    const handler = asyncHandler(async () => {
      throw failure;
    });

    handler(req, res, next);
    await Promise.resolve();
    await Promise.resolve();

    assert.deepEqual(errors, [failure]);
  });
});
