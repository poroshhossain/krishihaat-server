import { BD_DISTRICTS } from "../user/user.model.js";
import { PROTECTED_USER_FIELDS, publicRoleSchema } from "./auth.validation.js";

type UnknownRecord = Record<string, unknown>;

/**
 * Normalizes any client-supplied role to a public-safe role. Unknown values
 * (including `admin`) silently become `user` — never an escalation.
 */
export const normalizeRegistrationRole = (value: unknown): "user" | "operator" =>
  publicRoleSchema.safeParse(value).data ?? "user";

const optionalText = (value: unknown, maxLength: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return undefined;
  return trimmed;
};

/**
 * Sanitizes user data on creation. Applies to email/password AND social
 * registration: Google never supplies a role, so both default to `user`.
 */
export const sanitizeRegistrationData = <T extends UnknownRecord>(data: T): T => {
  const requestedRole = normalizeRegistrationRole(data.role);
  const district = optionalText(data.district, 50);
  const phone = optionalText(data.phone, 20);
  const address = optionalText(data.address, 300);
  const farmName = requestedRole === "operator" ? optionalText(data.farmName, 150) : undefined;
  // An operator without a farm/group name is downgraded to a regular user.
  // Public signup can never create a privileged or incomplete operator record.
  const role = requestedRole === "operator" && farmName ? "operator" : "user";

  return {
    ...data,
    role,
    isVerified: false,
    phone,
    district: district && (BD_DISTRICTS as readonly string[]).includes(district) ? district : undefined,
    address,
    farmName,
  } as T;
};

/**
 * Removes privileged fields from any Better Auth `update-user` call. Role and
 * verification changes are only performed by server-side admin operations that
 * bypass this hook (see `admin.service.ts` / seed).
 */
export const stripProtectedUserFields = <T extends UnknownRecord>(data: T): T => {
  const safe = { ...data };
  for (const field of PROTECTED_USER_FIELDS) delete safe[field];
  return safe as T;
};
