import mongoose from "mongoose";
import { config } from "../../config/env.js";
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
import { createSslCommerzClient, type SslCommerzClient } from "./sslcommerz.client.js";
import type { ListMyPaymentsQuery } from "./payment.validation.js";

export interface CallbackPayload {
  val_id?: string;
  tran_id?: string;
  amount?: string | number;
  currency?: string;
  status?: string;
  card_type?: string;
}

export interface InitiateResult {
  gatewayPageUrl: string;
  sessionKey: string;
  tranId: string;
  amount: number;
}

export interface CallbackResult {
  kind: "paid" | "refund_pending" | "already_processed" | "failed" | "cancelled";
  message: string;
  payment?: PaymentDoc | null;
}

const sameAmount = (a: number | string | undefined, b: number): boolean =>
  Math.round(Number(a) * 100) === Math.round(b * 100);

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && (error as { code?: number }).code === 11000;

export const createPaymentService = (options: { client?: SslCommerzClient } = {}) => {
  const client = options.client ?? createSslCommerzClient(config.sslCommerz);

  const paymentFor = (tranId: string) => Payment.findOne({ tranId }).exec();

  const paymentData = (
    order: PaymentSource,
    status: PaymentDoc["status"],
    valId?: string,
    cardType?: string,
  ) => ({
    orderId: order._id,
    batchId: order.batchId,
    tranId: order.tranId,
    valId,
    amount: order.totalAmount,
    currency: "BDT",
    status,
    cardType,
    buyerEmail: order.buyerEmail,
    operatorEmail: order.operatorEmail,
    cropName: order.cropName,
  });

  return {
    /** Step 1–7: create/reuse a pending order and open a gateway session. */
    async initiate(orderId: string, buyerEmail: string): Promise<InitiateResult> {
      if (!isObjectId(orderId)) throw new BadRequestError("Invalid order id");
      const order = await Order.findById(orderId).exec();
      if (!order) throw new NotFoundError("Order not found");
      if (order.buyerEmail !== buyerEmail) {
        throw new ForbiddenError("You can only pay for your own orders");
      }
      if (order.paymentStatus !== "unpaid" || order.status !== "pending") {
        throw new ConflictError("Order is not awaiting payment");
      }

      const batch = await Batch.findById(order.batchId).exec();
      if (!batch) throw new NotFoundError("Batch not found");
      if (batch.status !== "open") throw new ConflictError("Batch is not open");
      if (batch.availableKg < order.quantityKg) {
        throw new ConflictError("Batch no longer has enough stock");
      }

      // Recalculate from the batch — never trust a stored/client amount.
      const expected = order.quantityKg * batch.pricePerKg + batch.deliveryCharge;
      if (!sameAmount(expected, order.totalAmount)) {
        throw new ConflictError("Batch price changed; please recreate the order");
      }

      const session = await client.createSession({
        tranId: order.tranId,
        amount: order.totalAmount,
        buyerName: order.buyerName,
        buyerEmail: order.buyerEmail,
        buyerPhone: order.buyerPhone,
        deliveryAddress: order.deliveryAddress,
        productName: order.batchTitle,
      });
      return {
        gatewayPageUrl: session.gatewayPageUrl,
        sessionKey: session.sessionKey,
        tranId: order.tranId,
        amount: order.totalAmount,
      };
    },

    /**
     * Success callback: authoritative Validation API check, then an atomic
     * transaction that fulfils at most one order and deducts stock once.
     */
    async processSuccess(payload: CallbackPayload): Promise<CallbackResult> {
      if (!payload.val_id) throw new BadRequestError("val_id is required");

      const validation = await client.validate(payload.val_id);
      if (validation.status !== "VALID" && validation.status !== "VALIDATED") {
        throw new PaymentError("Payment was not validated by SSLCommerz", {
          gatewayStatus: validation.status,
        });
      }

      const tranId = validation.tranId || payload.tran_id;
      if (!tranId) throw new BadRequestError("tran_id is required");

      const order = await Order.findOne({ tranId }).exec();
      if (!order) throw new NotFoundError("Order not found for this transaction");
      if (validation.tranId && validation.tranId !== order.tranId) {
        throw new ConflictError("Transaction id mismatch");
      }
      if (!sameAmount(validation.amount, order.totalAmount)) {
        throw new ConflictError("Amount mismatch");
      }
      if (validation.currency !== "BDT") {
        throw new ConflictError("Invalid currency — only BDT is accepted");
      }

      const existing = await paymentFor(order.tranId);
      if (existing?.status === "VALID") {
        return {
          kind: "already_processed",
          message: "Payment already processed",
          payment: existing,
        };
      }

      const session = await mongoose.startSession();
      try {
        const result = await session.withTransaction(async () => {
          const locked = await Order.findOneAndUpdate(
            { _id: order._id, paymentStatus: "unpaid" },
            { $set: { status: "confirmed", paymentStatus: "paid" } },
            { session, returnDocument: "after" },
          ).exec();
          if (!locked) {
            return { kind: "already_processed" as const, payment: await paymentFor(order.tranId) };
          }

          // Atomic compare-and-set stock deduction — never read/modify/save.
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
            { session, returnDocument: "after", updatePipeline: true },
          ).exec();

          if (!stock) {
            await Order.updateOne(
              { _id: locked._id },
              { $set: { status: "cancelled", paymentStatus: "refund_pending" } },
              { session },
            ).exec();
            const [payment] = await Payment.create(
              [
                paymentData(
                  locked,
                  "VALID",
                  validation.valId,
                  validation.cardType ?? payload.card_type,
                ),
              ],
              { session },
            );
            return { kind: "refund_pending" as const, payment };
          }

          const [payment] = await Payment.create(
            [
              paymentData(
                locked,
                "VALID",
                validation.valId,
                validation.cardType ?? payload.card_type,
              ),
            ],
            { session },
          );
          return { kind: "paid" as const, payment };
        });

        if (result.kind === "paid") {
          return { ...result, message: "Payment validated and order confirmed" };
        }
        if (result.kind === "refund_pending") {
          return {
            ...result,
            message:
              "Payment validated but stock is unavailable. Refund pending — manual refund action is required.",
          };
        }
        return { ...result, message: "Payment already processed" };
      } catch (error) {
        if (isDuplicateKey(error)) {
          const payment = await paymentFor(order.tranId);
          return { kind: "already_processed", message: "Payment already processed", payment };
        }
        throw error;
      } finally {
        await session.endSession();
      }
    },

    /** Failure/cancel callbacks: finalize the order without touching stock. */
    async processUnsuccessful(
      payload: CallbackPayload,
      outcome: "FAILED" | "CANCELLED",
    ): Promise<CallbackResult> {
      if (!payload.tran_id) throw new BadRequestError("tran_id is required");
      const order = await Order.findOne({ tranId: payload.tran_id }).exec();
      if (!order) throw new NotFoundError("Order not found for this transaction");

      const existing = await paymentFor(order.tranId);
      if (order.paymentStatus !== "unpaid") {
        return {
          kind: "already_processed",
          message: "Callback already processed",
          payment: await paymentFor(order.tranId),
        };
      }
      if (existing) {
        return {
          kind: "already_processed",
          message: "Callback already processed",
          payment: existing,
        };
      }

      const session = await mongoose.startSession();
      try {
        const result = await session.withTransaction(async () => {
          const locked = await Order.findOneAndUpdate(
            { _id: order._id, paymentStatus: "unpaid" },
            { $set: { status: "failed" } },
            { session, returnDocument: "after" },
          ).exec();
          if (!locked) {
            return { kind: "already_processed" as const, payment: await paymentFor(order.tranId) };
          }
          // Release the reservation held by this now-failed/cancelled order.
          await Batch.updateOne(
            { _id: locked.batchId, reservedKg: { $gte: locked.quantityKg } },
            { $inc: { reservedKg: -locked.quantityKg } },
            { session },
          ).exec();
          const [payment] = await Payment.create(
            [paymentData(locked, outcome, payload.val_id, payload.card_type)],
            { session },
          );
          return {
            kind: (outcome === "FAILED" ? "failed" : "cancelled") as "failed" | "cancelled",
            payment,
          };
        });
        return {
          ...result,
          message: outcome === "FAILED" ? "Payment failed" : "Payment cancelled",
        };
      } catch (error) {
        if (isDuplicateKey(error)) {
          return {
            kind: "already_processed",
            message: "Callback already processed",
            payment: await paymentFor(order.tranId),
          };
        }
        throw error;
      } finally {
        await session.endSession();
      }
    },

    findByTranId: paymentFor,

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

    findByOrderId(orderId: string): Promise<PaymentDoc | null> {
      return Payment.findOne({ orderId }).exec();
    },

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

type PaymentSource = {
  _id: mongoose.Types.ObjectId;
  batchId: mongoose.Types.ObjectId;
  tranId: string;
  totalAmount: number;
  buyerEmail: string;
  operatorEmail: string;
  cropName: string;
};

export const paymentService = createPaymentService();
export type PaymentService = ReturnType<typeof createPaymentService>;
