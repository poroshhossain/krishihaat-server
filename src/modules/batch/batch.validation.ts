import { z } from "zod";
import { CROP_CATEGORIES } from "../crop/crop.model.js";
import { BD_DISTRICTS } from "../user/user.model.js";
import { BATCH_STATUSES } from "./batch.model.js";

/**
 * Operator identity and availableKg are server-controlled. Neither may be
 * accepted from a request body.
 */
export const createBatchSchema = z
  .object({
    cropId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    title: z.string().min(3).max(200),
    description: z.string().min(10),
    image: z.url(),
    district: z.enum(BD_DISTRICTS),
    harvestDate: z.coerce
      .date()
      .refine((date) => date.getTime() > Date.now(), "Harvest date must be in the future"),
    totalKg: z.number().positive(),
    pricePerKg: z.number().positive(),
    minOrderKg: z.number().positive(),
    deliveryCharge: z.number().nonnegative().default(0),
  })
  .strict();

export const updateBatchSchema = createBatchSchema.partial().omit({ cropId: true });

export const updateBatchStatusSchema = z.object({ status: z.enum(BATCH_STATUSES) }).strict();

export const BATCH_SORTS = ["price-asc", "price-desc", "harvest-asc", "latest"] as const;

/** Challenge 1/3: only these query params are accepted on the public list. */
/** Optional paging for `/api/batches/mine`; without it the full array is returned. */
export const mineBatchesQuerySchema = z
  .object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(50).optional(),
  })
  .strict();

export const listBatchesQuerySchema = z
  .object({
    search: z.string().max(100).optional(),
    category: z.enum(CROP_CATEGORIES).optional(),
    district: z.enum(BD_DISTRICTS).optional(),
    sort: z.enum(BATCH_SORTS).default("harvest-asc"),
  inStock: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(9),
  })
  .strict();

export type ListBatchesQuery = z.infer<typeof listBatchesQuerySchema>;
