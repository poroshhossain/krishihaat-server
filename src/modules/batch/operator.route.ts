import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { paginationSchema } from "../../utils/pagination.js";
import {
  type AuthMiddlewares,
  verifyOperator,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { orderController } from "../order/order.controller.js";
import { batchController } from "./batch.controller.js";
import { requireBatchOwnership } from "./batch.ownership.js";

type OperatorAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyOperator">;

export const createOperatorRouter = (auth: OperatorAuth): Router => {
  const router = Router();
  const guards = [auth.verifyToken, auth.verifyUser, auth.verifyOperator] as const;

  router.get("/stats", ...guards, batchController.operatorStats);
  router.get("/dashboard", ...guards, batchController.dashboardStats);
  router.get(
    "/batches/:id/summary",
    ...guards,
    requireBatchOwnership,
    batchController.batchSummary,
  );
  router.get(
    "/batches/:id/orders",
    ...guards,
    requireBatchOwnership,
    validate({ query: paginationSchema }),
    orderController.findBatchOrders,
  );
  return router;
};

export default createOperatorRouter({ verifyToken, verifyUser, verifyOperator });
