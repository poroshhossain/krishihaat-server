import { z } from "zod";
import { BATCH_STATUSES } from "./batch.model.js";

/**
 * Operator identity and availableKg are server-controlled. Neither may be
 * accepted from a request body.
 */
export const createBatchSchema = z
  .object({
    cropId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    title: z.string().min(1),
    description: z.string().optional(),
    image: z.url().optional(),
    district: z.string().min(1),
    harvestDate: z.coerce.date(),
    totalKg: z.number().nonnegative(),
    pricePerKg: z.number().nonnegative(),
    minOrderKg: z.number().nonnegative(),
    deliveryCharge: z.number().nonnegative().default(0),
  })
  .strict();

export const updateBatchSchema = createBatchSchema.partial().extend({
  status: z.enum(BATCH_STATUSES).optional(),
});
