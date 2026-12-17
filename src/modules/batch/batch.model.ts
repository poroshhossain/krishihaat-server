import { Schema, model, type Model, type Types } from "mongoose";

export interface BatchDoc {
  crop: Types.ObjectId;
  farmer: string;
  quantity: number;
  unit: string;
  harvestDate?: Date;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

const batchSchema = new Schema<BatchDoc>(
  {
    crop: { type: Schema.Types.ObjectId, ref: "Crop", required: true },
    farmer: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, default: "kg", trim: true },
    harvestDate: { type: Date },
    status: { type: String, default: "available", trim: true },
  },
  { timestamps: true },
);

export const Batch: Model<BatchDoc> = model<BatchDoc>("Batch", batchSchema);
