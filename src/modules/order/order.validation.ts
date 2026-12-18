import { z } from "zod";
import { ORDER_STATUSES } from "./order.model.js";

/**
 * Buyer identity, prices, totals, statuses and tranId are all server-derived.
 * The client may only supply the batch, quantity and delivery details.
 */
export const createOrderSchema = z
  .object({
    batchId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    quantityKg: z.number().int().positive(),
    buyerPhone: z.string().optional(),
    deliveryAddress: z.string().optional(),
    deliveryDistrict: z.string().optional(),
  })
  .strict();

export const updateOrderStatusSchema = z.object({ status: z.enum(ORDER_STATUSES) }).strict();
