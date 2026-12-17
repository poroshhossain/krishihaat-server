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

  updateById(id: string, data: Partial<BatchDoc>): Promise<BatchDoc | null> {
    return Batch.findByIdAndUpdate(id, data, { new: true }).exec();
  },

  deleteById(id: string): Promise<BatchDoc | null> {
    return Batch.findByIdAndDelete(id).exec();
  },
};
