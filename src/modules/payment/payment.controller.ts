import type { Request, Response } from "express";
import { BadRequestError, NotFoundError } from "../../errors/AppError.js";
import {
  listMyPaymentsQuerySchema,
  type ListMyPaymentsQuery,
} from "./payment.validation.js";
import { paymentService, type PaymentService } from "./payment.service.js";

export const createPaymentController = (service: PaymentService) => ({
  /** Creates a Stripe Checkout Session for the authenticated buyer's order. */
  async checkoutSession(req: Request, res: Response): Promise<Response> {
    const result = await service.createCheckoutSession(
      String(req.body.orderId),
      req.auth?.email ?? "",
    );
    return res.status(200).json(result);
  },

  /**
   * Public Stripe webhook. `req.body` must be the raw Buffer verified by the
   * Stripe SDK before anything else happens.
   */
  async webhook(req: Request, res: Response): Promise<Response> {
    const signature = req.headers["stripe-signature"];
    if (typeof signature !== "string" || !signature) {
      throw new BadRequestError("Missing Stripe-Signature header");
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body ?? ""));
    const result = await service.handleWebhook(rawBody, signature);
    return res.status(200).json(result);
  },

  /** Buyer-owned, database-backed payment status. */
  async verify(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new NotFoundError("Authentication required");
    return res.json(
      await service.verifyForBuyer(String(req.params.orderId), req.auth.email),
    );
  },

  async findMine(req: Request, res: Response): Promise<Response> {
    if (!req.auth) throw new NotFoundError("Authentication required");
    const query = (res.locals.validatedQuery ??
      listMyPaymentsQuerySchema.parse({})) as ListMyPaymentsQuery;
    return res.json(await service.findPageByBuyer(req.auth.email, query));
  },

  async findAll(_req: Request, res: Response): Promise<Response> {
    return res.json(await service.findAll());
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
