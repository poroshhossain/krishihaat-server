import type { Request, Response } from "express";
import { ConflictError } from "../../errors/AppError.js";
import { batchService } from "./batch.service.js";
import { Crop } from "../crop/crop.model.js";

export const batchController = {
  async create(req: Request, res: Response): Promise<Response> {
    // Crop snapshot and operator identity are server-controlled.
    const crop = await Crop.findById(req.body.cropId).exec();
    if (!crop) return res.status(404).json({ message: "Crop not found" });
    if (!crop.isActive) {
      throw new ConflictError("Inactive crops cannot be used for new batches");
    }

    const batch = await batchService.create({
      ...req.body,
      cropName: crop.name,
      category: crop.category,
      operatorName: req.auth?.name ?? "",
      operatorEmail: req.auth?.email ?? "",
      farmName: req.auth?.farmName ?? "",
    });
    return res.status(201).json(batch);
  },

  async findAll(_req: Request, res: Response): Promise<Response> {
    const batches = await batchService.findAll();
    return res.json(batches);
  },

  async findMine(req: Request, res: Response): Promise<Response> {
    const batches = await batchService.findByOperator(req.auth?.email ?? "");
    return res.json(batches);
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.findById(String(req.params.id));
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    return res.json(batch);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const batch =
      req.auth?.role === "operator"
        ? await batchService.updateForOperator(String(req.params.id), req.body, req.auth.email)
        : await batchService.updateById(String(req.params.id), req.body);
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    return res.json(batch);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const batch =
      req.auth?.role === "operator"
        ? await batchService.deleteForOperator(String(req.params.id), req.auth.email)
        : await batchService.deleteById(String(req.params.id));
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    return res.json(batch);
  },
};
