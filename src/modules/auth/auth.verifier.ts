import {
  createRemoteJWKSet,
  jwtVerify,
  type JWSAlgorithm,
  type JWTVerifyGetKey,
  type JWTPayload,
} from "jose";
import type { AuthConfig } from "../../config/env.js";
import { verifiedTokenSchema, type VerifiedToken } from "./auth.validation.js";

export type TokenVerifier = (token: string) => Promise<VerifiedToken>;

export type VerifierConfig = Pick<AuthConfig, "jwksUrl" | "issuer" | "audience" | "algorithms">;

export const parseVerifiedPayload = (payload: JWTPayload): VerifiedToken => {
  const parsed = verifiedTokenSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("Verified JWT is missing required claims (sub, email)");
  }
  return { ...parsed.data, email: parsed.data.email.toLowerCase() };
};

/**
 * Verifies Better Auth JWT plugin tokens using its published JWKS.
 * Signature, issuer, audience, expiration and the algorithm allowlist are all
 * checked by `jose`; no shared secret or manual decoding is involved.
 */
export const createTokenVerifier = (
  config: VerifierConfig,
  getKey?: JWTVerifyGetKey,
): TokenVerifier => {
  const keyResolver = getKey ?? createRemoteJWKSet(new URL(config.jwksUrl));

  return async (token: string): Promise<VerifiedToken> => {
    const { payload } = await jwtVerify(token, keyResolver, {
      issuer: config.issuer,
      audience: config.audience,
      algorithms: config.algorithms as JWSAlgorithm[],
    });
    return parseVerifiedPayload(payload);
  };
};
