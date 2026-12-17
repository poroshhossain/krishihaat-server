import { Order, type OrderDoc } from "./order.model.js";

export const orderService = {
  create(data: Partial<OrderDoc>): Promise<OrderDoc> {
    return Order.create(data);
  },

  findAll(): Promise<OrderDoc[]> {
    return Order.find().populate("batchId").exec();
  },

  findById(id: string): Promise<OrderDoc | null> {
    return Order.findById(id).populate("batchId").exec();
  },

  updateById(id: string, data: Partial<OrderDoc>): Promise<OrderDoc | null> {
    return Order.findByIdAndUpdate(id, data, { new: true }).exec();
  },

  deleteById(id: string): Promise<OrderDoc | null> {
    return Order.findByIdAndDelete(id).exec();
  },
};
