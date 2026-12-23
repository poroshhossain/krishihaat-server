import { Schema, model, type Model, type Types } from "mongoose";
import { finiteNumber } from "../../utils/validators.js";

export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "dispatched",
  "delivered",
  "failed",
  "cancelled",
] as const;

export const PAYMENT_STATUSES = ["unpaid", "paid", "refund_pending"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderPaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface OrderDoc {
  // _id: ObjectId is generated automatically by MongoDB/Mongoose.
  batchId: Types.ObjectId;
  // Snapshots copied from the batch (Mixed in the design).
  batchTitle: string;
  cropName: string;
  image: string;
  harvestDate: Date;
  operatorEmail: string;
  farmName: string;
  // From the logged-in user.
  buyerName: string;
  buyerEmail: string;
  // From the order form.
  buyerPhone?: string;
  deliveryAddress?: string;
  deliveryDistrict?: string;
  quantityKg: number;
  pricePerKg: number;
  deliveryCharge: number;
  totalAmount: number;
  status: OrderStatus;
  paymentStatus: OrderPaymentStatus;
  tranId: string;
  createdAt: Date;
  updatedAt: Date;
}

const orderSchema = new Schema<OrderDoc>(
  {
    batchId: { type: Schema.Types.ObjectId, ref: "Batch", required: true },
    // Mixed snapshot fields copied from the batch at order time.
    batchTitle: { type: Schema.Types.Mixed, required: true },
    cropName: { type: Schema.Types.Mixed, required: true },
    image: { type: Schema.Types.Mixed },
    harvestDate: { type: Schema.Types.Mixed, required: true },
    operatorEmail: { type: String, required: true, trim: true },
    farmName: { type: String, required: true, trim: true },
    buyerName: { type: String, required: true, trim: true },
    buyerEmail: { type: String, required: true, trim: true },
    buyerPhone: { type: String, trim: true },
    deliveryAddress: { type: String, trim: true },
    deliveryDistrict: { type: String, trim: true },
    quantityKg: { type: Number, required: true, min: 0, validate: finiteNumber },
    pricePerKg: { type: Number, required: true, min: 0, validate: finiteNumber },
    deliveryCharge: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: finiteNumber,
    },
    // quantityKg x pricePerKg + deliveryCharge, calculated on the server.
    totalAmount: { type: Number, required: true, min: 0, validate: finiteNumber },
    status: {
      type: String,
      enum: [...ORDER_STATUSES],
      default: "pending",
    },
    paymentStatus: {
      type: String,
      enum: [...PAYMENT_STATUSES],
      default: "unpaid",
    },
    // Unique internal payment reference shared with Stripe metadata.
    tranId: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

// Never trust a client-supplied total: derive it from the batch prices.
orderSchema.pre("validate", function () {
  if (this.quantityKg !== undefined && this.pricePerKg !== undefined) {
    this.totalAmount = this.quantityKg * this.pricePerKg + (this.deliveryCharge ?? 0);
  }
});

orderSchema.index({ tranId: 1 }, { unique: true, name: "tranId_1" });
orderSchema.index({ batchId: 1, status: 1 }, { name: "batchId_1_status_1" });
orderSchema.index({ buyerEmail: 1, createdAt: -1 }, { name: "buyerEmail_1_createdAt_-1" });
orderSchema.index({ operatorEmail: 1, createdAt: -1 }, { name: "operatorEmail_1_createdAt_-1" });
orderSchema.index({ paymentStatus: 1, status: 1 }, { name: "paymentStatus_1_status_1" });
orderSchema.index({ createdAt: -1 }, { name: "createdAt_-1" });

export const Order: Model<OrderDoc> = model<OrderDoc>("Order", orderSchema);
