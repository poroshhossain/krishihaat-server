import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "../../errors/AppError.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { Order } from "./order.model.js";

/** Operators may only act on orders belonging to their own batches. */
export const requireOrderOwnership: RequestHandler = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (req.auth.role === "admin") {
      next();
      return;
    }
    const order = await Order.findById(req.params.id).exec();
    if (!order) {
      next(new NotFoundError("Order not found"));
      return;
    }
    if (order.operatorEmail !== req.auth.email) {
      next(new ForbiddenError("You can only manage orders for your own batches"));
      return;
    }
    next();
  },
);
