import { z } from "zod";
import { CROP_CATEGORIES } from "./crop.model.js";

export const createCropSchema = z
  .object({
    name: z.string().min(1).max(120),
    category: z.enum(CROP_CATEGORIES),
    image: z.url().optional(),
    season: z.string().optional(),
    description: z.string().optional(),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const updateCropSchema = createCropSchema.partial();

export const listCropsQuerySchema = z
  .object({
    category: z.enum(CROP_CATEGORIES).optional(),
    isActive: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
  })
  .strict();

export type CropFilters = {
  category?: (typeof CROP_CATEGORIES)[number];
  isActive?: boolean;
};
