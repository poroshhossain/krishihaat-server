import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { ConflictError, ForbiddenError, NotFoundError } from "../../errors/AppError.js";
import { paginationSchema, type PaginationQuery } from "../../utils/pagination.js";
import { listMyOrdersQuerySchema, type ListMyOrdersQuery } from "./order.validation.js";
import { Batch } from "../batch/batch.model.js";
import { validateOrderRequest } from "./order.rules.js";
import { orderService } from "./order.service.js";

const pageQuery = (res: Response): PaginationQuery =>
  (res.locals.validatedQuery ?? paginationSchema.parse({})) as PaginationQuery;

const myOrdersQuery = (res: Response): ListMyOrdersQuery =>
  (res.locals.validatedQuery ?? listMyOrdersQuerySchema.parse({})) as ListMyOrdersQuery;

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

    const validation = validateOrderRequest(batch, quantityKg);
    if (!validation.ok) throw new ConflictError(validation.message);

    // Atomic reservation: concurrent orders can never oversell the same stock.
    // reservedKg holds pending kg; availableKg is reduced only on payment success.
    const reserved = await Batch.findOneAndUpdate(
      {
        _id: batch._id,
        status: "open",
        harvestDate: { $gt: new Date() },
        $expr: {
          $gte: [
            { $subtract: ["$availableKg", { $ifNull: ["$reservedKg", 0] }] },
            quantityKg,
          ],
        },
      },
      { $inc: { reservedKg: quantityKg } },
      { runValidators: true, returnDocument: "after" },
    ).exec();
    if (!reserved) {
      throw new ConflictError("Stock changed while placing your order. Please try again.");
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
        totalAmount: validation.total,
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
    return res.json(await orderService.findPageByBuyer(req.auth.email, myOrdersQuery(res)));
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
