import { z } from "zod";
import { BATCH_STATUSES } from "../batch/batch.model.js";
import { PAYMENT_STATUSES } from "../payment/payment.model.js";
import { USER_ROLES } from "../user/user.model.js";

const booleanParam = z.enum(["true", "false"]).transform((value) => value === "true");

export const listUsersQuerySchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    isVerified: booleanParam.optional(),
  })
  .strict();

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const verifyUserSchema = z.object({ isVerified: z.boolean() }).strict();

export const listBatchesQuerySchema = z
  .object({ status: z.enum(BATCH_STATUSES).optional() })
  .strict();

export type ListBatchesQuery = z.infer<typeof listBatchesQuerySchema>;

export const listPaymentsQuerySchema = z
  .object({ status: z.enum(PAYMENT_STATUSES).optional() })
  .strict();

export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
