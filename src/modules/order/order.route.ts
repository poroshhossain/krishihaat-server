import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { listMyOrdersQuerySchema } from "./order.validation.js";
import {
  type AuthMiddlewares,
  verifyBuyer,
  verifyOperatorOrAdmin,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { orderController } from "./order.controller.js";
import { requireOrderOwnership } from "./order.ownership.js";
import { createOrderSchema, updateOrderStatusSchema } from "./order.validation.js";

type OrderAuth = Pick<
  AuthMiddlewares,
  "verifyToken" | "verifyUser" | "verifyBuyer" | "verifyOperatorOrAdmin"
>;

export const createOrderRouter = (auth: OrderAuth): Router => {
  const router = Router();
  router.use(auth.verifyToken, auth.verifyUser);

  router.get("/", orderController.findAll);
  router.get(
    "/my",
    auth.verifyBuyer,
    validate({ query: listMyOrdersQuerySchema }),
    orderController.findMine,
  );
  router.post("/", auth.verifyBuyer, validate({ body: createOrderSchema }), orderController.create);
  router.get("/:id", orderController.findById);
  router.patch(
    "/:id/status",
    auth.verifyOperatorOrAdmin,
    requireOrderOwnership,
    validate({ body: updateOrderStatusSchema }),
    orderController.updateStatus,
  );
  return router;
};

export default createOrderRouter({ verifyToken, verifyUser, verifyBuyer, verifyOperatorOrAdmin });
