import { Router } from "express";
import { orderController } from "./order.controller.js";

const router = Router();

router.get("/", orderController.findAll);
router.get("/:id", orderController.findById);
router.post("/", orderController.create);
router.patch("/:id", orderController.updateById);
router.delete("/:id", orderController.deleteById);

export default router;
