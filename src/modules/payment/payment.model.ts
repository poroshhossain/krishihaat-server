import { Schema, model, type Model, type Types } from "mongoose";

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
    tranId: { type: String, required: true, unique: true, trim: true },
    valId: { type: String, trim: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "BDT", trim: true },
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

export const Payment: Model<PaymentDoc> = model<PaymentDoc>(
  "Payment",
  paymentSchema,
);
