import { Router } from "express";
import cropRoutes from "../modules/crop/crop.route.js";
import batchRoutes from "../modules/batch/batch.route.js";
import orderRoutes from "../modules/order/order.route.js";
import paymentRoutes from "../modules/payment/payment.route.js";
import aiRoutes from "../modules/ai/ai.route.js";

const router = Router();

router.use("/crops", cropRoutes);
router.use("/batches", batchRoutes);
router.use("/orders", orderRoutes);
router.use("/payments", paymentRoutes);
router.use("/ai", aiRoutes);

export default router;
