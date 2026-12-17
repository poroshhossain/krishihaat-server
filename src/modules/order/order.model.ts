import { Schema, model, type Model, type Types } from "mongoose";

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
    batchTitle: { type: Schema.Types.Mixed },
    cropName: { type: Schema.Types.Mixed },
    image: { type: Schema.Types.Mixed },
    harvestDate: { type: Schema.Types.Mixed },
    operatorEmail: { type: String, trim: true },
    farmName: { type: String, trim: true },
    buyerName: { type: String, required: true, trim: true },
    buyerEmail: { type: String, required: true, trim: true },
    buyerPhone: { type: String, trim: true },
    deliveryAddress: { type: String, trim: true },
    deliveryDistrict: { type: String, trim: true },
    quantityKg: { type: Number, required: true, min: 0 },
    pricePerKg: { type: Number, required: true, min: 0 },
    deliveryCharge: { type: Number, required: true, min: 0, default: 0 },
    // quantityKg x pricePerKg + deliveryCharge, calculated on the server.
    totalAmount: { type: Number, required: true, min: 0 },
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
    // Unique transaction ID sent to SSLCommerz.
    tranId: { type: String, required: true, unique: true, trim: true },
  },
  { timestamps: true },
);

// Never trust a client-supplied total: derive it from the batch prices.
orderSchema.pre("validate", function () {
  if (this.quantityKg !== undefined && this.pricePerKg !== undefined) {
    this.totalAmount =
      this.quantityKg * this.pricePerKg + (this.deliveryCharge ?? 0);
  }
});

export const Order: Model<OrderDoc> = model<OrderDoc>("Order", orderSchema);
