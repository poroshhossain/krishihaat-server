import { type Request, type Response } from "express";
import { cropService } from "./crop.service.js";

export const cropController = {
  async create(req: Request, res: Response): Promise<Response> {
    const crop = await cropService.create(req.body);
    return res.status(201).json(crop);
  },

  async findAll(_req: Request, res: Response): Promise<Response> {
    const crops = await cropService.findAll();
    return res.json(crops);
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const crop = await cropService.findById(String(req.params.id));
    if (!crop) return res.status(404).json({ message: "Crop not found" });
    return res.json(crop);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const crop = await cropService.updateById(String(req.params.id), req.body);
    if (!crop) return res.status(404).json({ message: "Crop not found" });
    return res.json(crop);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const crop = await cropService.deleteById(String(req.params.id));
    if (!crop) return res.status(404).json({ message: "Crop not found" });
    return res.json(crop);
  },
};
