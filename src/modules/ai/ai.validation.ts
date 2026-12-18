import { z } from "zod";

export const harvestAssistantSchema = z
  .object({
    message: z.string().trim().min(3).max(500),
  })
  .strict();

/** Shape we require from Gemini's intent-extraction call. */
export const geminiIntentSchema = z
  .object({
    crop: z.string().max(60).optional(),
    district: z.string().max(60).optional(),
    quantityKg: z.number().positive().optional(),
    harvestMonth: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional(),
  })
  .strict();

/** Shape we require from Gemini's recommendation call. */
export const geminiRecommendationSchema = z
  .object({
    answer: z.string().trim().min(1).max(1200),
    rankedIds: z.array(z.string()).max(10).default([]),
  })
  .strict();

export type HarvestAssistantInput = z.infer<typeof harvestAssistantSchema>;
export type GeminiIntent = z.infer<typeof geminiIntentSchema>;
export type GeminiRecommendation = z.infer<typeof geminiRecommendationSchema>;
