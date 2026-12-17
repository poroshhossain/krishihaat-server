import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { verifyAdmin, verifyToken, verifyUser } from "../auth/auth.middleware.js";
import { userController } from "./user.controller.js";
import { updateProfileSchema, verifyOperatorSchema } from "./user.validation.js";

const router = Router();

router.get("/me", verifyToken, verifyUser, userController.getMe);
router.patch(
  "/me",
  verifyToken,
  verifyUser,
  validate({ body: updateProfileSchema }),
  userController.updateMe,
);
router.patch(
  "/:id/verify",
  verifyToken,
  verifyUser,
  verifyAdmin,
  validate({ body: verifyOperatorSchema }),
  userController.verifyOperator,
);

export default router;
