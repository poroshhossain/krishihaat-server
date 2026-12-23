import type { UserRole } from "../user/user.model.js";

/** Minimal, authoritative identity used by every authorization decision. */
export interface AuthIdentity {
  role: UserRole;
  isVerified: boolean;
}

/** Verified operators (and admins) may create and manage batches. */
export const canManageBatches = (identity: AuthIdentity | null): boolean =>
  Boolean(
    identity &&
      (identity.role === "admin" || (identity.role === "operator" && identity.isVerified)),
  );

/** Operator-only areas exclude admins; use canManageBatches for shared areas. */
export const canAccessOperatorArea = (identity: AuthIdentity | null): boolean =>
  Boolean(identity && identity.role === "operator" && identity.isVerified);

export const canAccessAdminArea = (identity: AuthIdentity | null): boolean =>
  Boolean(identity && identity.role === "admin");

export const canAccessBuyerArea = (identity: AuthIdentity | null): boolean =>
  Boolean(identity && identity.role === "user");
