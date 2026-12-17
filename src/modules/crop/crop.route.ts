import { Router } from "express";
import { verifyAdmin, verifyToken, verifyUser } from "../auth/auth.middleware.js";
import { cropController } from "./crop.controller.js";

const router = Router();

router.get("/", cropController.findAll);
router.get("/:id", cropController.findById);

router.post("/", verifyToken, verifyUser, verifyAdmin, cropController.create);
router.patch("/:id", verifyToken, verifyUser, verifyAdmin, cropController.updateById);
router.delete("/:id", verifyToken, verifyUser, verifyAdmin, cropController.deleteById);

export default router;
