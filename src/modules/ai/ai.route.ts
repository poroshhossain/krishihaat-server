import { Router } from "express";
import { aiController } from "./ai.controller.js";

const router = Router();

router.get("/", aiController.findAll);
router.get("/:id", aiController.findById);
router.post("/", aiController.create);
router.patch("/:id", aiController.updateById);
router.delete("/:id", aiController.deleteById);

export default router;
