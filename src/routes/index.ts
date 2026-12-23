import { Router } from "express";
import cropRoutes from "../modules/crop/crop.route.js";
import batchRoutes from "../modules/batch/batch.route.js";
import operatorRoutes from "../modules/batch/operator.route.js";
import orderRoutes from "../modules/order/order.route.js";
import paymentRoutes from "../modules/payment/payment.route.js";
import aiRoutes from "../modules/ai/ai.route.js";
import adminRoutes from "../modules/admin/admin.route.js";
import userRoutes from "../modules/user/user.route.js";
import { healthHandler } from "../utils/health.js";

const router = Router();

router.get("/health", healthHandler);
router.use("/users", userRoutes);
router.use("/crops", cropRoutes);
router.use("/batches", batchRoutes);
router.use("/operator", operatorRoutes);
router.use("/orders", orderRoutes);
router.use("/payments", paymentRoutes);
router.use("/ai", aiRoutes);
router.use("/admin", adminRoutes);

export default router;
