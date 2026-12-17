import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NextFunction, Request, Response } from "express";
import { ZodError, z } from "zod";
import { validate } from "./validate.js";

const createContext = () => {
  const req = {
    body: {} as Record<string, unknown>,
    params: {} as Record<string, string>,
    query: {} as Record<string, unknown>,
  } as Request;
  const locals: Record<string, unknown> = {};
  const res = { locals } as Response;
  const calls: unknown[] = [];
  const next = ((error?: unknown): void => {
    calls.push(error);
  }) as NextFunction;
  return { req, res, next, calls, locals };
};

describe("validate", () => {
  it("writes parsed body and params back to the request", () => {
    const { req, res, next, calls } = createContext();
    req.body = { quantityKg: "5" };
    req.params = { id: "507f1f77bcf86cd799439011" };

    validate({
      body: z.object({ quantityKg: z.coerce.number() }),
      params: z.object({ id: z.string() }),
    })(req, res, next);

    assert.equal(calls.length, 1);
    assert.equal(calls[0], undefined);
    assert.deepEqual(req.body, { quantityKg: 5 });
    assert.equal(req.params.id, "507f1f77bcf86cd799439011");
  });

  it("stores parsed query on res.locals", () => {
    const { req, res, next, calls, locals } = createContext();
    req.query = { page: "2" };

    validate({ query: z.object({ page: z.coerce.number() }) })(
      req,
      res,
      next,
    );

    assert.equal(calls[0], undefined);
    assert.deepEqual(locals.validatedQuery, { page: 2 });
  });

  it("forwards a ZodError when validation fails", () => {
    const { req, res, next, calls } = createContext();
    req.body = { name: "" };

    validate({ body: z.object({ name: z.string().min(1) }) })(
      req,
      res,
      next,
    );

    assert.equal(calls.length, 1);
    assert.ok(calls[0] instanceof ZodError);
  });
});
