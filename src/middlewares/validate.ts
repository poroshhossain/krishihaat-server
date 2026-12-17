import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ZodType } from "zod";

export interface ValidationSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

/**
 * Validates request parts with Zod. Parsed `body` and `params` are written back
 * to the request so controllers keep using `req.body` / `req.params`.
 * Parsed query is stored on `res.locals.validatedQuery` because Express 5
 * exposes `req.query` as a read-only getter.
 */
export const validate =
  (schemas: ValidationSchemas): RequestHandler =>
  (req: Request, res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      if (schemas.params) {
        Object.assign(req.params, schemas.params.parse(req.params));
      }
      if (schemas.query) {
        res.locals.validatedQuery = schemas.query.parse(req.query);
      }
      next();
    } catch (error) {
      next(error);
    }
  };
