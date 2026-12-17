import { z } from "zod";
import { BD_DISTRICTS } from "./user.model.js";

/** Role, email and isVerified are deliberately absent — no self-promotion. */
export const updateProfileSchema = z
  .object({
    name: z.string().min(1).optional(),
    phone: z.string().optional(),
    district: z.enum(BD_DISTRICTS).optional(),
    address: z.string().optional(),
    farmName: z.string().optional(),
    image: z.url().optional(),
  })
  .strict();

export const verifyOperatorSchema = z.object({ isVerified: z.literal(true) }).strict();
