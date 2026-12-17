import { Router } from "express";
import { paymentController } from "./payment.controller.js";

const router = Router();

router.get("/", paymentController.findAll);
router.get("/:id", paymentController.findById);
router.post("/", paymentController.create);
router.patch("/:id", paymentController.updateById);
router.delete("/:id", paymentController.deleteById);

export default router;
