import { Schema, model, type Model } from "mongoose";

/** Processed Stripe webhook event ids, used for idempotent webhook handling. */
export interface StripeEventDoc {
  eventId: string;
  type: string;
  createdAt: Date;
}

const stripeEventSchema = new Schema<StripeEventDoc>(
  {
    eventId: { type: String, required: true, trim: true },
    type: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

stripeEventSchema.index({ eventId: 1 }, { unique: true, name: "eventId_1" });

export const StripeEvent: Model<StripeEventDoc> = model<StripeEventDoc>(
  "StripeEvent",
  stripeEventSchema,
);
