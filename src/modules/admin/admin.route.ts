import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import {
  type AuthMiddlewares,
  verifyAdmin,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { adminController } from "./admin.controller.js";
import {
  listBatchesQuerySchema,
  listPaymentsQuerySchema,
  listUsersQuerySchema,
  verifyUserSchema,
} from "./admin.validation.js";

type AdminAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyAdmin">;

export const createAdminRouter = (auth: AdminAuth): Router => {
  const router = Router();
  const guards = [auth.verifyToken, auth.verifyUser, auth.verifyAdmin] as const;

  router.get(
    "/users",
    ...guards,
    validate({ query: listUsersQuerySchema }),
    adminController.listUsers,
  );
  router.patch(
    "/users/:id/verify",
    ...guards,
    validate({ body: verifyUserSchema }),
    adminController.verifyUser,
  );
  router.get(
    "/batches",
    ...guards,
    validate({ query: listBatchesQuerySchema }),
    adminController.listBatches,
  );
  router.get(
    "/payments",
    ...guards,
    validate({ query: listPaymentsQuerySchema }),
    adminController.listPayments,
  );
  router.get("/stats", ...guards, adminController.stats);

  return router;
};

export default createAdminRouter({ verifyToken, verifyUser, verifyAdmin });
