import { APIError, createAuthMiddleware } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";

/**
 * Server-side password policy. Client-side rules are a convenience only; the
 * API must reject weak passwords even when called directly.
 */
export const passwordPolicy = (): BetterAuthPlugin => ({
  id: "krishihaat-password-policy",
  version: "1.0.0",
  hooks: {
    before: [
      {
        matcher: (context) => context.path === "/sign-up/email",
        handler: createAuthMiddleware(async (context) => {
          const password = context.body?.password;
          if (typeof password !== "string") return;
          if (password.length < 6) {
            throw new APIError("BAD_REQUEST", { message: "Password must be at least 6 characters" });
          }
          if (!/[A-Z]/.test(password)) {
            throw new APIError("BAD_REQUEST", {
              message: "Password must include at least one uppercase letter",
            });
          }
          if (!/[a-z]/.test(password)) {
            throw new APIError("BAD_REQUEST", {
              message: "Password must include at least one lowercase letter",
            });
          }
        }),
      },
    ],
  },
});
