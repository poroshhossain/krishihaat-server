import { Router } from "express";
import { batchController } from "./batch.controller.js";

const router = Router();

router.get("/", batchController.findAll);
router.get("/:id", batchController.findById);
router.post("/", batchController.create);
router.patch("/:id", batchController.updateById);
router.delete("/:id", batchController.deleteById);

export default router;
