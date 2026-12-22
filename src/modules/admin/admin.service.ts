import { BadRequestError, ConflictError, NotFoundError } from "../../errors/AppError.js";
import { pageResponse } from "../../utils/pagination.js";
import { isObjectId } from "../../utils/objectId.js";
import { Batch } from "../batch/batch.model.js";
import { Payment } from "../payment/payment.model.js";
import { User } from "../user/user.model.js";
import type { ListBatchesQuery, ListPaymentsQuery, ListUsersQuery } from "./admin.validation.js";

/** Explicit whitelist — never leak Better Auth hashes, sessions or tokens. */
const SAFE_USER_FIELDS =
  "name email image role phone district address farmName isVerified createdAt updatedAt";

const first = (rows: Array<Record<string, unknown>>) => rows[0] ?? {};

/** Expose a stable string `id` alongside `_id` for dashboard action URLs. */
const withUserId = (row: Record<string, unknown>) => ({
  ...row,
  id: String(row._id),
});

export const adminService = {
  async listUsers(filters: ListUsersQuery) {
    const query: Record<string, unknown> = {};
    if (filters.role) query.role = filters.role;
    if (filters.isVerified !== undefined) query.isVerified = filters.isVerified;
    if (filters.search) {
      const escaped = filters.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(escaped, "i");
      query.$or = [{ name: pattern }, { email: pattern }, { district: pattern }];
    }
    const rows = (await User.find(query)
      .select(SAFE_USER_FIELDS)
      .sort({ createdAt: -1 })
      .lean()
      .exec()) as unknown as Array<Record<string, unknown>>;
    return rows.map(withUserId);
  },

  async listUsersPage(filters: ListUsersQuery) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 9;
    const all = (await this.listUsers(filters)) as unknown as Array<Record<string, unknown>>;
    const start = (page - 1) * limit;
    return pageResponse("users", all.slice(start, start + limit), all.length, page, limit);
  },

  async setOperatorVerification(id: string, isVerified: boolean) {
    if (!isObjectId(id)) throw new BadRequestError("Invalid user id");
    const user = await User.findById(id).exec();
    if (!user) throw new NotFoundError("User not found");
    if (user.role !== "operator") {
      throw new ConflictError("Only operators can be verified or unverified");
    }
    await User.updateOne({ _id: id, role: "operator" }, { $set: { isVerified } }).exec();
    const updated = await User.findById(id).select(SAFE_USER_FIELDS).lean().exec();
    return withUserId((updated ?? {}) as unknown as Record<string, unknown>);
  },

  /** All batches with operator/crop lookups and sold vs total quantity. */
  listBatches(filters: ListBatchesQuery) {
    const match: Record<string, unknown> = {};
    if (filters.status) match.status = filters.status;

    return Batch.aggregate([
      { $match: match },
      {
        $lookup: {
          from: "crops",
          localField: "cropId",
          foreignField: "_id",
          as: "cropDoc",
        },
      },
      {
        $lookup: {
          from: "user",
          localField: "operatorEmail",
          foreignField: "email",
          as: "operatorDoc",
        },
      },
      {
        $project: {
          title: 1,
          cropName: 1,
          category: 1,
          district: 1,
          harvestDate: 1,
          status: 1,
          totalKg: 1,
          availableKg: 1,
          soldKg: { $subtract: ["$totalKg", "$availableKg"] },
          operatorName: 1,
          operatorEmail: 1,
          farmName: 1,
          operator: { $arrayElemAt: ["$operatorDoc.name", 0] },
          crop: { $ifNull: [{ $arrayElemAt: ["$cropDoc.name", 0] }, "$cropName"] },
          createdAt: 1,
        },
      },
      { $sort: { createdAt: -1 } },
    ]);
  },

  async listBatchesPage(filters: ListBatchesQuery) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 9;
    const match: Record<string, unknown> = {};
    if (filters.status) match.status = filters.status;
    const [rows, total] = await Promise.all([
      this.listBatches(filters),
      Batch.countDocuments(match).exec(),
    ]);
    const start = (page - 1) * limit;
    return pageResponse("batches", rows.slice(start, start + limit), total, page, limit);
  },

  /** All payment records with the fields an admin needs to audit them. */
  listPayments(filters: ListPaymentsQuery) {
    const match: Record<string, unknown> = {};
    if (filters.status) match.status = filters.status;

    return Payment.aggregate([
      { $match: match },
      {
        $project: {
          tranId: 1,
          status: 1,
          amount: 1,
          currency: 1,
          provider: 1,
          buyerEmail: 1,
          operatorEmail: 1,
          cropName: 1,
          valId: 1,
          createdAt: 1,
        },
      },
      { $sort: { createdAt: -1 } },
    ]);
  },

  async listPaymentsPage(filters: ListPaymentsQuery) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 9;
    const match: Record<string, unknown> = {};
    if (filters.status) match.status = filters.status;
    const [rows, total] = await Promise.all([
      this.listPayments(filters),
      Payment.countDocuments(match).exec(),
    ]);
    const start = (page - 1) * limit;
    return pageResponse("payments", rows.slice(start, start + limit), total, page, limit);
  },

  async stats() {
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    const [userRows, batchRows, revenueRows, chartRows, categoryRows] = await Promise.all([
      User.aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            totalOperators: {
              $sum: { $cond: [{ $eq: ["$role", "operator"] }, 1, 0] },
            },
            waitingForVerification: {
              $sum: {
                $cond: [
                  {
                    $and: [{ $eq: ["$role", "operator"] }, { $eq: ["$isVerified", false] }],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      Batch.aggregate([{ $group: { _id: null, totalBatches: { $sum: 1 } } }]),
      Payment.aggregate([
        { $match: { status: "VALID" } },
        { $group: { _id: null, totalValidRevenue: { $sum: "$amount" } } },
      ]),
      Payment.aggregate([
        { $match: { status: "VALID", createdAt: { $gte: sixMonthsAgo } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            revenue: { $sum: "$amount" },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Payment.aggregate([
        { $match: { status: "VALID" } },
        {
          $lookup: {
            from: "batches",
            localField: "batchId",
            foreignField: "_id",
            as: "batchDoc",
          },
        },
        {
          $group: {
            _id: { $ifNull: [{ $arrayElemAt: ["$batchDoc.category", 0] }, "Other"] },
            revenue: { $sum: "$amount" },
          },
        },
        { $sort: { revenue: -1 } },
      ]),
    ]);

    const users = first(userRows as Array<Record<string, unknown>>);
    const batches = first(batchRows as Array<Record<string, unknown>>);
    const revenue = first(revenueRows as Array<Record<string, unknown>>);

    return {
      totalUsers: Number(users.totalUsers ?? 0),
      totalOperators: Number(users.totalOperators ?? 0),
      waitingForVerification: Number(users.waitingForVerification ?? 0),
      totalBatches: Number(batches.totalBatches ?? 0),
      totalValidRevenue: Number(revenue.totalValidRevenue ?? 0),
      chart: (chartRows as Array<{ _id: string; revenue: number }>).map((row) => ({
        label: row._id,
        revenue: row.revenue,
      })),
      revenueByCategory: (categoryRows as Array<{ _id: string; revenue: number }>).map((row) => ({
        label: row._id,
        revenue: row.revenue,
      })),
    };
  },
};
