import { z } from "zod";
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

export const SORT_FIELDS = [
  "harvestDate",
  "createdAt",
  "pricePerKg",
  "availableKg",
  "title",
] as const;

export const listBatchesQuerySchema = z
  .object({
    search: z.string().max(100).optional(),
    cropId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/)
      .optional(),
    category: z.string().optional(),
    district: z.enum(BD_DISTRICTS).optional(),
    status: z.enum(BATCH_STATUSES).optional(),
    harvestFrom: z.coerce.date().optional(),
    harvestTo: z.coerce.date().optional(),
    minPrice: z.coerce.number().nonnegative().optional(),
    maxPrice: z.coerce.number().nonnegative().optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    sortBy: z.enum(SORT_FIELDS).default("harvestDate"),
    order: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export type ListBatchesQuery = z.infer<typeof listBatchesQuerySchema>;
