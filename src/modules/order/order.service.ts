import { Types } from "mongoose";
import { BadRequestError } from "../../errors/AppError.js";
import { isObjectId } from "../../utils/objectId.js";
import { pageResponse, paginate, type PaginationQuery } from "../../utils/pagination.js";
import type { ListMyOrdersQuery } from "./order.validation.js";
import { Order, type OrderDoc } from "./order.model.js";

interface Buyer {
  name: string;
  email: string;
}

export const orderService = {
  /** Buyer identity is injected from req.auth, never from the request body. */
  createForBuyer(data: Partial<OrderDoc>, buyer: Buyer): Promise<OrderDoc> {
    return Order.create({
      ...data,
      status: "pending",
      paymentStatus: "unpaid",
      buyerName: buyer.name,
      buyerEmail: buyer.email,
    });
  },

  create(data: Partial<OrderDoc>): Promise<OrderDoc> {
    return Order.create(data);
  },

  findAll(): Promise<OrderDoc[]> {
    return Order.find().populate("batchId").exec();
  },

  findById(id: string): Promise<OrderDoc | null> {
    return Order.findById(id).populate("batchId").exec();
  },

  findByBuyer(buyerEmail: string): Promise<OrderDoc[]> {
    return Order.find({ buyerEmail }).populate("batchId").exec();
  },

  /** Buyer's own order history, paginated and filtered entirely on the server. */
  async findPageByBuyer(buyerEmail: string, query: PaginationQuery | ListMyOrdersQuery) {
    const { skip, limit, page } = paginate(query);
    const filter: Record<string, unknown> = { buyerEmail };
    if ("status" in query && query.status) filter.status = query.status;
    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("batchId").exec(),
      Order.countDocuments(filter).exec(),
    ]);
    return pageResponse("orders", orders, total, page, limit);
  },

  findByIdForBuyer(id: string, buyerEmail: string): Promise<OrderDoc | null> {
    return Order.findOne({ _id: id, buyerEmail }).populate("batchId").exec();
  },

  /** Operators only see orders placed against their own batches. */
  findByOperator(operatorEmail: string): Promise<OrderDoc[]> {
    return Order.find({ operatorEmail }).populate("batchId").exec();
  },

  /** Orders of one batch, with server-side pagination. */
  async findPageByBatch(batchId: string, query: PaginationQuery) {
    if (!isObjectId(batchId)) throw new BadRequestError("Invalid batch id");
    const filter = { batchId: new Types.ObjectId(batchId) };
    const { skip, limit, page } = paginate(query);
    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("batchId").exec(),
      Order.countDocuments(filter).exec(),
    ]);
    return pageResponse("orders", orders, total, page, limit);
  },

  /** Payment module looks up the order by the transaction id it receives. */
  findByTranId(tranId: string): Promise<OrderDoc | null> {
    return Order.findOne({ tranId }).exec();
  },

  updateById(id: string, data: Partial<OrderDoc>): Promise<OrderDoc | null> {
    return Order.findByIdAndUpdate(id, data, {
      returnDocument: "after",
      runValidators: true,
    }).exec();
  },

  deleteById(id: string): Promise<OrderDoc | null> {
    return Order.findByIdAndDelete(id).exec();
  },
};
