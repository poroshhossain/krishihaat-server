import { Types } from "mongoose";
import { isObjectId } from "../../utils/objectId.js";
import { BadRequestError, NotFoundError } from "../../errors/AppError.js";
import { Batch } from "./batch.model.js";
import { Order } from "../order/order.model.js";
import { Payment } from "../payment/payment.model.js";

const first = (rows: Array<Record<string, unknown>>) => rows[0] ?? {};

/**
 * Operator dashboard totals. Revenue comes from VALID payments belonging to
 * the operator's batches — never from client input. Uses $match/$group/$sum.
 */
export const operatorDashboardStats = async (operatorEmail: string) => {
  const [batchRows, paymentRows, orderRows] = await Promise.all([
    Batch.aggregate([
      { $match: { operatorEmail } },
      {
        $group: {
          _id: null,
          totalBatches: { $sum: 1 },
          openBatches: { $sum: { $cond: [{ $eq: ["$status", "open"] }, 1, 0] } },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { operatorEmail, status: "VALID" } },
      { $group: { _id: null, totalRevenue: { $sum: "$amount" } } },
    ]),
    Order.aggregate([
      { $match: { operatorEmail, paymentStatus: "paid" } },
      { $group: { _id: null, totalKgSold: { $sum: "$quantityKg" } } },
    ]),
  ]);

  const batches = first(batchRows as Array<Record<string, unknown>>);
  const payments = first(paymentRows as Array<Record<string, unknown>>);
  const orders = first(orderRows as Array<Record<string, unknown>>);

  return {
    totalBatches: Number(batches.totalBatches ?? 0),
    openBatches: Number(batches.openBatches ?? 0),
    totalKgSold: Number(orders.totalKgSold ?? 0),
    totalRevenue: Math.round(Number(payments.totalRevenue ?? 0) * 100) / 100,
  };
};

/**
 * Summary for one batch. Ownership is enforced by the caller (route guard);
 * the batch is additionally matched by operatorEmail at the database.
 */
export const batchDashboardSummary = async (batchId: string, operatorEmail: string) => {
  if (!isObjectId(batchId)) throw new BadRequestError("Invalid batch id");
  const objectId = new Types.ObjectId(batchId);

  const batch = await Batch.findOne({ _id: objectId, operatorEmail }).exec();
  if (!batch) throw new NotFoundError("Batch not found");

  const [orderRows, paymentRows] = await Promise.all([
    Order.aggregate([
      { $match: { batchId: objectId } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalKgSold: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$quantityKg", 0] },
          },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { batchId: objectId, status: "VALID" } },
      { $group: { _id: null, revenue: { $sum: "$amount" } } },
    ]),
  ]);

  const orders = first(orderRows as Array<Record<string, unknown>>);
  const payments = first(paymentRows as Array<Record<string, unknown>>);

  return {
    totalOrders: Number(orders.totalOrders ?? 0),
    totalKgSold: Number(orders.totalKgSold ?? 0),
    kgRemaining: Number(batch.availableKg ?? 0),
    revenue: Math.round(Number(payments.revenue ?? 0) * 100) / 100,
  };
};
