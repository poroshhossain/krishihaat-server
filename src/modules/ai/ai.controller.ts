import { type Request, type Response } from "express";
import { aiService } from "./ai.service.js";

export const aiController = {
  async create(req: Request, res: Response): Promise<Response> {
    const insight = await aiService.create(req.body);
    return res.status(201).json(insight);
  },

  async findAll(_req: Request, res: Response): Promise<Response> {
    const insights = await aiService.findAll();
    return res.json(insights);
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const insight = await aiService.findById(String(req.params.id));
    if (!insight) return res.status(404).json({ message: "Insight not found" });
    return res.json(insight);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const insight = await aiService.updateById(String(req.params.id), req.body);
    if (!insight) return res.status(404).json({ message: "Insight not found" });
    return res.json(insight);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const insight = await aiService.deleteById(String(req.params.id));
    if (!insight) return res.status(404).json({ message: "Insight not found" });
    return res.json(insight);
  },
};
