import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { hashPassword } from "better-auth/crypto";
import { config } from "../config/env.js";
import { Batch } from "../modules/batch/batch.model.js";
import { Crop, type CropCategory } from "../modules/crop/crop.model.js";
import { Order } from "../modules/order/order.model.js";
import { Payment } from "../modules/payment/payment.model.js";
import { User, type UserRole } from "../modules/user/user.model.js";

/** Deterministic 24-hex ObjectId so re-running the seed upserts the same docs. */
const seedId = (key: string): string =>
  createHash("sha256").update(`krishihaat-seed:${key}`).digest("hex").slice(0, 24);

const CROPS: Array<{ name: string; category: CropCategory; season: string }> = [
  { name: "Himsagar Mango", category: "Fruit", season: "May to July" },
  { name: "Khirsapati Mango", category: "Fruit", season: "June to August" },
  { name: "BRRI Dhan 28 Rice", category: "Rice & Grain", season: "November to April" },
  { name: "Boro Rice", category: "Rice & Grain", season: "January to May" },
  { name: "Green Chilli", category: "Vegetable", season: "Year round" },
  { name: "Cauliflower", category: "Vegetable", season: "November to February" },
  { name: "River Carp Fish", category: "Fish", season: "Year round" },
  { name: "Mustard Honey", category: "Honey & Dairy", season: "March to June" },
];

const OPERATORS = [
  {
    key: "operator-1",
    name: "Rahim Mango Growers",
    email: "operator1@krishihaat.test",
    farmName: "Barind Mango Growers",
    district: "Rajshahi",
    phone: "01711000001",
    address: "Barind, Rajshahi",
  },
  {
    key: "operator-2",
    name: "Karim Mixed Farm",
    email: "operator2@krishihaat.test",
    farmName: "Padma Mixed Farm",
    district: "Dhaka",
    phone: "01711000002",
    address: "Padma, Dhaka",
  },
];

const BUYERS = [
  { key: "buyer-1", name: "Buyer One", email: "buyer1@krishihaat.test", district: "Dhaka" },
  { key: "buyer-2", name: "Buyer Two", email: "buyer2@krishihaat.test", district: "Chattogram" },
  { key: "buyer-3", name: "Buyer Three", email: "buyer3@krishihaat.test", district: "Khulna" },
];

type BatchSeed = {
  key: string;
  crop: string;
  operator: (typeof OPERATORS)[number];
  title: string;
  district: string;
  harvestOffsetDays: number;
  totalKg: number;
  availableKg: number;
  pricePerKg: number;
  status: "open" | "dispatched" | "delivered" | "cancelled";
};

const BATCHES: BatchSeed[] = [
  {
    key: "batch-1",
    crop: "Himsagar Mango",
    operator: OPERATORS[0],
    title: "Rajshahi Himsagar early harvest",
    district: "Rajshahi",
    harvestOffsetDays: 20,
    totalKg: 100,
    availableKg: 60,
    pricePerKg: 60,
    status: "open",
  },
  {
    key: "batch-2",
    crop: "Khirsapati Mango",
    operator: OPERATORS[1],
    title: "Dhaka Khirsapati harvest",
    district: "Dhaka",
    harvestOffsetDays: 25,
    totalKg: 80,
    availableKg: 80,
    pricePerKg: 75,
    status: "open",
  },
  {
    key: "batch-3",
    crop: "BRRI Dhan 28 Rice",
    operator: OPERATORS[0],
    title: "Bogura paddy pre-order",
    district: "Bogura",
    harvestOffsetDays: 35,
    totalKg: 200,
    availableKg: 150,
    pricePerKg: 35,
    status: "open",
  },
  {
    key: "batch-4",
    crop: "Green Chilli",
    operator: OPERATORS[1],
    title: "Cumilla green chilli",
    district: "Cumilla",
    harvestOffsetDays: 15,
    totalKg: 120,
    availableKg: 120,
    pricePerKg: 45,
    status: "open",
  },
  {
    key: "batch-5",
    crop: "River Carp Fish",
    operator: OPERATORS[0],
    title: "Cox's Bazar carp batch",
    district: "Cox's Bazar",
    harvestOffsetDays: 10,
    totalKg: 50,
    availableKg: 0,
    pricePerKg: 180,
    status: "open",
  },
  {
    key: "batch-6",
    crop: "Mustard Honey",
    operator: OPERATORS[1],
    title: "Sylhet mustard honey",
    district: "Sylhet",
    harvestOffsetDays: 18,
    totalKg: 40,
    availableKg: 0,
    pricePerKg: 350,
    status: "open",
  },
  {
    key: "batch-7",
    crop: "Himsagar Mango",
    operator: OPERATORS[0],
    title: "Rajshahi Himsagar dispatched",
    district: "Rajshahi",
    harvestOffsetDays: -5,
    totalKg: 100,
    availableKg: 70,
    pricePerKg: 62,
    status: "dispatched",
  },
  {
    key: "batch-8",
    crop: "Cauliflower",
    operator: OPERATORS[1],
    title: "Dhaka cauliflower dispatched",
    district: "Dhaka",
    harvestOffsetDays: -3,
    totalKg: 90,
    availableKg: 60,
    pricePerKg: 40,
    status: "dispatched",
  },
  {
    key: "batch-9",
    crop: "Boro Rice",
    operator: OPERATORS[0],
    title: "Bogura Boro delivered",
    district: "Bogura",
    harvestOffsetDays: -30,
    totalKg: 150,
    availableKg: 120,
    pricePerKg: 38,
    status: "delivered",
  },
  {
    key: "batch-10",
    crop: "Mustard Honey",
    operator: OPERATORS[1],
    title: "Feni honey cancelled",
    district: "Feni",
    harvestOffsetDays: 12,
    totalKg: 60,
    availableKg: 60,
    pricePerKg: 320,
    status: "cancelled",
  },
];

const PAID_ORDER_SEEDS = [
  {
    key: "order-1",
    batch: BATCHES[0],
    buyer: BUYERS[0],
    quantityKg: 10,
    status: "confirmed" as const,
  },
  {
    key: "order-2",
    batch: BATCHES[0],
    buyer: BUYERS[1],
    quantityKg: 15,
    status: "confirmed" as const,
  },
  {
    key: "order-3",
    batch: BATCHES[1],
    buyer: BUYERS[2],
    quantityKg: 8,
    status: "confirmed" as const,
  },
  {
    key: "order-4",
    batch: BATCHES[2],
    buyer: BUYERS[0],
    quantityKg: 25,
    status: "confirmed" as const,
  },
  {
    key: "order-5",
    batch: BATCHES[6],
    buyer: BUYERS[1],
    quantityKg: 12,
    status: "dispatched" as const,
  },
  {
    key: "order-6",
    batch: BATCHES[8],
    buyer: BUYERS[2],
    quantityKg: 20,
    status: "delivered" as const,
  },
];

const cropByName = (name: string) => CROPS.find((crop) => crop.name === name);

const assertSeedAllowed = (): void => {
  if (config.nodeEnv === "production") {
    throw new Error("Refusing to seed: NODE_ENV=production");
  }
  if (process.env.SEED_ALLOW !== "true") {
    throw new Error("Refusing to seed: set SEED_ALLOW=true explicitly");
  }
};

const validateAdminEnv = (): { email: string; password: string } => {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("SEED_ADMIN_EMAIL must be a valid email address");
  }
  if (!password || password.length < 10) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 10 characters");
  }
  return { email: email.toLowerCase(), password };
};

export const runSeed = async (): Promise<Record<string, number>> => {
  assertSeedAllowed();
  const admin = validateAdminEnv();
  const now = new Date();

  const existingAdmin = await User.findOne({ email: admin.email }).exec();
  if (existingAdmin && existingAdmin.role !== "admin") {
    throw new Error(
      "SEED_ADMIN_EMAIL already exists with a non-admin role; resolve manually before seeding",
    );
  }

  // Reuse the existing admin's id when present so no duplicate admin is created.
  const adminId = existingAdmin
    ? (existingAdmin as unknown as { _id: { toString(): string } })._id.toString()
    : seedId(`admin:${admin.email}`);
  await User.updateOne(
    { _id: new mongoose.Types.ObjectId(adminId) },
    {
      $setOnInsert: {
        name: "KrishiHaat Admin",
        email: admin.email,
        emailVerified: true,
        role: "admin" as UserRole,
        isVerified: false,
      },
    },
    { upsert: true },
  ).exec();

  // Better Auth credential account shape: providerId/accountId/password.
  const passwordHash = await hashPassword(admin.password);
  await mongoose.connection.collection("account").updateOne(
    { userId: new mongoose.Types.ObjectId(adminId), providerId: "credential" },
    {
      $setOnInsert: {
        // BetterAuth stores account.userId as an ObjectId, matching user._id.
        userId: new mongoose.Types.ObjectId(adminId),
        providerId: "credential",
        accountId: adminId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  );

  for (const crop of CROPS) {
    await Crop.updateOne(
      { _id: new mongoose.Types.ObjectId(seedId(`crop:${crop.name}`)) },
      {
        $setOnInsert: {
          name: crop.name,
          category: crop.category,
          season: crop.season,
          description: `Seeded crop: ${crop.name}`,
          isActive: true,
        },
      },
      { upsert: true },
    ).exec();
  }

  const seedUsers = [
    ...OPERATORS.map((operator) => ({
      ...operator,
      role: "operator" as UserRole,
      farmNameValue: operator.farmName,
      phoneValue: operator.phone,
      addressValue: operator.address,
    })),
    ...BUYERS.map((buyer) => ({
      ...buyer,
      role: "user" as UserRole,
      farmNameValue: undefined,
      phoneValue: undefined,
      addressValue: undefined,
    })),
  ];

  for (const user of seedUsers) {
    await User.updateOne(
      { _id: new mongoose.Types.ObjectId(seedId(`user:${user.key}`)) },
      {
        $setOnInsert: {
          name: user.name,
          email: user.email,
          emailVerified: true,
          role: user.role,
          isVerified: user.role === "operator",
          farmName: user.farmNameValue,
          district: user.district,
          phone: user.phoneValue,
          address: user.addressValue,
        },
      },
      { upsert: true },
    ).exec();
  }

  const operatorByEmail = new Map(
    (await User.find({ role: "operator" }).select("email _id").lean().exec()).map((user) => [
      user.email,
      user._id,
    ]),
  );

  // Every seeded operator and buyer gets a BetterAuth credential account with
  // the same seed password, so all dummy users can sign in locally.
  for (const user of seedUsers) {
    const userId = seedId(`user:${user.key}`);
    await mongoose.connection.collection("account").updateOne(
      { userId: new mongoose.Types.ObjectId(userId), providerId: "credential" },
      {
        $setOnInsert: {
          userId: new mongoose.Types.ObjectId(userId),
          providerId: "credential",
          accountId: userId,
          password: passwordHash,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
  }

  for (const batch of BATCHES) {
    const crop = cropByName(batch.crop);
    if (!crop) throw new Error(`Seed crop missing: ${batch.crop}`);
    const cropId = seedId(`crop:${crop.name}`);
    await Batch.updateOne(
      { _id: new mongoose.Types.ObjectId(seedId(`batch:${batch.key}`)) },
      {
        $setOnInsert: {
          cropId: new mongoose.Types.ObjectId(cropId),
          operatorId: operatorByEmail.get(batch.operator.email),
          cropName: crop.name,
          category: crop.category,
          title: batch.title,
          description: `Seeded batch ${batch.key} from ${crop.name}`,
          image: "https://images.unsplash.com/photo-1592982537447-7440770cbfc9?auto=format&fit=crop&w=1200&q=80",
          district: batch.district,
          harvestDate: new Date(Date.now() + batch.harvestOffsetDays * 86400000),
          totalKg: batch.totalKg,
          availableKg: batch.availableKg,
          pricePerKg: batch.pricePerKg,
          minOrderKg: 5,
          deliveryCharge: 20,
          status: batch.status,
          operatorName: batch.operator.name,
          operatorEmail: batch.operator.email,
          farmName: batch.operator.farmName,
        },
      },
      { upsert: true },
    ).exec();
  }

  for (const order of PAID_ORDER_SEEDS) {
    const batch = order.batch;
    const crop = cropByName(batch.crop);
    const tranId = `KH-SEED-${order.key}`;
    await Order.updateOne(
      { _id: new mongoose.Types.ObjectId(seedId(`order:${order.key}`)) },
      {
        $setOnInsert: {
          batchId: new mongoose.Types.ObjectId(seedId(`batch:${batch.key}`)),
          batchTitle: batch.title,
          cropName: crop?.name ?? batch.crop,
          image: "https://images.unsplash.com/photo-1592982537447-7440770cbfc9?auto=format&fit=crop&w=1200&q=80",
          harvestDate: new Date(Date.now() + batch.harvestOffsetDays * 86400000),
          operatorEmail: batch.operator.email,
          farmName: batch.operator.farmName,
          buyerName: order.buyer.name,
          buyerEmail: order.buyer.email,
          buyerPhone: "01700000000",
          deliveryAddress: order.buyer.district,
          deliveryDistrict: order.buyer.district,
          quantityKg: order.quantityKg,
          pricePerKg: batch.pricePerKg,
          deliveryCharge: 20,
          totalAmount: order.quantityKg * batch.pricePerKg + 20,
          status: order.status,
          paymentStatus: "paid",
          tranId,
        },
      },
      { upsert: true },
    ).exec();

    await Payment.updateOne(
      { _id: new mongoose.Types.ObjectId(seedId(`payment:${order.key}`)) },
      {
        $setOnInsert: {
          orderId: new mongoose.Types.ObjectId(seedId(`order:${order.key}`)),
          batchId: new mongoose.Types.ObjectId(seedId(`batch:${batch.key}`)),
          tranId,
          provider: "stripe",
          checkoutSessionId: `cs_test_seed_${order.key}`,
          paymentIntentId: `pi_seed_${order.key}`,
          paidAt: now,
          amount: order.quantityKg * batch.pricePerKg + 20,
          currency: "bdt",
          status: "VALID",
          buyerEmail: order.buyer.email,
          operatorEmail: batch.operator.email,
          cropName: crop?.name ?? batch.crop,
        },
      },
      { upsert: true },
    ).exec();
  }

  for (const outcome of [
    { key: "failed", status: "FAILED" as const },
    { key: "cancelled", status: "CANCELLED" as const },
  ]) {
    // Create the referenced unpaid order so every payment points to a real order.
    await Order.updateOne(
      { _id: new mongoose.Types.ObjectId(seedId(`order:${outcome.key}`)) },
      {
        $setOnInsert: {
          batchId: new mongoose.Types.ObjectId(seedId("batch:batch-1")),
          batchTitle: BATCHES[0].title,
          cropName: CROPS[0].name,
          image: "https://images.unsplash.com/photo-1592982537447-7440770cbfc9?auto=format&fit=crop&w=1200&q=80",
          harvestDate: new Date(now.getTime() + BATCHES[0].harvestOffsetDays * 86400000),
          operatorEmail: OPERATORS[0].email,
          farmName: OPERATORS[0].farmName,
          buyerName: BUYERS[0].name,
          buyerEmail: BUYERS[0].email,
          buyerPhone: "01700000000",
          deliveryAddress: BUYERS[0].district,
          deliveryDistrict: BUYERS[0].district,
          quantityKg: 2,
          pricePerKg: BATCHES[0].pricePerKg,
          deliveryCharge: 20,
          totalAmount: 2 * BATCHES[0].pricePerKg + 20,
          status: "failed",
          paymentStatus: "unpaid",
          tranId: `KH-SEED-${outcome.key}`,
        },
      },
      { upsert: true },
    ).exec();

    await Payment.updateOne(
      { _id: new mongoose.Types.ObjectId(seedId(`payment:${outcome.key}`)) },
      {
        $setOnInsert: {
          orderId: new mongoose.Types.ObjectId(seedId(`order:${outcome.key}`)),
          batchId: new mongoose.Types.ObjectId(seedId("batch:batch-1")),
          tranId: `KH-SEED-${outcome.key}`,
          amount: 100,
          currency: "bdt",
          status: outcome.status,
          provider: "stripe",
          checkoutSessionId: `cs_test_seed_${outcome.key}`,
          buyerEmail: BUYERS[0].email,
          operatorEmail: OPERATORS[0].email,
          cropName: CROPS[0].name,
        },
      },
      { upsert: true },
    ).exec();
  }

  return {
    crops: CROPS.length,
    operators: OPERATORS.length,
    batches: BATCHES.length,
    paidOrders: PAID_ORDER_SEEDS.length,
    payments: PAID_ORDER_SEEDS.length + 2,
    admin: 1,
  };
};
