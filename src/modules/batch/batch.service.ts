import { Batch, type BatchDoc } from "./batch.model.js";

export const batchService = {
  create(data: Partial<BatchDoc>): Promise<BatchDoc> {
    return Batch.create(data);
  },

  findAll(): Promise<BatchDoc[]> {
    return Batch.find().populate("cropId").exec();
  },

  findById(id: string): Promise<BatchDoc | null> {
    return Batch.findById(id).populate("cropId").exec();
  },

  /** Operator-scoped reads: an operator only ever sees their own batches. */
  findByOperator(operatorEmail: string): Promise<BatchDoc[]> {
    return Batch.find({ operatorEmail }).populate("cropId").exec();
  },

  updateById(id: string, data: Partial<BatchDoc>): Promise<BatchDoc | null> {
    return Batch.findByIdAndUpdate(id, data, {
      new: true,
      runValidators: true,
    }).exec();
  },

  /** Scoped update: a different operator's batch is treated as not found. */
  updateForOperator(
    id: string,
    data: Partial<BatchDoc>,
    operatorEmail: string,
  ): Promise<BatchDoc | null> {
    return Batch.findOneAndUpdate({ _id: id, operatorEmail }, data, {
      new: true,
      runValidators: true,
    }).exec();
  },

  deleteById(id: string): Promise<BatchDoc | null> {
    return Batch.findByIdAndDelete(id).exec();
  },

  deleteForOperator(id: string, operatorEmail: string): Promise<BatchDoc | null> {
    return Batch.findOneAndDelete({ _id: id, operatorEmail }).exec();
  },
};
