import { Schema, model, type Model, type Types } from "mongoose";
import { finiteNumber } from "../../utils/validators.js";

export const BATCH_STATUSES = ["open", "dispatched", "delivered", "cancelled"] as const;

export type BatchStatus = (typeof BATCH_STATUSES)[number];

export interface BatchDoc {
  // _id: ObjectId is generated automatically by MongoDB/Mongoose.
  cropId: Types.ObjectId;
  // Server-owned operator identity from the authenticated session.
  operatorId?: Types.ObjectId;
  // Snapshot copied from the crop at creation time.
  cropName: string;
  category: string;
  title: string;
  description?: string;
  image?: string;
  district: string;
  // Orders close on this date.
  harvestDate: Date;
  totalKg: number;
  availableKg: number;
  /** Quantity held by pending unpaid orders; not yet deducted from availableKg. */
  reservedKg: number;
  pricePerKg: number;
  minOrderKg: number;
  deliveryCharge: number;
  status: BatchStatus;
  // Copied from the logged-in operator.
  operatorName: string;
  operatorEmail: string;
  farmName: string;
  createdAt: Date;
  updatedAt: Date;
}

const batchSchema = new Schema<BatchDoc>(
  {
    cropId: { type: Schema.Types.ObjectId, ref: "Crop", required: true },
    operatorId: { type: Schema.Types.ObjectId, ref: "User" },
    cropName: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    image: { type: String, trim: true },
    district: { type: String, required: true, trim: true },
    harvestDate: { type: Date, required: true },
    totalKg: { type: Number, required: true, min: 0, validate: finiteNumber },
    // Starts equal to totalKg; reduced after each validated payment.
    availableKg: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: function (value: number): boolean {
          if (!Number.isFinite(value)) return false;
          const context = this as unknown as {
            totalKg?: number;
            getUpdate?: () => Record<string, unknown>;
          };
          let totalKg = context.totalKg;
          // During findOneAndUpdate validation, `this` is the Query, not a doc.
          if (totalKg === undefined && typeof context.getUpdate === "function") {
            const update = context.getUpdate();
            const set = update.$set as Record<string, unknown> | undefined;
            const candidate = set?.totalKg ?? update.totalKg;
            if (typeof candidate === "number") totalKg = candidate;
          }
          return totalKg === undefined ? true : value <= totalKg;
        },
        message: "availableKg must be finite and cannot exceed totalKg",
      },
    },
    reservedKg: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: {
        validator(this: unknown, value: number): boolean {
          const totalKg = (this as { totalKg?: number }).totalKg;
          return Number.isFinite(value) && (totalKg === undefined || value <= totalKg);
        },
        message: "reservedKg must be finite and cannot exceed totalKg",
      },
    },
    pricePerKg: { type: Number, required: true, min: 0, validate: finiteNumber },
    minOrderKg: { type: Number, required: true, min: 0, validate: finiteNumber },
    // Flat delivery charge per order in BDT.
    deliveryCharge: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: finiteNumber,
    },
    status: {
      type: String,
      enum: [...BATCH_STATUSES],
      default: "open",
    },
    operatorName: { type: String, required: true, trim: true },
    operatorEmail: { type: String, required: true, trim: true },
    farmName: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

// A new batch always starts with all of its kg available.
batchSchema.pre("validate", function () {
  if (this.availableKg === undefined && this.totalKg !== undefined) {
    this.availableKg = this.totalKg;
  }
});

batchSchema.index({ cropId: 1 }, { name: "cropId_1" });
batchSchema.index({ operatorId: 1 }, { name: "operatorId_1" });
batchSchema.index({ status: 1, harvestDate: 1 }, { name: "status_1_harvestDate_1" });
batchSchema.index({ operatorEmail: 1, createdAt: -1 }, { name: "operatorEmail_1_createdAt_-1" });
batchSchema.index({ district: 1, status: 1 }, { name: "district_1_status_1" });
batchSchema.index({ harvestDate: 1 }, { name: "harvestDate_1" });

export const Batch: Model<BatchDoc> = model<BatchDoc>("Batch", batchSchema);
