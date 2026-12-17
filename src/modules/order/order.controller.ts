import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { Batch } from "../batch/batch.model.js";
import { orderService } from "./order.service.js";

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
    const batch = await Batch.findById(req.body.batchId).exec();
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    if (batch.status !== "open") {
      return res.status(409).json({ message: "Batch is not open for orders" });
    }
    if (req.body.quantityKg < batch.minOrderKg) {
      return res.status(400).json({
        message: `Minimum order is ${batch.minOrderKg} kg`,
      });
    }

    const order = await orderService.createForBuyer(
      {
        batchId: batch._id,
        batchTitle: batch.title,
        cropName: batch.cropName,
        image: batch.image,
        harvestDate: batch.harvestDate,
        operatorEmail: batch.operatorEmail,
        farmName: batch.farmName,
        quantityKg: req.body.quantityKg,
        pricePerKg: batch.pricePerKg,
        deliveryCharge: batch.deliveryCharge,
        buyerPhone: req.body.buyerPhone,
        deliveryAddress: req.body.deliveryAddress,
        deliveryDistrict: req.body.deliveryDistrict,
        tranId: `KH-${randomUUID()}`,
      },
      { name: req.auth?.name ?? "", email: req.auth?.email ?? "" },
    );
    return res.status(201).json(order);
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
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (req.auth?.role === "operator" && order.operatorEmail !== req.auth.email) {
      return res.status(404).json({ message: "Order not found" });
    }
    return res.json(order);
  },

  async updateStatus(req: Request, res: Response): Promise<Response> {
    const order = await orderService.updateById(String(req.params.id), {
      status: req.body.status,
    });
    if (!order) return res.status(404).json({ message: "Order not found" });
    return res.json(order);
  },
};
