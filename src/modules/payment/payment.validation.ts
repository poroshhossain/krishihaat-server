import { z } from "zod";
import { PAYMENT_STATUSES } from "./payment.model.js";

/** Buyer checkout request: only the order id is accepted from the client. */
export const checkoutSessionSchema = z
  .object({ orderId: z.string().regex(/^[0-9a-fA-F]{24}$/) })
  .strict();

/** Buyer payment history: server-side pagination plus optional status filter. */
export const listMyPaymentsQuerySchema = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(9),
    status: z.enum(PAYMENT_STATUSES).optional(),
  })
  .strict();

export type ListMyPaymentsQuery = z.infer<typeof listMyPaymentsQuerySchema>;
