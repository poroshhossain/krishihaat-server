import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { verifyOperatorOrAdmin, verifyToken, verifyUser } from "../auth/auth.middleware.js";
import { orderController } from "./order.controller.js";
import { requireOrderOwnership } from "./order.ownership.js";
import { createOrderSchema, updateOrderStatusSchema } from "./order.validation.js";

const router = Router();

router.use(verifyToken, verifyUser);

router.get("/", orderController.findAll);
router.post("/", validate({ body: createOrderSchema }), orderController.create);
router.get("/:id", orderController.findById);
router.patch(
  "/:id/status",
  verifyOperatorOrAdmin,
  requireOrderOwnership,
  validate({ body: updateOrderStatusSchema }),
  orderController.updateStatus,
);

export default router;
