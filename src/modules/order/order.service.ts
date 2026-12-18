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

  findByIdForBuyer(id: string, buyerEmail: string): Promise<OrderDoc | null> {
    return Order.findOne({ _id: id, buyerEmail }).populate("batchId").exec();
  },

  /** Operators only see orders placed against their own batches. */
  findByOperator(operatorEmail: string): Promise<OrderDoc[]> {
    return Order.find({ operatorEmail }).populate("batchId").exec();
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
