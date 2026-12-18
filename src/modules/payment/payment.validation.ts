import { z } from "zod";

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
