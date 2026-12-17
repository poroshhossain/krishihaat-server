import type { UserRole } from "../modules/user/user.model.js";

declare global {
  namespace Express {
    interface Request {
      /** Safe identity loaded from the DB by verifyUser (never from request body). */
      auth?: {
        userId: string;
        name: string;
        email: string;
        role: UserRole;
        isVerified: boolean;
        farmName?: string;
      };
    }
  }
}

export {};
