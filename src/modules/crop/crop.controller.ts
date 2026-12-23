import type { Request, Response } from "express";
import { ConflictError, NotFoundError } from "../../errors/AppError.js";
import { cropService } from "./crop.service.js";
import type { CropFilters } from "./crop.validation.js";

export const cropController = {
  async create(req: Request, res: Response): Promise<Response> {
    const crop = await cropService.create(req.body);
    return res.status(201).json(crop);
  },

  async findAll(req: Request, res: Response): Promise<Response> {
    const activeOnly = req.auth?.role !== "admin";
    const filters = (res.locals.validatedQuery ?? {}) as CropFilters;
    return res.json(await cropService.findAll(activeOnly, filters));
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const activeOnly = req.auth?.role !== "admin";
    const crop = await cropService.findById(String(req.params.id), activeOnly);
    if (!crop) throw new NotFoundError("Crop not found");
    return res.json(crop);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const crop = await cropService.updateById(String(req.params.id), req.body);
    if (!crop) throw new NotFoundError("Crop not found");
    return res.json(crop);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const id = String(req.params.id);
    if (await cropService.isUsedByBatch(id)) {
      throw new ConflictError("Crop is used by a batch and cannot be deleted");
    }
    const crop = await cropService.deleteById(id);
    if (!crop) throw new NotFoundError("Crop not found");
    return res.json(crop);
  },
};
