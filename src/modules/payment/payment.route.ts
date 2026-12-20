import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { listMyPaymentsQuerySchema } from "./payment.validation.js";
import {
  type AuthMiddlewares,
  verifyBuyer,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { createPaymentController, paymentController } from "./payment.controller.js";
import {
  cancelCallbackSchema,
  failCallbackSchema,
  initiatePaymentSchema,
  successCallbackSchema,
} from "./payment.validation.js";

type PaymentAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyBuyer">;
type PaymentController = ReturnType<typeof createPaymentController>;

export const createPaymentRouter = (
  auth: PaymentAuth,
  controller: PaymentController = paymentController,
): Router => {
  const router = Router();
  const authenticated = [auth.verifyToken, auth.verifyUser] as const;

  // Gateway callbacks are public; only server-side validation makes them trustworthy.
  router.post("/success", validate({ body: successCallbackSchema }), controller.success);
  router.post("/ipn", validate({ body: successCallbackSchema }), controller.success);
  router.post("/fail", validate({ body: failCallbackSchema }), controller.fail);
  router.post("/cancel", validate({ body: cancelCallbackSchema }), controller.cancel);

  router.post(
    "/initiate",
    ...authenticated,
    auth.verifyBuyer,
    validate({ body: initiatePaymentSchema }),
    controller.initiate,
  );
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
