import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "../../errors/AppError.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { Batch } from "./batch.model.js";

/** Admins may manage any batch; operators only their own. */
export const requireBatchOwnership: RequestHandler = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (req.auth.role === "admin") {
      next();
      return;
    }
    const batch = await Batch.findById(req.params.id).exec();
    if (!batch) {
      next(new NotFoundError("Batch not found"));
      return;
    }
    if (batch.operatorEmail !== req.auth.email) {
      next(new ForbiddenError("You can only manage your own batches"));
      return;
    }
    next();
  },
);
