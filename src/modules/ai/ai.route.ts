import { Router, type RequestHandler } from "express";
import { config } from "../../config/env.js";
import { validate } from "../../middlewares/validate.js";
import {
  type AuthMiddlewares,
  verifyBuyer,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { createAiController, aiController } from "./ai.controller.js";
import { createAiRateLimit } from "./ai.rateLimit.js";
import { harvestAssistantSchema } from "./ai.validation.js";

type AiAuth = Pick<AuthMiddlewares, "verifyToken" | "verifyUser" | "verifyBuyer">;
type AiController = ReturnType<typeof createAiController>;

export const defaultAiRateLimit: RequestHandler = createAiRateLimit({
  max: config.gemini.rateLimitMax,
  windowMs: config.gemini.rateLimitWindowMs,
});

export const createAiRouter = (
  auth: AiAuth,
  controller: AiController = aiController,
  rateLimit: RequestHandler = defaultAiRateLimit,
): Router => {
  const router = Router();
  router.post(
    "/harvest-assistant",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyBuyer,
    rateLimit,
    validate({ body: harvestAssistantSchema }),
    controller.harvestAssistant,
  );
  return router;
};

export default createAiRouter({ verifyToken, verifyUser, verifyBuyer });
