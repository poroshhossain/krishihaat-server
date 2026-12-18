import type { Request, Response } from "express";
import { paginationSchema, type PaginationQuery } from "../../utils/pagination.js";
import { paymentService } from "./payment.service.js";

const scopeFor = (req: Request) => {
  const email = req.auth?.email ?? "";
  switch (req.auth?.role) {
    case "user":
      return paymentService.findByBuyer(email);
    case "operator":
      return paymentService.findByOperator(email);
    default:
      return paymentService.findAll();
  }
};

export const paymentController = {
  async create(req: Request, res: Response): Promise<Response> {
    const payment = await paymentService.create(req.body);
    return res.status(201).json(payment);
  },

  async findMine(req: Request, res: Response): Promise<Response> {
    if (!req.auth) return res.status(401).json({ message: "Authentication required" });
    const query = (res.locals.validatedQuery ?? paginationSchema.parse({})) as PaginationQuery;
    return res.json(await paymentService.findPageByBuyer(req.auth.email, query));
  },

  async findAll(req: Request, res: Response): Promise<Response> {
    return res.json(await scopeFor(req));
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const id = String(req.params.id);
    const payment =
      req.auth?.role === "user"
        ? await paymentService.findByIdForBuyer(id, req.auth.email)
        : await paymentService.findById(id);
    if (!payment) return res.status(404).json({ message: "Payment not found" });
    if (req.auth?.role === "operator" && payment.operatorEmail !== req.auth.email) {
      return res.status(404).json({ message: "Payment not found" });
    }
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
