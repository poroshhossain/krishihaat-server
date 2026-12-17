import { type Request, type Response } from "express";
import { batchService } from "./batch.service.js";

export const batchController = {
  async create(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.create(req.body);
    return res.status(201).json(batch);
  },

  async findAll(_req: Request, res: Response): Promise<Response> {
    const batches = await batchService.findAll();
    return res.json(batches);
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.findById(String(req.params.id));
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    return res.json(batch);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.updateById(String(req.params.id), req.body);
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    return res.json(batch);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.deleteById(String(req.params.id));
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    return res.json(batch);
  },
};
