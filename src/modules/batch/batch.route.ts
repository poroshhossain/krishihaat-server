import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import {
  type AuthMiddlewares,
  verifyOperatorOrAdmin,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { batchController } from "./batch.controller.js";
import { requireBatchOwnership } from "./batch.ownership.js";
import {
  createBatchSchema,
  listBatchesQuerySchema,
  mineBatchesQuerySchema,
  updateBatchSchema,
  updateBatchStatusSchema,
} from "./batch.validation.js";

type BatchAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyOperatorOrAdmin">;

/** Factory keeps route wiring testable with injected auth middlewares. */
export const createBatchRouter = (auth: BatchAuth): Router => {
  const router = Router();

  router.get("/", validate({ query: listBatchesQuerySchema }), batchController.findAll);
  router.get(
    "/mine",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperatorOrAdmin,
    validate({ query: mineBatchesQuerySchema }),
    batchController.findMine,
  );
  router.get(
    "/:id/orders",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperatorOrAdmin,
    requireBatchOwnership,
    batchController.findOrders,
  );
  router.get("/:id", batchController.findById);

  router.post(
    "/",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperatorOrAdmin,
    validate({ body: createBatchSchema }),
    batchController.create,
  );
  router.patch(
    "/:id",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperatorOrAdmin,
    requireBatchOwnership,
    validate({ body: updateBatchSchema }),
    batchController.updateById,
  );
  router.patch(
    "/:id/status",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperatorOrAdmin,
    requireBatchOwnership,
    validate({ body: updateBatchStatusSchema }),
    batchController.changeStatus,
  );
  router.delete(
    "/:id",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperatorOrAdmin,
    requireBatchOwnership,
    batchController.deleteById,
  );

  return router;
};

export default createBatchRouter({ verifyToken, verifyUser, verifyOperatorOrAdmin });
