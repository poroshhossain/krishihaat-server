import { Schema, model, type Model } from "mongoose";

export interface AiInsightDoc {
  title: string;
  prompt: string;
  response: string;
  category?: string;
  createdAt: Date;
  updatedAt: Date;
}

const aiInsightSchema = new Schema<AiInsightDoc>(
  {
    title: { type: String, required: true, trim: true },
    prompt: { type: String, required: true, trim: true },
    response: { type: String, required: true, trim: true },
    category: { type: String, trim: true },
  },
  { timestamps: true },
);

export const AiInsight: Model<AiInsightDoc> = model<AiInsightDoc>(
  "AiInsight",
  aiInsightSchema,
);
