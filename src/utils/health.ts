import type { Request, Response } from "express";

/** Shared liveness handler for /health and /api/health. */
export const healthHandler = (_req: Request, res: Response): void => {
  res.status(200).json({ status: "ok" });
};
