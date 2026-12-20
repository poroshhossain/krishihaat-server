import { z } from "zod";
import { PAYMENT_STATUSES } from "./payment.model.js";

/** Buyer payment history: server-side pagination plus optional status filter. */
export const listMyPaymentsQuerySchema = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(50).default(9),
    status: z.enum(PAYMENT_STATUSES).optional(),
  })
  .strict();

export type ListMyPaymentsQuery = z.infer<typeof listMyPaymentsQuerySchema>;

export const initiatePaymentSchema = z
  .object({ orderId: z.string().regex(/^[0-9a-fA-F]{24}$/) })
  .strict();

/** Gateway callbacks contain many extra fields — only the used ones are typed. */
export const callbackSchema = z
  .object({
    val_id: z.string().optional(),
    tran_id: z.string().optional(),
    amount: z.union([z.string(), z.number()]).optional(),
    currency: z.string().optional(),
    status: z.string().optional(),
    card_type: z.string().optional(),
  })
  .passthrough();

export const successCallbackSchema = callbackSchema.extend({
  val_id: z.string().min(1),
});

export const failCallbackSchema = callbackSchema.extend({
  tran_id: z.string().min(1),
});

export const cancelCallbackSchema = failCallbackSchema;
