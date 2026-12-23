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
    name: { type: String, required: true, trim: true },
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

cropSchema.index({ name: 1 }, { unique: true, name: "name_1" });
cropSchema.index({ category: 1, isActive: 1 }, { name: "category_1_isActive_1" });
cropSchema.index({ isActive: 1, createdAt: -1 }, { name: "isActive_1_createdAt_-1" });

export const Crop: Model<CropDoc> = model<CropDoc>("Crop", cropSchema);
