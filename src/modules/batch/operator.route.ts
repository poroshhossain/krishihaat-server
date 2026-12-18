import { Router } from "express";
import {
  type AuthMiddlewares,
  verifyOperator,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { batchController } from "./batch.controller.js";

type OperatorAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyOperator">;

export const createOperatorRouter = (auth: OperatorAuth): Router => {
  const router = Router();
  router.get(
    "/stats",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyOperator,
    batchController.operatorStats,
  );
  return router;
};

export default createOperatorRouter({ verifyToken, verifyUser, verifyOperator });
