import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AiError } from "../../errors/AppError.js";

export interface RateLimitOptions {
  max: number;
  windowMs: number;
  now?: () => number;
}

/** Simple per-user fixed-window limiter for the AI endpoint. */
export const createAiRateLimit = (options: RateLimitOptions): RequestHandler => {
  const now = options.now ?? (() => Date.now());
  const hits = new Map<string, number[]>();

  return (req: Request, _res: Response, next: NextFunction): void => {
    const key = req.auth?.email ?? req.ip ?? "anonymous";
    const current = now();
    const recent = (hits.get(key) ?? []).filter(
      (timestamp) => current - timestamp < options.windowMs,
    );

    if (recent.length >= options.max) {
      next(new AiError("Harvest assistant rate limit reached. Please try again later.", 503));
      return;
    }

    recent.push(current);
    hits.set(key, recent);
    next();
  };
};
