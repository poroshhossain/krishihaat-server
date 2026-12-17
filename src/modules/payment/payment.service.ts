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

  updateById(
    id: string,
    data: Partial<PaymentDoc>,
  ): Promise<PaymentDoc | null> {
    return Payment.findByIdAndUpdate(id, data, { new: true }).exec();
  },

  deleteById(id: string): Promise<PaymentDoc | null> {
    return Payment.findByIdAndDelete(id).exec();
  },
};
