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

/** Buyer order history: server-side pagination plus an optional status filter. */
export const listMyOrdersQuerySchema = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(9),
    status: z.enum(ORDER_STATUSES).optional(),
  })
  .strict();

export type ListMyOrdersQuery = z.infer<typeof listMyOrdersQuerySchema>;
