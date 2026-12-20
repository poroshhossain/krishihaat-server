import { Order } from "../order/order.model.js";

const first = (rows: Array<Record<string, unknown>>) => rows[0] ?? {};

/**
 * Buyer dashboard figures, derived entirely from persisted orders via MongoDB
 * aggregation. No value is supplied by the client.
 */
export const buyerDashboardStats = async (buyerEmail: string) => {
  const [rows] = await Promise.all([
    Order.aggregate([
      { $match: { buyerEmail } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          activeOrders: {
            $sum: {
              $cond: [
                { $in: ["$status", ["confirmed", "dispatched"]] },
                1,
                0,
              ],
            },
          },
          totalKgPurchased: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$quantityKg", 0] },
          },
          totalSpent: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] },
          },
        },
      },
    ]),
  ]);

  const row = first(rows as Array<Record<string, unknown>>);
  return {
    totalOrders: Number(row.totalOrders ?? 0),
    activeOrders: Number(row.activeOrders ?? 0),
    totalKgPurchased: Number(row.totalKgPurchased ?? 0),
    totalSpent: Math.round(Number(row.totalSpent ?? 0) * 100) / 100,
  };
};
