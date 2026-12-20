import type { Request, Response } from "express";
import { NotFoundError } from "../../errors/AppError.js";
import { paymentService, type CallbackPayload, type PaymentService } from "./payment.service.js";
import { listMyPaymentsQuerySchema, type ListMyPaymentsQuery } from "./payment.validation.js";

const scopeFor = (req: Request, service: PaymentService) => {
  const email = req.auth?.email ?? "";
  switch (req.auth?.role) {
    case "user":
      return service.findAllByBuyer(email);
    case "operator":
      return service.findAllByOperator(email);
    default:
      return service.findAll();
  }
};

export const createPaymentController = (service: PaymentService) => ({
  async initiate(req: Request, res: Response): Promise<Response> {
    const result = await service.initiate(req.body.orderId, req.auth?.email ?? "");
    return res.status(200).json(result);
  },

  async success(req: Request, res: Response): Promise<Response> {
    return res.json(await service.processSuccess(req.body as CallbackPayload));
  },

  async fail(req: Request, res: Response): Promise<Response> {
    return res.json(await service.processUnsuccessful(req.body as CallbackPayload, "FAILED"));
  },

  async cancel(req: Request, res: Response): Promise<Response> {
    return res.json(await service.processUnsuccessful(req.body as CallbackPayload, "CANCELLED"));
  },

  async findMine(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new NotFoundError("Authentication required");
    const query = (res.locals.validatedQuery ??
      listMyPaymentsQuerySchema.parse({})) as ListMyPaymentsQuery;
    return res.json(await service.findPageByBuyer(req.auth.email, query));
  },

  async findAll(req: Request, res: Response): Promise<Response> {
    return res.json(await scopeFor(req, service));
  },

  async findById(req: Request, res: Response): Promise<Response> {
    const id = String(req.params.id);
    const payment =
      req.auth?.role === "user"
        ? await service.findByBuyerById(id, req.auth.email)
        : await service.findById(id);
    if (!payment) throw new NotFoundError("Payment not found");
    return res.json(payment);
  },
});

export const paymentController = createPaymentController(paymentService);
