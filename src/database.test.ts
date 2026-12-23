import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { after, before, describe, it } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server";
import { batchService } from "./modules/batch/batch.service.js";
import { Batch } from "./modules/batch/batch.model.js";
import { Crop, CROP_CATEGORIES } from "./modules/crop/crop.model.js";
import { orderService } from "./modules/order/order.service.js";
import { Order } from "./modules/order/order.model.js";
import { Payment } from "./modules/payment/payment.model.js";
import { User, BD_DISTRICTS } from "./modules/user/user.model.js";

let mongod: MongoMemoryServer;
const tag = () => randomUUID().slice(0, 8);

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && (error as { code?: number }).code === 11000;

type Validatable = { validate(): Promise<unknown> };

const assertInvalid = async (doc: Validatable, field: string): Promise<void> => {
  await assert.rejects(
    () => doc.validate(),
    (error: unknown) => {
      const errors = (error as { errors?: Record<string, unknown> }).errors;
      return Boolean(errors?.[field]);
    },
  );
};

type IndexedModel = {
  collection: {
    indexes(): Promise<Array<{ name?: string; unique?: boolean }>>;
  };
};

const indexNames = async (model: IndexedModel): Promise<string[]> =>
  (await model.collection.indexes()).map((index) => index.name ?? "").sort();

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([User.init(), Crop.init(), Batch.init(), Order.init(), Payment.init()]);
});

after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe("database connection and collection inventory", () => {
  it("connects to MongoDB", () => {
    assert.equal(mongoose.connection.readyState, 1);
  });

  it("creates exactly the five application collections", async () => {
    const db = mongoose.connection.db;
    assert.ok(db);
    const collections = (await db.listCollections().toArray())
      .map((collection) => collection.name)
      .filter((name) => !name.startsWith("system."))
      .sort();

    assert.deepEqual(collections, [
      "batches",
      "crops",
      "orders",
      "payments",
      "user", // Better Auth's singular user collection = application users
    ]);
  });
});

describe("indexes", () => {
  it("indexes the user collection", async () => {
    const names = await indexNames(User);
    assert.ok(names.includes("email_1"));
    assert.ok(names.includes("role_1_isVerified_1"));
    assert.ok(names.includes("createdAt_-1"));
    const indexes = await User.collection.indexes();
    assert.equal(indexes.find((index) => index.name === "email_1")?.unique, true);
  });

  it("enforces a unique crop name", async () => {
    const names = await indexNames(Crop);
    assert.ok(names.includes("name_1"));
    assert.ok(names.includes("category_1_isActive_1"));
    assert.ok(names.includes("isActive_1_createdAt_-1"));
    const indexes = await Crop.collection.indexes();
    assert.equal(indexes.find((index) => index.name === "name_1")?.unique, true);
  });

  it("indexes batches, orders and payments", async () => {
    assert.deepEqual(
      await indexNames(Batch),
      [
        "cropId_1",
        "district_1_status_1",
        "harvestDate_1",
        "operatorEmail_1_createdAt_-1",
        "operatorId_1",
        "status_1_harvestDate_1",
        "_id_",
      ].sort(),
    );

    const orderNames = await indexNames(Order);
    for (const name of [
      "tranId_1",
      "batchId_1_status_1",
      "buyerEmail_1_createdAt_-1",
      "operatorEmail_1_createdAt_-1",
      "paymentStatus_1_status_1",
      "createdAt_-1",
    ]) {
      assert.ok(orderNames.includes(name), `missing order index ${name}`);
    }

    const paymentNames = await indexNames(Payment);
    for (const name of [
      "tranId_1",
      "orderId_1",
      "batchId_1_status_1",
      "checkoutSessionId_1",
      "paymentIntentId_1",
      "eventId_1",
      "currency_1_status_1_createdAt_-1",
      "status_1_createdAt_-1",
      "createdAt_-1",
    ]) {
      assert.ok(paymentNames.includes(name), `missing payment index ${name}`);
    }

    for (const model of [Order, Payment]) {
      const indexes = await model.collection.indexes();
      assert.equal(indexes.find((index) => index.name === "tranId_1")?.unique, true);
    }
  });
});

describe("schema validation", () => {
  it("validates users and reuses the Better Auth user collection", async () => {
    assert.equal(User.collection.collectionName, "user");
    assert.ok(BD_DISTRICTS.includes("Dhaka"));

    await assertInvalid(new User({ email: "no-name@example.com" }), "name");
    await assertInvalid(new User({ name: "Bad", email: "bad@example.com", role: "owner" }), "role");
    await assertInvalid(
      new User({ name: "Bad", email: "bad@example.com", district: "Atlantis" }),
      "district",
    );

    const user = await User.create({
      name: "Buyer",
      email: `buyer-${tag()}@example.com`,
    });
    assert.equal(user.role, "user");
    assert.equal(user.isVerified, false);
    assert.ok(user.createdAt instanceof Date);
  });

  it("requires a valid crop category and a unique name", async () => {
    assert.ok(CROP_CATEGORIES.includes("Fruit"));
    await assertInvalid(new Crop({ name: "X", category: "Meat" }), "category");

    const name = `Himsagar-${tag()}`;
    const crop = await Crop.create({ name, category: "Fruit" });
    assert.equal(crop.isActive, true);
    assert.ok(crop.createdAt instanceof Date);
    await assert.rejects(() => Crop.create({ name, category: "Fruit" }), isDuplicateKey);
  });

  it("validates batches, defaults stock and keeps refs", async () => {
    const crop = await Crop.create({ name: `Mango-${tag()}`, category: "Fruit" });
    const batchData = {
      cropId: crop._id,
      cropName: crop.name,
      category: crop.category,
      title: "Early harvest",
      district: "Rajshahi",
      harvestDate: new Date("2026-07-01T00:00:00.000Z"),
      totalKg: 100,
      pricePerKg: 50,
      minOrderKg: 5,
      deliveryCharge: 20,
      operatorName: "Operator",
      operatorEmail: "operator@example.com",
      farmName: "Barind Growers",
    };

    const batch = await Batch.create(batchData);
    assert.equal(batch.availableKg, batch.totalKg);
    assert.equal(batch.status, "open");
    assert.ok(batch.createdAt instanceof Date);

    await assertInvalid(new Batch({ ...batchData, availableKg: 101 }), "availableKg");
    await assertInvalid(new Batch({ ...batchData, pricePerKg: -1 }), "pricePerKg");
    await assertInvalid(new Batch({ ...batchData, status: "sold" }), "status");

    const populated = await Batch.findById(batch._id).populate("cropId");
    assert.equal((populated?.cropId as unknown as { name: string }).name, crop.name);
  });

  it("computes order totals, enforces enums and unique tranIds", async () => {
    const crop = await Crop.create({ name: `Order-Crop-${tag()}`, category: "Fruit" });
    const batch = await Batch.create({
      cropId: crop._id,
      cropName: crop.name,
      category: crop.category,
      title: "Batch for order",
      district: "Dhaka",
      harvestDate: new Date("2026-08-01T00:00:00.000Z"),
      totalKg: 50,
      pricePerKg: 50,
      minOrderKg: 5,
      deliveryCharge: 20,
      operatorName: "Operator",
      operatorEmail: "operator@example.com",
      farmName: "Farm",
    });
    const orderData = {
      batchId: batch._id,
      batchTitle: batch.title,
      cropName: batch.cropName,
      harvestDate: batch.harvestDate,
      operatorEmail: batch.operatorEmail,
      farmName: batch.farmName,
      buyerName: "Buyer",
      buyerEmail: "buyer@example.com",
      quantityKg: 10,
      pricePerKg: 50,
      deliveryCharge: 20,
      tranId: `KH-${tag()}`,
    };

    const order = await Order.create(orderData);
    assert.equal(order.totalAmount, 520);
    assert.equal(order.status, "pending");
    assert.equal(order.paymentStatus, "unpaid");
    assert.ok(order.createdAt instanceof Date);

    await assertInvalid(new Order({ ...orderData, status: "shipped" }), "status");
    await assertInvalid(new Order({ ...orderData, paymentStatus: "charged" }), "paymentStatus");
    await assert.rejects(() => Order.create(orderData), isDuplicateKey);

    const populated = await Order.findById(order._id).populate("batchId");
    assert.equal((populated?.batchId as unknown as { title: string }).title, batch.title);
  });

  it("scopes operator mutations and buyer reads", async () => {
    const crop = await Crop.create({ name: `Scope-${tag()}`, category: "Fruit" });
    const batchData = {
      cropId: crop._id,
      cropName: crop.name,
      category: crop.category,
      title: "Owned batch",
      district: "Dhaka",
      harvestDate: new Date("2026-10-01T00:00:00.000Z"),
      totalKg: 100,
      pricePerKg: 10,
      minOrderKg: 1,
      deliveryCharge: 0,
      operatorName: "Owner",
      operatorEmail: "owner@example.com",
      farmName: "Owner Farm",
    };
    const batch = await Batch.create(batchData);

    const foreignUpdate = await batchService.updateEditable(
      batch._id.toString(),
      { title: "Hacked" },
      "other@example.com",
    );
    assert.equal(foreignUpdate, null);
    const ownUpdate = await batchService.updateEditable(
      batch._id.toString(),
      { title: "Updated" },
      "owner@example.com",
    );
    assert.equal(ownUpdate?.title, "Updated");
    assert.equal((await batchService.findByOperator("other@example.com")).length, 0);

    const orderBase = {
      batchId: batch._id,
      batchTitle: batch.title,
      cropName: batch.cropName,
      harvestDate: batch.harvestDate,
      operatorEmail: batch.operatorEmail,
      farmName: batch.farmName,
      quantityKg: 5,
      pricePerKg: 10,
      deliveryCharge: 0,
    };
    const orderA = await Order.create({
      ...orderBase,
      buyerName: "Buyer A",
      buyerEmail: "buyer-a@example.com",
      tranId: `KH-${tag()}-a`,
    });
    const orderB = await Order.create({
      ...orderBase,
      buyerName: "Buyer B",
      buyerEmail: "buyer-b@example.com",
      tranId: `KH-${tag()}-b`,
    });

    assert.deepEqual(
      (await orderService.findByBuyer("buyer-a@example.com")).map((order) => order.tranId),
      [orderA.tranId],
    );
    assert.equal(
      await orderService.findByIdForBuyer(orderB._id.toString(), "buyer-a@example.com"),
      null,
    );
    assert.equal((await orderService.findByOperator("owner@example.com")).length, 2);
  });

  it("validates payments and enforces unique tranIds", async () => {
    const crop = await Crop.create({ name: `Pay-Crop-${tag()}`, category: "Fruit" });
    const batch = await Batch.create({
      cropId: crop._id,
      cropName: crop.name,
      category: crop.category,
      title: "Batch for payment",
      district: "Dhaka",
      harvestDate: new Date("2026-09-01T00:00:00.000Z"),
      totalKg: 50,
      pricePerKg: 10,
      minOrderKg: 5,
      deliveryCharge: 0,
      operatorName: "Operator",
      operatorEmail: "operator@example.com",
      farmName: "Farm",
    });
    const order = await Order.create({
      batchId: batch._id,
      batchTitle: batch.title,
      cropName: batch.cropName,
      harvestDate: batch.harvestDate,
      operatorEmail: batch.operatorEmail,
      farmName: batch.farmName,
      buyerName: "Buyer",
      buyerEmail: "buyer@example.com",
      quantityKg: 10,
      pricePerKg: 10,
      deliveryCharge: 0,
      tranId: `KH-${tag()}`,
    });
    const paymentData = {
      orderId: order._id,
      batchId: batch._id,
      tranId: order.tranId,
      amount: order.totalAmount,
      status: "VALID" as const,
      currency: "bdt",
      provider: "stripe" as const,
    };

    const payment = await Payment.create(paymentData);
    assert.equal(payment.currency, "bdt");
    assert.equal(payment.provider, "stripe");
    assert.ok(payment.createdAt instanceof Date);

    await assertInvalid(new Payment({ ...paymentData, status: "UNKNOWN" }), "status");
    await assertInvalid(new Payment({ ...paymentData, provider: "sslcommerz" }), "provider");
    await assert.rejects(() => Payment.create(paymentData), isDuplicateKey);

    const populated = await Payment.findById(payment._id).populate("orderId");
    assert.equal((populated?.orderId as unknown as { tranId: string }).tranId, order.tranId);
  });
});
