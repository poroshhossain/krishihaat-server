import type { Request, Response } from "express";
import { ForbiddenError } from "../../errors/AppError.js";
import { buyerDashboardStats } from "./user.dashboard.js";
import { userService } from "./user.service.js";

export const userController = {
  async getMe(req: Request, res: Response): Promise<Response> {
    const user = await userService.findById(req.auth?.userId ?? "");
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json(user);
  },

  async stats(req: Request, res: Response): Promise<Response> {
    if (req.auth?.role !== "user") throw new ForbiddenError("Buyer access required");
    return res.json(await buyerDashboardStats(req.auth.email));
  },

  async updateMe(req: Request, res: Response): Promise<Response> {
    const user = await userService.updateProfile(req.auth?.userId ?? "", req.body);
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json(user);
  },
};
