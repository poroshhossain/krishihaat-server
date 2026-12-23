import type { Request, Response } from "express";
import { ForbiddenError } from "../../errors/AppError.js";
import { buyerDashboardStats } from "./user.dashboard.js";
import { userService } from "./user.service.js";

/** Only these fields are ever written from a self-service profile update. */
const safeProfileFields = (body: Record<string, unknown>, role?: string) => {
  const data: Record<string, unknown> = {};
  for (const field of ["name", "image", "phone", "district", "address"] as const) {
    if (body[field] !== undefined) data[field] = body[field];
  }
  // Farm/group name is operator-only; other roles can never set it.
  if (role === "operator" && body.farmName !== undefined) data.farmName = body.farmName;
  return data;
};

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
    const data = safeProfileFields(req.body as Record<string, unknown>, req.auth?.role);
    const user = await userService.updateProfile(req.auth?.userId ?? "", data);
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json({
      id: (user as unknown as { _id: { toString(): string } })._id.toString(),
      name: user.name,
      email: user.email,
      image: user.image,
      role: user.role,
      phone: user.phone,
      district: user.district,
      address: user.address,
      farmName: user.farmName,
      isVerified: user.isVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
  },
};
