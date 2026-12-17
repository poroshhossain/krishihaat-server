import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { verifyOperatorOrAdmin, verifyToken, verifyUser } from "../auth/auth.middleware.js";
import { batchController } from "./batch.controller.js";
import { requireBatchOwnership } from "./batch.ownership.js";
import { createBatchSchema, updateBatchSchema } from "./batch.validation.js";

const router = Router();

router.get("/", batchController.findAll);
router.get("/mine", verifyToken, verifyUser, verifyOperatorOrAdmin, batchController.findMine);
router.get("/:id", batchController.findById);

router.post(
  "/",
  verifyToken,
  verifyUser,
  verifyOperatorOrAdmin,
  validate({ body: createBatchSchema }),
  batchController.create,
);
router.patch(
  "/:id",
  verifyToken,
  verifyUser,
  verifyOperatorOrAdmin,
  requireBatchOwnership,
  validate({ body: updateBatchSchema }),
  batchController.updateById,
);
router.delete(
  "/:id",
  verifyToken,
  verifyUser,
  verifyOperatorOrAdmin,
  requireBatchOwnership,
  batchController.deleteById,
);

export default router;
