import { AiInsight, type AiInsightDoc } from "./ai.model.js";

export const aiService = {
  create(data: Partial<AiInsightDoc>): Promise<AiInsightDoc> {
    return AiInsight.create(data);
  },

  findAll(): Promise<AiInsightDoc[]> {
    return AiInsight.find().exec();
  },

  findById(id: string): Promise<AiInsightDoc | null> {
    return AiInsight.findById(id).exec();
  },

  updateById(
    id: string,
    data: Partial<AiInsightDoc>,
  ): Promise<AiInsightDoc | null> {
    return AiInsight.findByIdAndUpdate(id, data, { new: true }).exec();
  },

  deleteById(id: string): Promise<AiInsightDoc | null> {
    return AiInsight.findByIdAndDelete(id).exec();
  },
};
