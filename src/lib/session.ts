import { fromNodeHeaders } from "better-auth/node";
import type { Request } from "express";

import { getAuth } from "./auth.js";

/**
 * Server-side session retrieval for route handlers that need the current
 * Better Auth session. The browser-facing equivalent is
 * `GET /api/auth/get-session`.
 */
export const getSession = (req: Request) =>
  getAuth().api.getSession({ headers: fromNodeHeaders(req.headers) });

/** Returns the session or null; never throws for anonymous requests. */
export const getOptionalSession = async (req: Request) => {
  try {
    return await getSession(req);
  } catch {
    return null;
  }
};
