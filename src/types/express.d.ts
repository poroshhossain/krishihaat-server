import type { UserRole } from "../modules/user/user.model.js";

declare global {
  namespace Express {
    interface Request {
      /** Populated by the authenticate middleware in a later phase. */
      auth?: {
        userId: string;
        email: string;
        role: UserRole;
        isVerified: boolean;
      };
    }
  }
}

export {};
