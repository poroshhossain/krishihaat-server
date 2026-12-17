import { Schema, model, type Model } from "mongoose";

export interface CropDoc {
  name: string;
  category: string;
  season?: string;
  description?: string;
  createdAt: Date;
  updatedAt: Date;
}

const cropSchema = new Schema<CropDoc>(
  {
    name: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
    season: { type: String, trim: true },
    description: { type: String, trim: true },
  },
  { timestamps: true },
);

export const Crop: Model<CropDoc> = model<CropDoc>("Crop", cropSchema);
