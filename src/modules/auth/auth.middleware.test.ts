import assert from "node:assert/strict";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { before, describe, it } from "node:test";
import { ForbiddenError, UnauthorizedError } from "../../errors/AppError.js";
import {
  createAuthMiddlewares,
  type AuthMiddlewares,
  type AuthUserRecord,
} from "./auth.middleware.js";
import { createTokenVerifier, parseVerifiedPayload, type TokenVerifier } from "./auth.verifier.js";

const ISSUER = "https://auth.example";
const AUDIENCE = "https://auth.example";

let verifier: TokenVerifier;
let middlewares: AuthMiddlewares;
let signWith: (
  claims: Record<string, unknown>,
  options?: { issuer?: string; audience?: string; expiresIn?: string | number },
) => Promise<string>;
let signWrongAlgorithm: (claims: Record<string, unknown>) => Promise<string>;

const users: Record<string, AuthUserRecord> = {
  "buyer@example.com": {
    id: "buyer-id",
    name: "Buyer",
    email: "buyer@example.com",
    role: "user",
    isVerified: false,
  },
  "operator@example.com": {
    id: "operator-id",
    name: "Operator",
    email: "operator@example.com",
    role: "operator",
    isVerified: true,
    farmName: "Barind Growers",
  },
  "unverified@example.com": {
    id: "unverified-id",
    name: "New Operator",
    email: "unverified@example.com",
    role: "operator",
    isVerified: false,
  },
  "admin@example.com": {
    id: "admin-id",
    name: "Admin",
    email: "admin@example.com",
    role: "admin",
    isVerified: false,
  },
};

before(async () => {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
    crv: "Ed25519",
  });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-key";
  publicJwk.alg = "EdDSA";
  const jwks: JSONWebKeySet = { keys: [publicJwk] };

  verifier = createTokenVerifier(
    {
      jwksUrl: "https://auth.example/api/auth/jwks",
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["EdDSA"],
    },
    createLocalJWKSet(jwks),
  );
  middlewares = createAuthMiddlewares({
    verifier,
    findUserByEmail: async (email) => users[email] ?? null,
  });

  signWith = async (claims, options = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
      .setSubject(String(claims.sub))
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience ?? AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? "15m")
      .sign(privateKey);

  signWrongAlgorithm = async (claims) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(String(claims.sub))
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(new TextEncoder().encode("a-shared-secret"));
});

const createContext = (authorization?: string, body?: Record<string, unknown>) => {
  const req = {
    headers: authorization ? { authorization } : {},
    body: body ?? {},
  } as unknown as Request;
  const locals: Record<string, unknown> = {};
  const res = { locals } as Response;
  const errors: unknown[] = [];
  const next = ((error?: unknown): void => {
    if (error !== undefined) errors.push(error);
  }) as NextFunction;
  return { req, res, next, errors, locals };
};

const run = async (handler: RequestHandler, context: ReturnType<typeof createContext>) => {
  await new Promise<void>((resolve) => {
    const wrappedNext = ((error?: unknown): void => {
      context.next(error);
      resolve();
    }) as NextFunction;
    handler(context.req, context.res, wrappedNext);
  });
};

const tokenFor = (email: string) => signWith({ sub: `id-${email}`, email });

describe("JWT verifier", () => {
  it("rejects verified payloads without sub/email", () => {
    assert.throws(() => parseVerifiedPayload({ sub: "only-id" }));
  });

  it("lowercases the verified email", async () => {
    const token = await signWith({ sub: "id", email: "BUYER@EXAMPLE.COM" });
    const claims = await verifier(token);
    assert.equal(claims.email, "buyer@example.com");
  });
});

describe("verifyToken", () => {
  it("accepts a valid Better Auth JWT", async () => {
    const context = createContext(`Bearer ${await tokenFor("buyer@example.com")}`);
    await run(middlewares.verifyToken, context);
    assert.deepEqual(context.errors, []);
    const claims = context.locals.verifiedToken as { email: string };
    assert.equal(claims.email, "buyer@example.com");
  });

  it("rejects missing or malformed Authorization headers", async () => {
    for (const header of [undefined, "Token abc", "Bearer "]) {
      const context = createContext(header);
      await run(middlewares.verifyToken, context);
      assert.ok(context.errors[0] instanceof UnauthorizedError);
      assert.equal(context.errors.length, 1);
    }
  });

  it("rejects expired tokens, wrong issuer/audience and disallowed algorithms", async () => {
    const cases = [
      await signWith({ sub: "id", email: "buyer@example.com" }, { expiresIn: -10 }),
      await signWith({ sub: "id", email: "buyer@example.com" }, { issuer: "https://evil.example" }),
      await signWith(
        { sub: "id", email: "buyer@example.com" },
        { audience: "https://evil.example" },
      ),
      await signWrongAlgorithm({ sub: "id", email: "buyer@example.com" }),
    ];
    for (const token of cases) {
      const context = createContext(`Bearer ${token}`);
      await run(middlewares.verifyToken, context);
      assert.ok(context.errors[0] instanceof UnauthorizedError);
    }
  });

  it("rejects a token without an email claim", async () => {
    const token = await signWith({ sub: "id-only" });
    const context = createContext(`Bearer ${token}`);
    await run(middlewares.verifyToken, context);
    assert.ok(context.errors[0] instanceof UnauthorizedError);
  });
});

describe("verifyUser", () => {
  const verify = async (email: string, body?: Record<string, unknown>) => {
    const context = createContext(undefined, body);
    context.locals.verifiedToken = { sub: `id-${email}`, email };
    await run(middlewares.verifyUser, context);
    return context;
  };

  it("requires verifyToken to have run", async () => {
    const context = createContext();
    await run(middlewares.verifyUser, context);
    assert.ok(context.errors[0] instanceof UnauthorizedError);
  });

  it("rejects when the DB user no longer exists", async () => {
    const context = await verify("missing@example.com");
    assert.ok(context.errors[0] instanceof UnauthorizedError);
  });

  it("attaches safe DB data and ignores body/token role claims", async () => {
    const context = await verify("buyer@example.com", {
      role: "admin",
      email: "attacker@example.com",
    });
    assert.deepEqual(context.errors, []);
    assert.deepEqual(context.req.auth, {
      userId: "buyer-id",
      name: "Buyer",
      email: "buyer@example.com",
      role: "user",
      isVerified: false,
      farmName: undefined,
    });
  });
});

describe("role guards", () => {
  const withRole = (email: string) => {
    const context = createContext();
    const user = users[email];
    context.req.auth = user
      ? {
          userId: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          isVerified: user.isVerified,
        }
      : undefined;
    return context;
  };

  it("verifyOperator allows only verified operators", async () => {
    for (const email of ["buyer@example.com", "unverified@example.com"]) {
      const context = withRole(email);
      await run(middlewares.verifyOperator, context);
      assert.ok(context.errors[0] instanceof ForbiddenError);
    }
    const allowed = withRole("operator@example.com");
    await run(middlewares.verifyOperator, allowed);
    assert.deepEqual(allowed.errors, []);
  });

  it("verifyBuyer allows only the buyer role", async () => {
    for (const email of ["operator@example.com", "admin@example.com"]) {
      const context = withRole(email);
      await run(middlewares.verifyBuyer, context);
      assert.ok(context.errors[0] instanceof ForbiddenError);
    }
    const buyer = withRole("buyer@example.com");
    await run(middlewares.verifyBuyer, buyer);
    assert.deepEqual(buyer.errors, []);
  });

  it("verifyOperatorOrAdmin also allows admins", async () => {
    const context = withRole("admin@example.com");
    await run(middlewares.verifyOperatorOrAdmin, context);
    assert.deepEqual(context.errors, []);
  });

  it("verifyAdmin rejects non-admins", async () => {
    for (const email of ["buyer@example.com", "operator@example.com"]) {
      const context = withRole(email);
      await run(middlewares.verifyAdmin, context);
      assert.ok(context.errors[0] instanceof ForbiddenError);
    }
    const admin = withRole("admin@example.com");
    await run(middlewares.verifyAdmin, admin);
    assert.deepEqual(admin.errors, []);
  });

  it("all guards reject unauthenticated requests with 401", async () => {
    for (const guard of [
      middlewares.verifyOperator,
      middlewares.verifyOperatorOrAdmin,
      middlewares.verifyAdmin,
    ]) {
      const context = createContext();
      await run(guard, context);
      const error = context.errors[0] as UnauthorizedError;
      assert.ok(error instanceof UnauthorizedError);
      assert.equal(error.statusCode, 401);
    }
  });
});
