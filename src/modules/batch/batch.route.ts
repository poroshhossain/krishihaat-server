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
import { createBatchSchema, updateBatchSchema } from "./batch.validation.js";

type BatchAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyOperatorOrAdmin">;

/** Factory keeps route wiring testable with injected auth middlewares. */
export const createBatchRouter = (auth: BatchAuth): Router => {
  const router = Router();

  router.get("/", batchController.findAll);
  router.get(
    "/mine",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperatorOrAdmin,
    batchController.findMine,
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
