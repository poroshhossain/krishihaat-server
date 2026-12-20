import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import {
  type AuthMiddlewares,
  verifyBuyer,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { createPaymentController, paymentController } from "./payment.controller.js";
import {
  checkoutSessionSchema,
  listMyPaymentsQuerySchema,
} from "./payment.validation.js";

type PaymentAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyBuyer">;
type PaymentController = ReturnType<typeof createPaymentController>;

/** The Stripe webhook is mounted separately with a raw body parser. */
export const createPaymentRouter = (
  auth: PaymentAuth,
  controller: PaymentController = paymentController,
): Router => {
  const router = Router();
  const authenticated = [auth.verifyToken, auth.verifyUser] as const;

  router.post(
    "/checkout-session",
    ...authenticated,
    auth.verifyBuyer,
    validate({ body: checkoutSessionSchema }),
    controller.checkoutSession,
  );
  router.get("/verify/:orderId", ...authenticated, auth.verifyBuyer, controller.verify);
  router.get(
    "/my",
    ...authenticated,
    auth.verifyBuyer,
    validate({ query: listMyPaymentsQuerySchema }),
    controller.findMine,
  );
  router.get("/", ...authenticated, controller.findAll);
  router.get("/:id", ...authenticated, controller.findById);

  return router;
};

export default createPaymentRouter({ verifyToken, verifyUser, verifyBuyer });
