import type { Request, Response } from "express";
import { Types } from "mongoose";
import { ConflictError, ForbiddenError, NotFoundError } from "../../errors/AppError.js";
import { isObjectId } from "../../utils/objectId.js";
import { Crop } from "../crop/crop.model.js";
import { batchService } from "./batch.service.js";
import { batchDashboardSummary, operatorDashboardStats } from "./operator.dashboard.js";
import { listBatchesQuerySchema, type ListBatchesQuery } from "./batch.validation.js";

/** Ownership is taken from req.auth only — never from the request body. */
const operatorEmailFor = (req: Request): string | undefined =>
  req.auth?.role === "operator" ? req.auth.email : undefined;

export const batchController = {
  async create(req: Request, res: Response): Promise<Response> {
    const crop = await Crop.findById(req.body.cropId).exec();
    if (!crop) throw new NotFoundError("Crop not found");
    if (!crop.isActive) {
      throw new ConflictError("Inactive crops cannot be used for new batches");
    }

    const userId = req.auth?.userId ?? "";
    const batch = await batchService.create({
      ...req.body,
      cropName: crop.name,
      category: crop.category,
      // Identity and ownership come only from the verified session.
      operatorId: isObjectId(userId) ? new Types.ObjectId(userId) : undefined,
      operatorName: req.auth?.name ?? "",
      operatorEmail: req.auth?.email ?? "",
      // Some operators (e.g. Google sign-ups) have no farmName in their profile;
      // fall back to a non-empty label so batch creation never fails validation.
      farmName: req.auth?.farmName?.trim() || `${req.auth?.name?.trim() || "Independent"}'s Farm`,
      status: "open",
      availableKg: req.body.totalKg,
      reservedKg: 0,
    });
    return res.status(201).json(batch);
  },

  async findAll(req: Request, res: Response): Promise<Response> {
    const query = (res.locals.validatedQuery ??
      listBatchesQuerySchema.parse({})) as ListBatchesQuery;
    return res.json(await batchService.findAll(query));
  },

  async findMine(req: Request, res: Response): Promise<Response> {
    const email = req.auth?.email ?? "";
    const query = (res.locals.validatedQuery ?? {}) as { page?: number; limit?: number };
    return res.json(
      query.page !== undefined || query.limit !== undefined
        ? await batchService.findByOperatorPage(email, query.page ?? 1, query.limit ?? 9)
        : await batchService.findByOperator(email),
    );
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.findById(String(req.params.id));
    if (!batch) throw new NotFoundError("Batch not found");
    return res.json(batch);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.updateEditable(
      String(req.params.id),
      req.body,
      operatorEmailFor(req),
    );
    if (!batch) throw new NotFoundError("Batch not found");
    return res.json(batch);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.deleteIfUnused(String(req.params.id), operatorEmailFor(req));
    if (!batch) throw new NotFoundError("Batch not found");
    return res.json(batch);
  },

  async changeStatus(req: Request, res: Response): Promise<Response> {
    const batch = await batchService.changeStatus(
      String(req.params.id),
      req.body.status,
      operatorEmailFor(req),
    );
    if (!batch) throw new NotFoundError("Batch not found");
    return res.json(batch);
  },

  async findOrders(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new ForbiddenError("Operator or admin access required");
    return res.json(await batchService.findOrdersForBatch(String(req.params.id)));
  },

  async dashboardStats(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new ForbiddenError("Operator access required");
    return res.json(await operatorDashboardStats(req.auth.email));
  },

  async batchSummary(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new ForbiddenError("Operator access required");
    return res.json(
      await batchDashboardSummary(String(req.params.id), req.auth.email),
    );
  },

  async operatorStats(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new ForbiddenError("Operator access required");
    return res.json(await batchService.operatorStats(req.auth.email));
  },
};
