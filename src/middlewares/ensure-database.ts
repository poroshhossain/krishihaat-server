import type { RequestHandler } from "express";

import { connectDatabase } from "../config/database.js";
import { config } from "../config/env.js";
import { AppError } from "../errors/AppError.js";
import { asyncHandler } from "./asyncHandler.js";

/**
 * Ensures every database-dependent API request waits for the cached MongoDB
 * connection before reaching a controller. In `NODE_ENV=test`, test suites
 * manage their own MongoMemoryServer connections, so auto-connect is skipped.
 */
export const ensureDatabase: RequestHandler = asyncHandler(
  async (_req, _res, next): Promise<void> => {
    if (config.nodeEnv === "test") {
      next();
      return;
    }
    try {
      await connectDatabase();
      next();
    } catch {
      next(new AppError("Database connection unavailable. Please try again shortly.", 503, "INTERNAL_ERROR"));
    }
  },
);
