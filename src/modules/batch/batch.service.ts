import { Types } from "mongoose";
import { BadRequestError, ConflictError } from "../../errors/AppError.js";
import { isObjectId } from "../../utils/objectId.js";
import { Order } from "../order/order.model.js";
import { Batch, type BatchDoc, type BatchStatus } from "./batch.model.js";
import { buildBatchQuery } from "./batch.query.service.js";
import { listBatchesQuerySchema, type ListBatchesQuery } from "./batch.validation.js";

export interface BatchPage {
  batches: BatchDoc[];
  total: number;
  page: number;
  totalPages: number;
}

const ALLOWED_TRANSITIONS: Record<BatchStatus, BatchStatus[]> = {
  open: ["dispatched", "cancelled"],
  dispatched: ["delivered"],
  delivered: [],
  cancelled: [],
};

const toObjectId = (id: string): Types.ObjectId => {
  if (!isObjectId(id)) throw new BadRequestError("Invalid batch id");
  return new Types.ObjectId(id);
};

const findBatch = (id: string, operatorEmail?: string) => {
  const filter: Record<string, unknown> = { _id: id };
  if (operatorEmail) filter.operatorEmail = operatorEmail;
  return Batch.findOne(filter).exec();
};

/** Sum of paid kg for a batch — the portion that can no longer be reduced. */
const soldKgFor = async (batchId: string): Promise<number> => {
  const rows = await Order.aggregate([
    {
      $match: {
        batchId: toObjectId(batchId),
        paymentStatus: "paid",
      },
    },
    { $group: { _id: null, kg: { $sum: "$quantityKg" } } },
  ]);
  return (rows[0] as { kg?: number } | undefined)?.kg ?? 0;
};

export const batchService = {
  create(data: Partial<BatchDoc>): Promise<BatchDoc> {
    return Batch.create(data);
  },

  async findAll(query: ListBatchesQuery = listBatchesQuerySchema.parse({})): Promise<BatchPage> {
    const built = buildBatchQuery(query);
    const [items, total] = await Promise.all([
      Batch.find(built.filter as never)
        .sort(built.sort)
        .skip(built.skip)
        .limit(built.limit)
        .populate("cropId")
        .exec(),
      Batch.countDocuments(built.filter as never).exec(),
    ]);
    return {
      batches: items,
      total,
      page: built.page,
      totalPages: Math.ceil(total / built.limit),
    };
  },

  findById(id: string): Promise<BatchDoc | null> {
    return Batch.findById(id).populate("cropId").exec();
  },

  findByOperator(operatorEmail: string): Promise<BatchDoc[]> {
    return Batch.find({ operatorEmail }).populate("cropId").exec();
  },

  /** Page of batches owned by one operator, newest first (Challenge 3 parity). */
  async findByOperatorPage(
    operatorEmail: string,
    page: number,
    limit: number,
  ): Promise<BatchPage> {
    const filter = { operatorEmail };
    const [batches, total] = await Promise.all([
      Batch.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("cropId")
        .exec(),
      Batch.countDocuments(filter).exec(),
    ]);
    return { batches, total, page, totalPages: Math.ceil(total / limit) };
  },

  /** Editable fields only; cropId, operator identity and availableKg are excluded by Zod. */
  async updateEditable(
    id: string,
    data: Partial<BatchDoc>,
    operatorEmail?: string,
  ): Promise<BatchDoc | null> {
    const batch = await findBatch(id, operatorEmail);
    if (!batch) return null;
    if (batch.status !== "open") {
      throw new ConflictError("Only open batches can be edited");
    }

    const soldKg = await soldKgFor(id);
    const reservedKg = batch.reservedKg ?? 0;
    const committedKg = soldKg + reservedKg;
    const nextTotalKg = data.totalKg ?? batch.totalKg;
    if (nextTotalKg < committedKg) {
      throw new ConflictError(
        `totalKg cannot be less than the already sold quantity (${soldKg} kg)`,
      );
    }

    const filter: Record<string, unknown> = {
      _id: id,
      status: "open",
    };
    if (operatorEmail) filter.operatorEmail = operatorEmail;
    return Batch.findOneAndUpdate(
      filter,
      { ...data, totalKg: nextTotalKg, availableKg: nextTotalKg - committedKg },
      { returnDocument: "after", runValidators: true },
    ).exec();
  },

  async deleteIfUnused(id: string, operatorEmail?: string): Promise<BatchDoc | null> {
    const batch = await findBatch(id, operatorEmail);
    if (!batch) return null;

    const committed = await Order.exists({
      batchId: toObjectId(id),
      status: { $in: ["confirmed", "dispatched", "delivered"] },
    });
    if (committed) {
      throw new ConflictError("Batch has confirmed orders and cannot be deleted");
    }

    const filter: Record<string, unknown> = { _id: id };
    if (operatorEmail) filter.operatorEmail = operatorEmail;
    return Batch.findOneAndDelete(filter).exec();
  },

  /** Enforces the state machine and cascades the matching order statuses. */
  async changeStatus(
    id: string,
    target: BatchStatus,
    operatorEmail?: string,
  ): Promise<BatchDoc | null> {
    const batch = await findBatch(id, operatorEmail);
    if (!batch) return null;
    if (!ALLOWED_TRANSITIONS[batch.status].includes(target)) {
      throw new ConflictError(`Invalid status transition: ${batch.status} -> ${target}`);
    }

    const filter: Record<string, unknown> = { _id: id, status: batch.status };
    if (operatorEmail) filter.operatorEmail = operatorEmail;
    const updated = await Batch.findOneAndUpdate(
      filter,
      { status: target },
      { returnDocument: "after" },
    ).exec();
    if (!updated) throw new ConflictError("Batch status changed concurrently");

    const batchId = toObjectId(id);
    if (target === "dispatched") {
      await Order.updateMany({ batchId, status: "confirmed" }, { $set: { status: "dispatched" } });
    } else if (target === "delivered") {
      await Order.updateMany({ batchId, status: "dispatched" }, { $set: { status: "delivered" } });
    } else if (target === "cancelled") {
      // Any paid order on a cancelled batch enters the refund-pending workflow,
      // and pending reservations are released.
      await Order.updateMany(
        { batchId, paymentStatus: "paid" },
        { $set: { status: "cancelled", paymentStatus: "refund_pending" } },
      );
      await Batch.updateOne({ _id: batchId }, { $set: { reservedKg: 0 } }).exec();
    }
    return updated;
  },

  findOrdersForBatch(id: string) {
    return Order.find({ batchId: toObjectId(id) }).exec();
  },

  /** Operator dashboard: revenue and kg sold per batch via MongoDB aggregation. */
  operatorStats(operatorEmail: string) {
    return Order.aggregate([
      { $match: { operatorEmail, paymentStatus: "paid" } },
      {
        $group: {
          _id: "$batchId",
          kgSold: { $sum: "$quantityKg" },
          revenue: { $sum: "$totalAmount" },
          orders: { $sum: 1 },
        },
      },
      {
        $lookup: {
          from: "batches",
          localField: "_id",
          foreignField: "_id",
          as: "batch",
        },
      },
      { $unwind: "$batch" },
      {
        $project: {
          _id: 1,
          title: "$batch.title",
          cropName: "$batch.cropName",
          status: "$batch.status",
          availableKg: "$batch.availableKg",
          kgSold: 1,
          revenue: 1,
          orders: 1,
        },
      },
      { $sort: { revenue: -1 } },
    ]);
  },
};
