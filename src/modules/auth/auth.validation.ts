import { z } from "zod";
import { USER_ROLES } from "../user/user.model.js";

/** Claims we require from a signature-verified Better Auth JWT. */
export const verifiedTokenSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
});

export type VerifiedToken = z.infer<typeof verifiedTokenSchema>;

/**
 * Roles a member of the public may request at registration. `admin` is
 * deliberately excluded — it can only be created by the server seed/DB.
 */
export const PUBLIC_REGISTRATION_ROLES = ["user", "operator"] as const;

export const publicRoleSchema = z.enum(PUBLIC_REGISTRATION_ROLES);

/** Schema for the fields a public signup may influence (used for tests and docs). */
export const publicRegistrationSchema = z
  .object({
    name: z.string().min(2).max(100),
    email: z.email(),
    password: z.string().min(8).max(128),
    phone: z.string().min(7).max(20).optional(),
    district: z.string().optional(),
    address: z.string().max(300).optional(),
    role: publicRoleSchema.optional(),
    farmName: z.string().max(150).optional(),
  })
  .strict();

export const userRoleSchema = z.enum(USER_ROLES);

/** Fields that must never be accepted from a user-supplied profile update. */
export const PROTECTED_USER_FIELDS = ["role", "isVerified"] as const;
