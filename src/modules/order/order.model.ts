import { Schema, model, type Model, type Types } from "mongoose";

export interface OrderDoc {
  buyer: string;
  batch: Types.ObjectId;
  quantity: number;
  totalPrice: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

const orderSchema = new Schema<OrderDoc>(
  {
    buyer: { type: String, required: true, trim: true },
    batch: { type: Schema.Types.ObjectId, ref: "Batch", required: true },
    quantity: { type: Number, required: true, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 },
    status: { type: String, default: "pending", trim: true },
  },
  { timestamps: true },
);

export const Order: Model<OrderDoc> = model<OrderDoc>("Order", orderSchema);
