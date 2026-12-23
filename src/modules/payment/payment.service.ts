import mongoose, { Types } from "mongoose";
import Stripe from "stripe";
import { config, requireConfigValue } from "../../config/env.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PaymentError,
} from "../../errors/AppError.js";
import { isObjectId } from "../../utils/objectId.js";
import { pageResponse, paginate, type PaginationQuery } from "../../utils/pagination.js";
import { Batch } from "../batch/batch.model.js";
import { Order } from "../order/order.model.js";
import { Payment, type PaymentDoc } from "./payment.model.js";
import { StripeEvent } from "./stripe-event.model.js";
import {
  createStripeGateway,
  toMinorUnits,
  type StripeGateway,
} from "./stripe.client.js";
import type { ListMyPaymentsQuery } from "./payment.validation.js";

export interface CheckoutResult {
  checkoutUrl: string;
  sessionId: string;
  orderId: string;
  tranId: string;
  amount: number;
  currency: string;
}

export interface WebhookResult {
  kind:
    | "paid"
    | "failed"
    | "expired"
    | "refund_pending"
    | "already_processed"
    | "ignored";
  message: string;
}

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && (error as { code?: number }).code === 11000;

const metadataOf = (session: Stripe.Checkout.Session) => {
  const metadata = session.metadata ?? {};
  return {
    orderId: metadata.orderId ?? "",
    buyerId: metadata.buyerId ?? "",
    tranId: metadata.tranId ?? "",
  };
};

const paymentData = (
  order: {
    _id: Types.ObjectId;
    batchId: Types.ObjectId;
    tranId: string;
    buyerEmail?: string;
    operatorEmail?: string;
    cropName?: string;
  },
  status: PaymentDoc["status"],
  amount: number,
  extra: Partial<PaymentDoc> = {},
) => ({
  orderId: order._id,
  batchId: order.batchId,
  tranId: order.tranId,
  provider: "stripe" as const,
  amount,
  currency: config.stripe.currency,
  status,
  buyerEmail: order.buyerEmail,
  operatorEmail: order.operatorEmail,
  cropName: order.cropName,
  ...extra,
});

export const createPaymentService = (
  options: { gateway?: StripeGateway; stripeConfig?: typeof config.stripe } = {},
) => {
  const stripeConfig = options.stripeConfig ?? config.stripe;
  // Lazy default gateway: importing the module must not require a live key.
  const gw = (): StripeGateway => options.gateway ?? createStripeGateway(stripeConfig);
  const currency = stripeConfig.currency.toLowerCase();

  const paymentForTranId = (tranId: string) => Payment.findOne({ tranId }).exec();

  const releaseReservation = async (
    order: { batchId: Types.ObjectId; quantityKg: number },
    session: mongoose.ClientSession,
  ) => {
    await Batch.updateOne(
      {
        _id: order.batchId,
        reservedKg: { $gte: order.quantityKg },
      },
      { $inc: { reservedKg: -order.quantityKg } },
      { session },
    ).exec();
  };

  /** Recomputes the server-owned amount from the batch, never from the client. */
  const assertAmount = (
    order: { totalAmount: number; quantityKg: number },
    batch: { pricePerKg: number; deliveryCharge: number } | null,
  ) => {
    if (!batch) throw new NotFoundError("Batch not found");
    const expected = Math.round((order.quantityKg * batch.pricePerKg + batch.deliveryCharge) * 100) / 100;
    if (Math.round(expected * 100) !== Math.round(order.totalAmount * 100)) {
      throw new ConflictError("Batch price changed; please recreate the order");
    }
    return expected;
  };

  return {
    /** Creates a Stripe Checkout Session for an existing pending buyer order. */
    async createCheckoutSession(orderId: string, buyerEmail: string): Promise<CheckoutResult> {
      if (!isObjectId(orderId)) throw new BadRequestError("Invalid order id");
      const order = await Order.findById(orderId).exec();
      if (!order) throw new NotFoundError("Order not found");
      if (order.buyerEmail !== buyerEmail) {
        throw new ForbiddenError("You can only pay for your own orders");
      }
      if (order.status !== "pending" || order.paymentStatus !== "unpaid") {
        throw new ConflictError("Order is not awaiting payment");
      }

      const batch = await Batch.findById(order.batchId).exec();
      if (!batch) throw new NotFoundError("Batch not found");
      const amount = assertAmount(order, batch);
      if (batch.status !== "open") throw new ConflictError("Batch is not open");
      if (batch.availableKg < order.quantityKg) {
        throw new ConflictError("Batch no longer has enough stock");
      }

      const successUrl = new URL(stripeConfig.successUrl);
      successUrl.searchParams.set("session_id", "{CHECKOUT_SESSION_ID}");
      successUrl.searchParams.set("orderId", order._id.toString());
      const cancelUrl = new URL(stripeConfig.cancelUrl);
      cancelUrl.searchParams.set("orderId", order._id.toString());

      const metadata = {
        orderId: order._id.toString(),
        buyerId: buyerEmail,
        tranId: order.tranId,
      };

      const session = await gw().createCheckoutSession({
        mode: "payment",
        customer_email: order.buyerEmail,
        client_reference_id: order._id.toString(),
        metadata,
        payment_intent_data: { metadata },
        line_items: [
          {
            quantity: order.quantityKg,
            price_data: {
              currency,
              unit_amount: toMinorUnits(batch.pricePerKg),
              product_data: {
                name: order.batchTitle,
                description: `${order.cropName} · ${order.farmName}`,
              },
            },
          },
          ...(batch.deliveryCharge > 0
            ? [
                {
                  quantity: 1,
                  price_data: {
                    currency,
                    unit_amount: toMinorUnits(batch.deliveryCharge),
                    product_data: { name: "Delivery charge" },
                  },
                },
              ]
            : []),
        ],
        success_url: successUrl.toString(),
        cancel_url: cancelUrl.toString(),
      });

      if (!session.url) throw new PaymentError("Stripe did not return a Checkout URL");

      await Payment.findOneAndUpdate(
        { tranId: order.tranId },
        {
          $setOnInsert: {
            orderId: order._id,
            batchId: order.batchId,
            tranId: order.tranId,
            provider: "stripe",
            amount,
            currency,
            status: "PENDING",
          },
          $set: { checkoutSessionId: session.id },
        },
        { upsert: true, returnDocument: "after", runValidators: true },
      ).exec();

      return {
        checkoutUrl: session.url,
        sessionId: session.id,
        orderId: order._id.toString(),
        tranId: order.tranId,
        amount,
        currency,
      };
    },

    /** Verifies and applies a signed Stripe webhook event exactly once. */
    async handleWebhook(rawBody: Buffer | string, signature: string): Promise<WebhookResult> {
      const secret = requireConfigValue(stripeConfig.webhookSecret, "STRIPE_WEBHOOK_SECRET");
      let event: Stripe.Event;
      try {
        event = gw().constructEvent(rawBody, signature, secret);
      } catch {
        throw new BadRequestError("Invalid Stripe webhook signature");
      }

      const handled = new Set([
        "checkout.session.completed",
        "checkout.session.expired",
        "payment_intent.payment_failed",
        "payment_intent.succeeded",
      ]);
      if (!handled.has(event.type)) {
        return { kind: "ignored", message: `Unhandled event: ${event.type}` };
      }

      if (await StripeEvent.exists({ eventId: event.id })) {
        return { kind: "already_processed", message: "Webhook already processed" };
      }

      const dbSession = await mongoose.startSession();
      try {
        const result = await dbSession.withTransaction(async () => {
          const eventDoc = new StripeEvent({ eventId: event.id, type: event.type });
          await eventDoc.save({ session: dbSession });

          if (event.type === "checkout.session.completed") {
            return this.completeCheckout(
              event.data.object as Stripe.Checkout.Session,
              dbSession,
              event.id,
            );
          }
          if (event.type === "checkout.session.expired") {
            return this.expireCheckout(
              event.data.object as Stripe.Checkout.Session,
              dbSession,
              event.id,
            );
          }
          if (event.type === "payment_intent.payment_failed") {
            return this.failPaymentIntent(
              event.data.object as Stripe.PaymentIntent,
              dbSession,
              event.id,
            );
          }
          return { kind: "already_processed" as const, message: "PaymentIntent succeeded is authoritative via checkout.session.completed" };
        });
        return result as WebhookResult;
      } catch (error) {
        if (isDuplicateKey(error)) {
          return { kind: "already_processed", message: "Webhook already processed" };
        }
        throw error;
      } finally {
        await dbSession.endSession();
      }
    },

    /** Internal: authoritative fulfillment of a paid Checkout Session. */
    async completeCheckout(
      session: Stripe.Checkout.Session,
      dbSession: mongoose.ClientSession,
      eventId: string,
    ): Promise<WebhookResult> {
      if (session.mode !== "payment") throw new BadRequestError("Unexpected Checkout mode");
      if (session.payment_status !== "paid") {
        throw new BadRequestError("Checkout Session is not paid");
      }
      const { orderId, buyerId, tranId } = metadataOf(session);
      if (!isObjectId(orderId)) throw new BadRequestError("Invalid orderId in Stripe metadata");
      if (session.currency !== currency) throw new BadRequestError("Currency mismatch");

      const order = await Order.findById(orderId).session(dbSession).exec();
      if (!order) throw new NotFoundError("Order not found for Checkout Session");
      if (buyerId !== order.buyerEmail || tranId !== order.tranId) {
        throw new BadRequestError("Checkout Session does not belong to this order");
      }
      if (session.client_reference_id && session.client_reference_id !== orderId) {
        throw new BadRequestError("Checkout Session reference mismatch");
      }
      const expectedMinor = toMinorUnits(order.totalAmount);
      if (session.amount_total === null || session.amount_total !== expectedMinor) {
        throw new BadRequestError("Amount mismatch");
      }

      if (order.paymentStatus === "paid") {
        return { kind: "already_processed", message: "Order already paid" };
      }
      if (order.status !== "pending" || order.paymentStatus !== "unpaid") {
        throw new ConflictError("Order is not awaiting payment");
      }

      const locked = await Order.findOneAndUpdate(
        { _id: order._id, status: "pending", paymentStatus: "unpaid" },
        { $set: { status: "confirmed", paymentStatus: "paid" } },
        { session: dbSession, returnDocument: "after" },
      ).exec();
      if (!locked) {
        return { kind: "already_processed", message: "Order already fulfilled" };
      }

      const stock = await Batch.findOneAndUpdate(
        {
          _id: locked.batchId,
          status: "open",
          availableKg: { $gte: locked.quantityKg },
        },
        [
          {
            $set: {
              availableKg: { $subtract: ["$availableKg", locked.quantityKg] },
              reservedKg: {
                $cond: [
                  { $gte: [{ $ifNull: ["$reservedKg", 0] }, locked.quantityKg] },
                  { $subtract: [{ $ifNull: ["$reservedKg", 0] }, locked.quantityKg] },
                  0,
                ],
              },
            },
          },
        ],
        { session: dbSession, returnDocument: "after", updatePipeline: true },
      ).exec();

      if (!stock) {
        await Order.updateOne(
          { _id: locked._id },
          { $set: { status: "cancelled", paymentStatus: "refund_pending" } },
          { session: dbSession },
        ).exec();
        await Payment.findOneAndUpdate(
          { tranId: locked.tranId },
          {
            $set: {
              ...paymentData(order, "VALID", order.totalAmount, {
                eventId,
                checkoutSessionId: session.id,
                paymentIntentId:
                  typeof session.payment_intent === "string"
                    ? session.payment_intent
                    : session.payment_intent?.id,
                paidAt: new Date(),
                failureReason: "Paid but stock unavailable — manual refund required",
                metadata: { orderId, buyerId, tranId },
              }),
            },
          },
          { upsert: true, session: dbSession, runValidators: true },
        ).exec();
        return { kind: "refund_pending", message: "Paid but stock unavailable — manual refund required" };
      }

      await Payment.findOneAndUpdate(
        { tranId: locked.tranId },
        {
          $set: {
            ...paymentData(locked, "VALID", locked.totalAmount, {
              checkoutSessionId: session.id,
              paymentIntentId:
                typeof session.payment_intent === "string"
                  ? session.payment_intent
                  : session.payment_intent?.id,
              paidAt: new Date(),
              metadata: { orderId, buyerId, tranId },
            }),
          },
        },
        { upsert: true, session: dbSession, runValidators: true },
      ).exec();

      return { kind: "paid", message: "Payment confirmed and stock deducted" };
    },

    /** Expired Checkout: never deduct stock, never mark paid. */
    async expireCheckout(
      session: Stripe.Checkout.Session,
      dbSession: mongoose.ClientSession,
      eventId: string,
    ): Promise<WebhookResult> {
      const { orderId, tranId } = metadataOf(session);
      if (!isObjectId(orderId)) throw new BadRequestError("Invalid orderId in Stripe metadata");
      const order = await Order.findById(orderId).session(dbSession).exec();
      if (!order) throw new NotFoundError("Order not found for Checkout Session");
      if (tranId !== order.tranId) throw new BadRequestError("Checkout Session does not belong to this order");
      if (order.paymentStatus === "paid") {
        return { kind: "already_processed", message: "Paid order cannot expire" };
      }

      await Order.findOneAndUpdate(
        { _id: order._id, status: "pending", paymentStatus: "unpaid" },
        { $set: { status: "cancelled" } },
        { session: dbSession },
      ).exec();
      await releaseReservation(order, dbSession);
      await Payment.findOneAndUpdate(
        { tranId: order.tranId },
        {
          $set: {
            ...paymentData(order, "EXPIRED", order.totalAmount, {
              eventId,
              checkoutSessionId: session.id,
              failureReason: "Checkout Session expired",
            }),
          },
        },
        { upsert: true, session: dbSession, runValidators: true },
      ).exec();
      return { kind: "expired", message: "Checkout Session expired" };
    },

    /** Failed PaymentIntent: keep the order retryable, release the reservation. */
    async failPaymentIntent(
      intent: Stripe.PaymentIntent,
      dbSession: mongoose.ClientSession,
      eventId: string,
    ): Promise<WebhookResult> {
      const metadata = (intent.metadata ?? {}) as Record<string, string>;
      const orderId = metadata.orderId ?? "";
      if (!isObjectId(orderId)) throw new BadRequestError("Invalid orderId in PaymentIntent metadata");
      const order = await Order.findById(orderId).session(dbSession).exec();
      if (!order) throw new NotFoundError("Order not found for PaymentIntent");
      if (metadata.tranId && metadata.tranId !== order.tranId) {
        throw new BadRequestError("PaymentIntent does not belong to this order");
      }
      if (order.paymentStatus === "paid") {
        return { kind: "already_processed", message: "Paid order cannot fail" };
      }

      await releaseReservation(order, dbSession);
      await Payment.findOneAndUpdate(
        { tranId: order.tranId },
        {
          $set: {
            ...paymentData(order, "FAILED", order.totalAmount, {
              eventId,
              paymentIntentId: intent.id,
              failureReason:
                intent.last_payment_error?.message ?? "Payment failed",
            }),
          },
        },
        { upsert: true, session: dbSession, runValidators: true },
      ).exec();
      return { kind: "failed", message: "Payment failed; order remains retryable" };
    },

    /**
     * Reconciles an unpaid order against Stripe's authoritative Checkout Session.
     * Used when a webhook is delayed or missed — never trusts the browser.
     */
    async reconcileOrder(orderId: string, buyerEmail: string): Promise<void> {
      const order = await Order.findOne({ _id: orderId, buyerEmail }).exec();
      if (!order || order.paymentStatus !== "unpaid" || order.status !== "pending") return;
      const payment = await Payment.findOne({ orderId: order._id }).exec();
      if (!payment?.checkoutSessionId) return;

      let session: Stripe.Checkout.Session;
      try {
        session = await gw().retrieveSession(payment.checkoutSessionId);
      } catch {
        return; // Stripe unavailable; webhook or a later verify will settle it.
      }
      if (session.mode !== "payment") return;

      const eventId = `reconcile_${session.id}`;
      if (await StripeEvent.exists({ eventId })) return;

      const dbSession = await mongoose.startSession();
      try {
        await dbSession.withTransaction(async () => {
          await new StripeEvent({ eventId, type: "reconciliation" }).save({ session: dbSession });
          if (session.payment_status === "paid") {
            await this.completeCheckout(session, dbSession, eventId);
          } else if (session.status === "expired") {
            await this.expireCheckout(session, dbSession, eventId);
          }
        });
      } catch (error) {
        if (!isDuplicateKey(error)) throw error;
      } finally {
        await dbSession.endSession();
      }
    },

    /** Server-side verification endpoint: database state only. */
    async verifyForBuyer(orderId: string, buyerEmail: string) {
      if (!isObjectId(orderId)) throw new BadRequestError("Invalid order id");
      const order = await Order.findOne({ _id: orderId, buyerEmail }).exec();
      if (!order) throw new NotFoundError("Order not found");
      await this.reconcileOrder(orderId, buyerEmail);
      const fresh = (await Order.findById(order._id).exec()) ?? order;
      const payment = await Payment.findOne({ orderId: order._id }).exec();
      return {
        orderId: fresh._id.toString(),
        batchId: fresh.batchId.toString(),
        status: fresh.status,
        paymentStatus: fresh.paymentStatus,
        quantityKg: fresh.quantityKg,
        totalAmount: fresh.totalAmount,
        currency: payment?.currency ?? currency,
        batchTitle: fresh.batchTitle,
        cropName: fresh.cropName,
        tranId: fresh.tranId,
        checkoutSessionId: payment?.checkoutSessionId,
        paymentIntentId: payment?.paymentIntentId,
        paidAt: payment?.paidAt ?? null,
        failureReason: payment?.failureReason ?? null,
      };
    },

    findAll(): Promise<PaymentDoc[]> {
      return Payment.find().exec();
    },

    findById(id: string): Promise<PaymentDoc | null> {
      return Payment.findById(id).exec();
    },

    findByBuyerById(id: string, buyerEmail: string): Promise<PaymentDoc | null> {
      return Payment.findOne({ _id: id, buyerEmail }).exec();
    },

    findAllByBuyer(buyerEmail: string): Promise<PaymentDoc[]> {
      return Payment.find({ buyerEmail }).exec();
    },

    findAllByOperator(operatorEmail: string): Promise<PaymentDoc[]> {
      return Payment.find({ operatorEmail }).exec();
    },

    findByTranId: paymentForTranId,

    async findPageByBuyer(
      buyerEmail: string,
      query: PaginationQuery | ListMyPaymentsQuery,
    ) {
      const { skip, limit, page } = paginate(query);
      const filter: Record<string, unknown> = { buyerEmail };
      if ("status" in query && query.status) filter.status = query.status;
      const [payments, total] = await Promise.all([
        Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
        Payment.countDocuments(filter).exec(),
      ]);
      return pageResponse("payments", payments, total, page, limit);
    },
  };
};

export const paymentService = createPaymentService();
export type PaymentService = ReturnType<typeof createPaymentService>;
