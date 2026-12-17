import type { Request, Response } from "express";
import { userService } from "./user.service.js";

export const userController = {
  async getMe(req: Request, res: Response): Promise<Response> {
    const user = await userService.findById(req.auth?.userId ?? "");
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json(user);
  },

  async updateMe(req: Request, res: Response): Promise<Response> {
    const user = await userService.updateProfile(req.auth?.userId ?? "", req.body);
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json(user);
  },

  async verifyOperator(req: Request, res: Response): Promise<Response> {
    const user = await userService.setVerification(String(req.params.id), req.body.isVerified);
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json(user);
  },
};
