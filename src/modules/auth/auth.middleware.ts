import type { NextFunction, Request, RequestHandler, Response } from "express";
import { config } from "../../config/env.js";
import { ForbiddenError, UnauthorizedError } from "../../errors/AppError.js";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { User, type UserRole } from "../user/user.model.js";
import {
  canAccessAdminArea,
  canAccessBuyerArea,
  canAccessOperatorArea,
  canManageBatches,
} from "./auth.permissions.js";
import type { VerifiedToken } from "./auth.validation.js";
import { createTokenVerifier, type TokenVerifier } from "./auth.verifier.js";

export interface AuthUserRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isVerified: boolean;
  farmName?: string;
}

export interface AuthMiddlewares {
  verifyToken: RequestHandler;
  verifyUser: RequestHandler;
  /** Authenticate only when a Bearer header is present; public otherwise. */
  optionalAuth: RequestHandler;
  verifyBuyer: RequestHandler;
  verifyOperator: RequestHandler;
  verifyOperatorOrAdmin: RequestHandler;
  verifyAdmin: RequestHandler;
}

export interface AuthMiddlewareOptions {
  verifier?: TokenVerifier;
  findUserByEmail?: (email: string) => Promise<AuthUserRecord | null>;
}

const defaultFindUserByEmail = async (email: string): Promise<AuthUserRecord | null> => {
  const user = await User.findOne({ email: email.toLowerCase() }).exec();
  if (!user) return null;
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    isVerified: user.isVerified,
    farmName: user.farmName,
  };
};

export const createAuthMiddlewares = (options: AuthMiddlewareOptions = {}): AuthMiddlewares => {
  const verifier = options.verifier ?? createTokenVerifier(config.auth);
  const findUserByEmail = options.findUserByEmail ?? defaultFindUserByEmail;

  const verifyToken: RequestHandler = asyncHandler(
    async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      const header = _req.headers.authorization;
      if (!header?.startsWith("Bearer ")) {
        next(new UnauthorizedError("Bearer token required"));
        return;
      }
      const token = header.slice("Bearer ".length).trim();
      if (!token) {
        next(new UnauthorizedError("Bearer token required"));
        return;
      }
      try {
        res.locals.verifiedToken = await verifier(token);
        next();
      } catch {
        next(new UnauthorizedError("Invalid or expired token"));
      }
    },
  );

  const verifyUser: RequestHandler = asyncHandler(
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const claims = res.locals.verifiedToken as VerifiedToken | undefined;
      if (!claims) {
        next(new UnauthorizedError("Token verification required"));
        return;
      }
      // Identity comes from the verified token; role/verification come from DB.
      const user = await findUserByEmail(claims.email);
      if (!user) {
        next(new UnauthorizedError("Authenticated user not found"));
        return;
      }
      req.auth = {
        userId: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
        farmName: user.farmName,
      };
      next();
    },
  );

  const optionalAuth: RequestHandler = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.headers.authorization) {
      next();
      return;
    }
    verifyToken(req, res, (error?: unknown) => {
      if (error) {
        next(error);
        return;
      }
      verifyUser(req, res, next);
    });
  };

  const verifyBuyer: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (!canAccessBuyerArea(req.auth)) {
      next(new ForbiddenError("Buyer access required"));
      return;
    }
    next();
  };

  const verifyOperator: RequestHandler = (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (req.auth.role !== "operator") {
      next(new ForbiddenError("Operator access required"));
      return;
    }
    if (!canAccessOperatorArea(req.auth)) {
      next(new ForbiddenError("Operator account is not verified"));
      return;
    }
    next();
  };

  const verifyOperatorOrAdmin: RequestHandler = (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (!canManageBatches(req.auth)) {
      next(new ForbiddenError("Verified operator or admin access required"));
      return;
    }
    next();
  };

  const verifyAdmin: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (!canAccessAdminArea(req.auth)) {
      next(new ForbiddenError("Admin access required"));
      return;
    }
    next();
  };

  return {
    verifyToken,
    verifyUser,
    optionalAuth,
    verifyBuyer,
    verifyOperator,
    verifyOperatorOrAdmin,
    verifyAdmin,
  };
};

const middlewares = createAuthMiddlewares();

export const {
  verifyToken,
  verifyUser,
  optionalAuth,
  verifyBuyer,
  verifyOperator,
  verifyOperatorOrAdmin,
  verifyAdmin,
} = middlewares;
