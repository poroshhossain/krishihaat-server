import { z } from "zod";
import { BD_DISTRICTS } from "./user.model.js";

/**
 * Self-service profile update. Email, role, isVerified and all server-owned
 * fields are deliberately absent — they can never be changed by the client.
 */
export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(100).optional(),
    image: z.url("Profile photo must be a valid URL").optional(),
    phone: z.string().trim().min(7, "Enter a valid phone number").max(20).optional(),
    district: z.enum(BD_DISTRICTS).optional(),
    address: z.string().trim().max(300).optional(),
    // Only honoured for operators by the controller.
    farmName: z.string().trim().min(2).max(150).optional(),
  })
  .strict();

export const verifyOperatorSchema = z.object({ isVerified: z.literal(true) }).strict();
