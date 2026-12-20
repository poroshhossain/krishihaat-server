import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { verifyToken, verifyUser } from "../auth/auth.middleware.js";
import { userController } from "./user.controller.js";
import { updateProfileSchema } from "./user.validation.js";

const router = Router();

router.get("/me", verifyToken, verifyUser, userController.getMe);
router.get("/stats", verifyToken, verifyUser, userController.stats);
router.patch(
  "/me",
  verifyToken,
  verifyUser,
  validate({ body: updateProfileSchema }),
  userController.updateMe,
);

export default router;
