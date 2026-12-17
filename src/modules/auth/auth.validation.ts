import { z } from "zod";

/** Claims we require from a signature-verified Better Auth JWT. */
export const verifiedTokenSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
});

export type VerifiedToken = z.infer<typeof verifiedTokenSchema>;
