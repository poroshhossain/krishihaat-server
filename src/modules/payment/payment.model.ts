import { Schema, model, type Model, type Types } from "mongoose";
import { finiteNumber } from "../../utils/validators.js";

/** Stripe Checkout payment states. */
export const PAYMENT_STATUSES = ["PENDING", "VALID", "FAILED", "CANCELLED", "EXPIRED"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface PaymentDoc {
  // _id: ObjectId is generated automatically by MongoDB/Mongoose.
  orderId: Types.ObjectId;
  batchId: Types.ObjectId;
  /** Server-owned order reference (same as the order's tranId). */
  tranId: string;
  /** Payment provider — Stripe only. */
  provider: "stripe";
  checkoutSessionId?: string;
  paymentIntentId?: string;
  /** Stripe event id that produced the current state; prevents replay. */
  eventId?: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  paidAt?: Date;
  failureReason?: string;
  metadata?: Record<string, unknown>;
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
    provider: { type: String, enum: ["stripe"], required: true, default: "stripe" },
    checkoutSessionId: { type: String, trim: true },
    paymentIntentId: { type: String, trim: true },
    eventId: { type: String, trim: true },
    amount: { type: Number, required: true, min: 0, validate: finiteNumber },
    currency: { type: String, required: true, trim: true, lowercase: true },
    status: { type: String, enum: [...PAYMENT_STATUSES], required: true },
    paidAt: { type: Date },
    failureReason: { type: String, trim: true },
    metadata: { type: Schema.Types.Mixed },
    buyerEmail: { type: String, trim: true },
    operatorEmail: { type: String, trim: true },
    cropName: { type: String, trim: true },
  },
  { timestamps: true },
);

paymentSchema.index({ tranId: 1 }, { unique: true, name: "tranId_1" });
// Sparse unique indexes block duplicate Stripe transactions while allowing
// records that do not yet carry a session/intent/event id.
paymentSchema.index(
  { checkoutSessionId: 1 },
  { unique: true, sparse: true, name: "checkoutSessionId_1" },
);
paymentSchema.index(
  { paymentIntentId: 1 },
  { unique: true, sparse: true, name: "paymentIntentId_1" },
);
paymentSchema.index({ eventId: 1 }, { unique: true, sparse: true, name: "eventId_1" });
paymentSchema.index({ orderId: 1 }, { name: "orderId_1" });
paymentSchema.index({ batchId: 1, status: 1 }, { name: "batchId_1_status_1" });
paymentSchema.index({ currency: 1, status: 1, createdAt: -1 }, { name: "currency_1_status_1_createdAt_-1" });
paymentSchema.index({ status: 1, createdAt: -1 }, { name: "status_1_createdAt_-1" });
paymentSchema.index({ createdAt: -1 }, { name: "createdAt_-1" });

export const Payment: Model<PaymentDoc> = model<PaymentDoc>("Payment", paymentSchema);
