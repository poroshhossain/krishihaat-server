import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { paginationSchema } from "../../utils/pagination.js";
import {
  type AuthMiddlewares,
  verifyBuyer,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { paymentController } from "./payment.controller.js";

type PaymentAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyBuyer">;

export const createPaymentRouter = (auth: PaymentAuth): Router => {
  const router = Router();
  router.use(auth.verifyToken, auth.verifyUser);

  router.get("/", paymentController.findAll);
  router.get(
    "/my",
    auth.verifyBuyer,
    validate({ query: paginationSchema }),
    paymentController.findMine,
  );
  router.get("/:id", paymentController.findById);
  router.post("/", paymentController.create);
  router.patch("/:id", paymentController.updateById);
  router.delete("/:id", paymentController.deleteById);
  return router;
};

export default createPaymentRouter({ verifyToken, verifyUser, verifyBuyer });
