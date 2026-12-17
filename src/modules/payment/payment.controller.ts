import { type Request, type Response } from "express";
import { paymentService } from "./payment.service.js";

export const paymentController = {
  async create(req: Request, res: Response): Promise<Response> {
    const payment = await paymentService.create(req.body);
    return res.status(201).json(payment);
  },

  async findAll(_req: Request, res: Response): Promise<Response> {
    const payments = await paymentService.findAll();
    return res.json(payments);
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const payment = await paymentService.findById(String(req.params.id));
    if (!payment) return res.status(404).json({ message: "Payment not found" });
    return res.json(payment);
  },

  async updateById(req: Request, res: Response): Promise<Response> {
    const payment = await paymentService.updateById(String(req.params.id), req.body);
    if (!payment) return res.status(404).json({ message: "Payment not found" });
    return res.json(payment);
  },

  async deleteById(req: Request, res: Response): Promise<Response> {
    const payment = await paymentService.deleteById(String(req.params.id));
    if (!payment) return res.status(404).json({ message: "Payment not found" });
    return res.json(payment);
  },
};
