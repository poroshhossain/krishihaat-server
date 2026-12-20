import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { after, before, describe, it } from "node:test";
import { Batch } from "./modules/batch/batch.model.js";
import {
  batchDashboardSummary,
  operatorDashboardStats,
} from "./modules/batch/operator.dashboard.js";
import { Order } from "./modules/order/order.model.js";
import { Payment } from "./modules/payment/payment.model.js";
import { User } from "./modules/user/user.model.js";
import { buyerDashboardStats } from "./modules/user/user.dashboard.js";
import { adminService } from "./modules/admin/admin.service.js";

let mongod: MongoMemoryServer;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("buyer dashboard aggregation", () => {
  it("computes order totals from paid orders only", async () => {
    const email = `buyer-${Date.now()}@example.com`;
    const base = {
      buyerEmail: email, buyerName: "B", operatorEmail: "op@x.com", farmName: "F",
      cropName: "Mango", image: "https://example.com/x.jpg",
      harvestDate: new Date(Date.now() + 8.64e7),
    };
    await Order.create([
      { ...base, batchId: new mongoose.Types.ObjectId(), batchTitle: "A", quantityKg: 10, pricePerKg: 50, deliveryCharge: 20, totalAmount: 520, status: "confirmed", paymentStatus: "paid", tranId: `t-${Date.now()}-1` },
      { ...base, batchId: new mongoose.Types.ObjectId(), batchTitle: "B", quantityKg: 5, pricePerKg: 40, deliveryCharge: 0, totalAmount: 200, status: "dispatched", paymentStatus: "paid", tranId: `t-${Date.now()}-2` },
      { ...base, batchId: new mongoose.Types.ObjectId(), batchTitle: "C", quantityKg: 7, pricePerKg: 30, deliveryCharge: 0, totalAmount: 210, status: "pending", paymentStatus: "unpaid", tranId: `t-${Date.now()}-3` },
    ]);
    const stats = await buyerDashboardStats(email);
    assert.equal(stats.totalOrders, 3);
    assert.equal(stats.activeOrders, 2, "confirmed + dispatched");
    assert.equal(stats.totalKgPurchased, 15);
    assert.equal(stats.totalSpent, 720);
  });
});

describe("operator dashboard aggregation", () => {
  it("derives revenue from VALID payments and kg from paid orders", async () => {
    const email = `op-${Date.now()}@example.com`;
    const cropId = new mongoose.Types.ObjectId();
    const batch = await Batch.create({
      cropId, cropName: "Mango", category: "Fruit", title: "Op batch", description: "Fresh mangoes",
      district: "Rajshahi", harvestDate: new Date(Date.now() + 8.64e7), totalKg: 100, availableKg: 80,
      reservedKg: 0, pricePerKg: 50, minOrderKg: 5, deliveryCharge: 20,
      operatorName: "Op", operatorEmail: email, farmName: "Farm", status: "open",
    });
    await Payment.create([
      { orderId: new mongoose.Types.ObjectId(), batchId: batch._id, tranId: `p-${Date.now()}-1`, amount: 520, currency: "bdt", status: "VALID", operatorEmail: email, cropName: "Mango" },
      { orderId: new mongoose.Types.ObjectId(), batchId: batch._id, tranId: `p-${Date.now()}-2`, amount: 270, currency: "bdt", status: "VALID", operatorEmail: email, cropName: "Mango" },
      { orderId: new mongoose.Types.ObjectId(), batchId: batch._id, tranId: `p-${Date.now()}-3`, amount: 99, currency: "bdt", status: "FAILED", operatorEmail: email, cropName: "Mango" },
    ]);
    await Order.create({
      batchId: batch._id, batchTitle: batch.title, cropName: batch.cropName, image: batch.image,
      harvestDate: batch.harvestDate, buyerEmail: "b@x.com", buyerName: "B",
      quantityKg: 15, pricePerKg: 50, deliveryCharge: 20, totalAmount: 770,
      status: "confirmed", paymentStatus: "paid", tranId: `o-${Date.now()}`, operatorEmail: email, farmName: "Farm",
    });
    const stats = await operatorDashboardStats(email);
    assert.equal(stats.totalBatches, 1);
    assert.equal(stats.openBatches, 1);
    assert.equal(stats.totalKgSold, 15);
    assert.equal(stats.totalRevenue, 790, "only VALID payments");

    const summary = await batchDashboardSummary(batch._id.toString(), email);
    assert.equal(summary.totalOrders, 1);
    assert.equal(summary.totalKgSold, 15);
    assert.equal(summary.kgRemaining, 80);
    assert.equal(summary.revenue, 790);
  });
});

describe("admin dashboard aggregation", () => {
  it("reports users, operators and revenue by category", async () => {
    const tag = Date.now();
    await User.create([
      { name: "A", email: `u-${tag}@x.com`, role: "user" },
      { name: "B", email: `o1-${tag}@x.com`, role: "operator", isVerified: true },
      { name: "C", email: `o2-${tag}@x.com`, role: "operator", isVerified: false },
    ]);
    const stats = await adminService.stats();
    assert.ok(stats.totalUsers >= 3);
    assert.ok(stats.totalOperators >= 2);
    assert.ok(stats.waitingForVerification >= 1);
    assert.ok(Array.isArray(stats.revenueByCategory));
  });
});
