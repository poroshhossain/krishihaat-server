import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { ConflictError, ForbiddenError, NotFoundError } from "../../errors/AppError.js";
import { paginationSchema, type PaginationQuery } from "../../utils/pagination.js";
import { Batch } from "../batch/batch.model.js";
import { orderService } from "./order.service.js";

const pageQuery = (res: Response): PaginationQuery =>
  (res.locals.validatedQuery ?? paginationSchema.parse({})) as PaginationQuery;

const scopeFor = (req: Request) => {
  const email = req.auth?.email ?? "";
  switch (req.auth?.role) {
    case "operator":
      return orderService.findByOperator(email);
    case "user":
      return orderService.findByBuyer(email);
    default:
      return orderService.findAll();
  }
};

export const orderController = {
  async create(req: Request, res: Response): Promise<Response> {
    if (req.auth?.role !== "user") {
      throw new ForbiddenError("Only buyers can place orders");
    }

    const { batchId, quantityKg } = req.body;
    const batch = await Batch.findById(batchId).exec();
    if (!batch) throw new NotFoundError("Batch not found");
    if (batch.status !== "open") {
      throw new ConflictError("Batch is not open for orders");
    }
    if (batch.harvestDate.getTime() <= Date.now()) {
      throw new ConflictError("Harvest date has passed");
    }
    if (batch.availableKg <= 0) {
      throw new ConflictError("Batch is sold out");
    }
    if (quantityKg < batch.minOrderKg) {
      throw new ConflictError(`Minimum order is ${batch.minOrderKg} kg`);
    }
    if (quantityKg > batch.availableKg) {
      throw new ConflictError(`Only ${batch.availableKg} kg are available`);
    }

    // Every money/identity field below is server-controlled; the client may
    // only supply the batch, quantity and delivery details.
    const order = await orderService.createForBuyer(
      {
        batchId: batch._id,
        batchTitle: batch.title,
        cropName: batch.cropName,
        image: batch.image,
        harvestDate: batch.harvestDate,
        operatorEmail: batch.operatorEmail,
        farmName: batch.farmName,
        quantityKg,
        pricePerKg: batch.pricePerKg,
        deliveryCharge: batch.deliveryCharge,
        buyerPhone: req.body.buyerPhone,
        deliveryAddress: req.body.deliveryAddress,
        deliveryDistrict: req.body.deliveryDistrict,
        tranId: `KH-${randomUUID()}`,
      },
      { name: req.auth.name, email: req.auth.email },
    );
    return res.status(201).json(order);
  },

  async findMine(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new ForbiddenError("Authentication required");
    return res.json(await orderService.findPageByBuyer(req.auth.email, pageQuery(res)));
  },

  async findBatchOrders(req: Request, res: Response): Promise<Response> {
    return res.json(await orderService.findPageByBatch(String(req.params.id), pageQuery(res)));
  },

  async findAll(req: Request, res: Response): Promise<Response> {
    return res.json(await scopeFor(req));
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const id = String(req.params.id);
    const order =
      req.auth?.role === "user"
        ? await orderService.findByIdForBuyer(id, req.auth.email)
        : await orderService.findById(id);
    if (!order) throw new NotFoundError("Order not found");
    if (req.auth?.role === "operator" && order.operatorEmail !== req.auth.email) {
      throw new NotFoundError("Order not found");
    }
    return res.json(order);
  },

  async updateStatus(req: Request, res: Response): Promise<Response> {
    const order = await orderService.updateById(String(req.params.id), {
      status: req.body.status,
    });
    if (!order) throw new NotFoundError("Order not found");
    return res.json(order);
  },
};
