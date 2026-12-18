import { Payment, type PaymentDoc } from "./payment.model.js";

export const paymentService = {
  create(data: Partial<PaymentDoc>): Promise<PaymentDoc> {
    return Payment.create(data);
  },

  findAll(): Promise<PaymentDoc[]> {
    return Payment.find().populate("orderId").exec();
  },

  findById(id: string): Promise<PaymentDoc | null> {
    return Payment.findById(id).populate("orderId").exec();
  },

  findByBuyer(buyerEmail: string): Promise<PaymentDoc[]> {
    return Payment.find({ buyerEmail }).populate("orderId").exec();
  },

  findByIdForBuyer(id: string, buyerEmail: string): Promise<PaymentDoc | null> {
    return Payment.findOne({ _id: id, buyerEmail }).populate("orderId").exec();
  },

  findByOperator(operatorEmail: string): Promise<PaymentDoc[]> {
    return Payment.find({ operatorEmail }).populate("orderId").exec();
  },

  updateById(id: string, data: Partial<PaymentDoc>): Promise<PaymentDoc | null> {
    return Payment.findByIdAndUpdate(id, data, { returnDocument: "after" }).exec();
  },

  deleteById(id: string): Promise<PaymentDoc | null> {
    return Payment.findByIdAndDelete(id).exec();
  },
};
