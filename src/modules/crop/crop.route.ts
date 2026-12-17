import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import {
  type AuthMiddlewares,
  optionalAuth,
  verifyAdmin,
  verifyToken,
  verifyUser,
} from "../auth/auth.middleware.js";
import { cropController } from "./crop.controller.js";
import { createCropSchema, listCropsQuerySchema, updateCropSchema } from "./crop.validation.js";

type CropAuth = Pick<
  AuthMiddlewares,
  "optionalAuth" | "verifyToken" | "verifyUser" | "verifyAdmin"
>;

/** Factory keeps route wiring testable with injected auth middlewares. */
export const createCropRouter = (auth: CropAuth): Router => {
  const router = Router();

  router.get(
    "/",
    auth.optionalAuth,
    validate({ query: listCropsQuerySchema }),
    cropController.findAll,
  );
  router.get("/:id", auth.optionalAuth, cropController.findById);

  router.post(
    "/",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyAdmin,
    validate({ body: createCropSchema }),
    cropController.create,
  );
  router.patch(
    "/:id",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyAdmin,
    validate({ body: updateCropSchema }),
    cropController.updateById,
  );
  router.delete(
    "/:id",
    auth.verifyToken,
    auth.verifyUser,
    auth.verifyAdmin,
    cropController.deleteById,
  );

  return router;
};

export default createCropRouter({ optionalAuth, verifyToken, verifyUser, verifyAdmin });
