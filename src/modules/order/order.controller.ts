import { type Request, type Response } from "express";
import { orderService } from "./order.service.js";

export const orderController = {
  async create(req: Request, res: Response): Promise<Response> {
    const order = await orderService.create(req.body);
    return res.status(201).json(order);
  },

  async findAll(_req: Request, res: Response): Promise<Response> {
    const orders = await orderService.findAll();
    return res.json(orders);
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const order = await orderService.findById(String(req.params.id));
    if (!order) return res.status(404).json({ message: "Order not found" });
    return res.json(order);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const order = await orderService.updateById(String(req.params.id), req.body);
    if (!order) return res.status(404).json({ message: "Order not found" });
    return res.json(order);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const order = await orderService.deleteById(String(req.params.id));
    if (!order) return res.status(404).json({ message: "Order not found" });
    return res.json(order);
  },
};
