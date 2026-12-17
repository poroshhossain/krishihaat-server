import { Router } from "express";
import { cropController } from "./crop.controller.js";

const router = Router();

router.get("/", cropController.findAll);
router.get("/:id", cropController.findById);
router.post("/", cropController.create);
router.patch("/:id", cropController.updateById);
router.delete("/:id", cropController.deleteById);

export default router;
