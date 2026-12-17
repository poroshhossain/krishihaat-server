import { Schema, model, type Model, type Types } from "mongoose";
import { finiteNumber } from "../../utils/validators.js";

export const PAYMENT_CURRENCIES = ["BDT"] as const;

export const PAYMENT_STATUSES = ["VALID", "FAILED", "CANCELLED"] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface PaymentDoc {
  // _id: ObjectId is generated automatically by MongoDB/Mongoose.
  orderId: Types.ObjectId;
  batchId: Types.ObjectId;
  // Same as the order's tranId.
  tranId: string;
  // SSLCommerz validation ID (valid payments only).
  valId?: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  // Payment method returned by SSLCommerz, e.g. bKash, VISA.
  cardType?: string;
  // Copied for history and analytics.
  buyerEmail?: string;
  operatorEmail?: string;
  cropName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<PaymentDoc>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    batchId: { type: Schema.Types.ObjectId, ref: "Batch", required: true },
    tranId: { type: String, required: true, trim: true },
    valId: { type: String, trim: true },
    amount: { type: Number, required: true, min: 0, validate: finiteNumber },
    currency: {
      type: String,
      required: true,
      enum: [...PAYMENT_CURRENCIES],
      default: "BDT",
      trim: true,
    },
    status: {
      type: String,
      enum: [...PAYMENT_STATUSES],
      required: true,
    },
    cardType: { type: String, trim: true },
    buyerEmail: { type: String, trim: true },
    operatorEmail: { type: String, trim: true },
    cropName: { type: String, trim: true },
  },
  { timestamps: true },
);

paymentSchema.index({ tranId: 1 }, { unique: true, name: "tranId_1" });
paymentSchema.index({ orderId: 1 }, { name: "orderId_1" });
paymentSchema.index({ batchId: 1, status: 1 }, { name: "batchId_1_status_1" });
paymentSchema.index({ cropName: 1, createdAt: -1 }, { name: "cropName_1_createdAt_-1" });
paymentSchema.index({ status: 1, createdAt: -1 }, { name: "status_1_createdAt_-1" });
paymentSchema.index({ createdAt: -1 }, { name: "createdAt_-1" });

export const Payment: Model<PaymentDoc> = model<PaymentDoc>("Payment", paymentSchema);
