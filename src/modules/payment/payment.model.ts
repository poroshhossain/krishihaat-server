import { Schema, model, type Model, type Types } from "mongoose";

export interface PaymentDoc {
  order: Types.ObjectId;
  amount: number;
  method: string;
  status: string;
  transactionId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<PaymentDoc>(
  {
    order: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, required: true, trim: true },
    status: { type: String, default: "pending", trim: true },
    transactionId: { type: String, trim: true },
  },
  { timestamps: true },
);

export const Payment: Model<PaymentDoc> = model<PaymentDoc>(
  "Payment",
  paymentSchema,
);
