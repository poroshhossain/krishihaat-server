import type { NextFunction, Request, RequestHandler, Response } from "express";

type AsyncRequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<unknown>;

/** Forward rejected async handlers to the centralized error middleware. */
export const asyncHandler = (handler: AsyncRequestHandler): RequestHandler => {
  return (req, res, next): void => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
};
