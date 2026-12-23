import assert from "node:assert/strict";
import { verifyPassword } from "better-auth/crypto";
import mongoose from "mongoose";
import { after, before, describe, it } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server";
import { Batch } from "../modules/batch/batch.model.js";
import { Crop } from "../modules/crop/crop.model.js";
import { Order } from "../modules/order/order.model.js";
import { Payment } from "../modules/payment/payment.model.js";
import { User } from "../modules/user/user.model.js";
import { runSeed } from "./seed.service.js";

let mongod: MongoMemoryServer;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  process.env.SEED_ALLOW = "true";
  process.env.SEED_ADMIN_EMAIL = "admin-seed@krishihaat.test";
  process.env.SEED_ADMIN_PASSWORD = "a-very-long-seed-password";
});

after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.SEED_ALLOW;
  delete process.env.SEED_ADMIN_EMAIL;
  delete process.env.SEED_ADMIN_PASSWORD;
});

describe("idempotent seed", () => {
  it("creates the required dataset", async () => {
    const summary = await runSeed();
    assert.ok(summary.crops >= 8);
    assert.equal(summary.operators, 2);
    assert.ok(summary.batches >= 10);
    assert.ok(summary.paidOrders >= 5);
    assert.ok(summary.payments >= 6);

    assert.ok((await Crop.countDocuments()) >= 8);
    assert.equal(await User.countDocuments({ role: "operator", isVerified: true }), 2);
    assert.ok((await Batch.countDocuments()) >= 10);
    assert.ok((await Batch.countDocuments({ status: "open" })) > 0);
    assert.ok((await Batch.countDocuments({ status: "open", availableKg: 0 })) > 0);
    assert.ok((await Batch.countDocuments({ status: "dispatched" })) > 0);
    assert.ok((await Batch.countDocuments({ status: "delivered" })) > 0);
    assert.ok((await Order.countDocuments({ paymentStatus: "paid" })) >= 5);
    assert.ok((await Payment.countDocuments({ status: "VALID" })) >= 5);
    assert.ok((await Payment.countDocuments({ status: { $in: ["FAILED", "CANCELLED"] } })) >= 2);

    const admin = await User.findOne({ email: "admin-seed@krishihaat.test" });
    assert.equal(admin?.role, "admin");
    const account = await mongoose.connection.collection("account").findOne({
      userId: admin?._id,
      providerId: "credential",
    });
    assert.ok(account);
    assert.notEqual(account.password, "a-very-long-seed-password");
    assert.ok(String(account.password).length > 10);

    // Exactly one credential account per user, all with the seed password.
    const credentialAccounts = await mongoose.connection
      .collection("account")
      .find({ providerId: "credential" })
      .toArray();
    assert.equal(credentialAccounts.length, await User.countDocuments());
    const accountByUserId = new Map(
      credentialAccounts.map((entry) => [entry.userId.toString(), entry]),
    );
    for (const user of await User.find().select("_id").lean()) {
      const entry = accountByUserId.get(user._id.toString());
      assert.ok(entry, `missing credential account for ${user._id}`);
      assert.ok(
        await verifyPassword({
          hash: entry.password,
          password: "a-very-long-seed-password",
        }),
      );
    }
  });

  it("seeded relationships are consistent", async () => {
    const crops = await Crop.find().select("_id").lean();
    const users = await User.find().select("email").lean();
    const batches = await Batch.find().lean();
    const orders = await Order.find().lean();
    const payments = await Payment.find().lean();

    const cropIds = new Set(crops.map((crop) => crop._id.toString()));
    const emails = new Set(users.map((user) => user.email));
    const batchIds = new Set(batches.map((batch) => batch._id.toString()));
    const orderIds = new Set(orders.map((order) => order._id.toString()));

    for (const batch of batches) {
      assert.ok(cropIds.has(batch.cropId.toString()), "batch cropId must reference a crop");
      assert.ok(emails.has(batch.operatorEmail), "batch operatorEmail must reference a user");
    }
    for (const order of orders) {
      assert.ok(batchIds.has(order.batchId.toString()), "order batchId must reference a batch");
      assert.ok(emails.has(order.buyerEmail), "order buyerEmail must reference a user");
      assert.ok(emails.has(order.operatorEmail), "order operatorEmail must reference a user");
    }
    for (const payment of payments) {
      assert.ok(batchIds.has(payment.batchId.toString()), "payment batchId must reference a batch");
      if (payment.status === "VALID" || payment.status === "FAILED") {
        assert.ok(orderIds.has(payment.orderId.toString()), "payment orderId must reference an order");
      }
      assert.equal(payment.provider, "stripe");
      assert.equal(payment.currency, "bdt");
    }
    const paidOrders = orders.filter((order) => order.paymentStatus === "paid");
    const validPayments = payments.filter((payment) => payment.status === "VALID");
    assert.equal(paidOrders.length, validPayments.length);
    for (const order of paidOrders) {
      const match = validPayments.find((payment) => payment.tranId === order.tranId);
      assert.ok(match, `paid order ${order.tranId} must have a VALID payment`);
    }
  });

  it("does not overwrite existing documents on a second run", async () => {
    const crop = await Crop.findOne({ name: "Himsagar Mango" });
    assert.ok(crop);
    await Crop.updateOne({ _id: crop._id }, { $set: { isActive: false } });

    await runSeed();

    const after = await Crop.findById(crop._id);
    assert.equal(after?.isActive, false);
    assert.ok((await Crop.countDocuments()) >= 8);
    assert.ok((await Batch.countDocuments()) >= 10);
  });

  it("refuses to seed without explicit permission or safe admin credentials", async () => {
    const allowed = process.env.SEED_ALLOW;
    const password = process.env.SEED_ADMIN_PASSWORD;

    process.env.SEED_ALLOW = "false";
    await assert.rejects(() => runSeed(), /SEED_ALLOW/);

    process.env.SEED_ALLOW = "true";
    process.env.SEED_ADMIN_PASSWORD = "short";
    await assert.rejects(() => runSeed(), /at least 10 characters/);

    process.env.SEED_ALLOW = allowed;
    process.env.SEED_ADMIN_PASSWORD = password;
  });
});
