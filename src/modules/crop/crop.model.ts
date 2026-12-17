import { Schema, model, type Model } from "mongoose";

export const CROP_CATEGORIES = [
  "Fruit",
  "Vegetable",
  "Rice & Grain",
  "Fish",
  "Honey & Dairy",
  "Spice",
] as const;

export type CropCategory = (typeof CROP_CATEGORIES)[number];

export interface CropDoc {
  // _id: ObjectId is generated automatically by MongoDB/Mongoose.
  name: string;
  category: CropCategory;
  image?: string;
  season?: string;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const cropSchema = new Schema<CropDoc>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    category: {
      type: String,
      required: true,
      enum: [...CROP_CATEGORIES],
      trim: true,
    },
    // Crop image URL.
    image: { type: String, trim: true },
    // e.g. "May to July".
    season: { type: String, trim: true },
    description: { type: String, trim: true },
    // Inactive crops cannot be used for new batches.
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const Crop: Model<CropDoc> = model<CropDoc>("Crop", cropSchema);
