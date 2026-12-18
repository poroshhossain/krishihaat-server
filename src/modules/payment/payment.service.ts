import { pageResponse, paginate, type PaginationQuery } from "../../utils/pagination.js";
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

  /** Buyer's own payment history, paginated on the server. */
  async findPageByBuyer(buyerEmail: string, query: PaginationQuery) {
    const { skip, limit, page } = paginate(query);
    const filter = { buyerEmail };
    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("orderId")
        .exec(),
      Payment.countDocuments(filter).exec(),
    ]);
    return pageResponse("payments", payments, total, page, limit);
  },

  findByIdForBuyer(id: string, buyerEmail: string): Promise<PaymentDoc | null> {
    return Payment.findOne({ _id: id, buyerEmail }).populate("orderId").exec();
  },

  findByOperator(operatorEmail: string): Promise<PaymentDoc[]> {
    return Payment.find({ operatorEmail }).populate("orderId").exec();
  },

  /** Payment validation looks up records by order or by transaction id. */
  findByOrderId(orderId: string): Promise<PaymentDoc | null> {
    return Payment.findOne({ orderId }).exec();
  },

  findByTranId(tranId: string): Promise<PaymentDoc | null> {
    return Payment.findOne({ tranId }).exec();
  },

  updateById(id: string, data: Partial<PaymentDoc>): Promise<PaymentDoc | null> {
    return Payment.findByIdAndUpdate(id, data, { returnDocument: "after" }).exec();
  },

  deleteById(id: string): Promise<PaymentDoc | null> {
    return Payment.findByIdAndDelete(id).exec();
  },
};
