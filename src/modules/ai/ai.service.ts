import { Type, type Schema } from "@google/genai";
import { Types } from "mongoose";
import { config, requireConfigValue } from "../../config/env.js";
import { AiError } from "../../errors/AppError.js";
import { Batch } from "../batch/batch.model.js";
import { BD_DISTRICTS } from "../user/user.model.js";
import {
  createGeminiClient,
  GeminiTimeoutError,
  type GeminiClient,
  type GeminiRequest,
} from "./gemini.client.js";
import {
  geminiIntentSchema,
  geminiRecommendationSchema,
  type GeminiIntent,
} from "./ai.validation.js";

export interface HarvestBatchResult {
  id: string;
  link: string;
  title: string;
  cropName: string;
  category: string;
  district: string;
  harvestDate: string;
  availableKg: number;
  totalKg: number;
  pricePerKg: number;
  minOrderKg: number;
  deliveryCharge: number;
  operatorName: string;
  farmName: string;
}

export interface HarvestAssistantResponse {
  answer: string;
  intent: GeminiIntent;
  batches: HarvestBatchResult[];
  meta: { model: string; matched: number };
}

const INTENT_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    crop: { type: Type.STRING, description: "Crop or category keyword, e.g. mango" },
    district: { type: Type.STRING, description: "Bangladesh district, e.g. Dhaka" },
    quantityKg: { type: Type.NUMBER, description: "Requested kilograms" },
    harvestMonth: { type: Type.STRING, description: "Month in YYYY-MM format" },
  },
};

const RECOMMENDATION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    answer: { type: Type.STRING, description: "Friendly explanation for the buyer" },
    rankedIds: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Batch IDs from the supplied list, best first",
    },
  },
  required: ["answer", "rankedIds"],
};

const SYSTEM_INSTRUCTION = `You are KrishiHaat Harvest Assistant.

You help buyers discover fresh seasonal agricultural products available on KrishiHaat, a Bangladesh farm-to-buyer marketplace. Buyers pre-order kilograms of upcoming harvests before they are picked.

You should:
- Understand crop preferences, requested quantity in kg and the buyer's district.
- Recommend relevant OPEN harvest batches using only the structured batch data supplied to you.
- Explain real availability (availableKg), price per kg, district, harvest date and crop.
- Give helpful general agricultural information when it is relevant.
- Stay focused on KrishiHaat and agriculture; politely redirect unrelated requests.

You must NEVER:
- Invent batches, crop prices, farm details, availability or delivery promises.
- Return any batch ID that is not present in the supplied batch list.
- Claim a payment, order or delivery has been made.
- Ask for or repeat personal information (name, email, phone, address).

When no matching batches exist, say so clearly and suggest trying a different crop, district, quantity or month.

You perform two tasks:
1. Extract structured intent (crop/category keyword, Bangladesh district, kilograms, harvest month as YYYY-MM) from the buyer's message.
2. Rank and explain ONLY the actual batches supplied to you, using IDs from that list. Be warm, concise and practical.`;

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseJson = (text: string): unknown => {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  return JSON.parse(cleaned);
};

const monthRange = (month?: string) => {
  if (!month) return undefined;
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber || monthNumber < 1 || monthNumber > 12) return undefined;
  return {
    $gte: new Date(Date.UTC(year, monthNumber - 1, 1)),
    $lte: new Date(Date.UTC(year, monthNumber, 0, 23, 59, 59, 999)),
  };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const asAiError = (error: unknown): AiError => {
  const status = (error as { status?: number }).status;
  const name = error instanceof Error ? error.name : "Error";
  // Log only sanitized metadata — never API keys or raw response bodies.
  console.error("[AI] Gemini request failed", { status, name });
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof GeminiTimeoutError || status === 504) {
    return new AiError("Gemini took too long to respond. Please try again.", 504, true);
  }
  if (/Missing required environment variable: GEMINI_API_KEY/i.test(message)) {
    return new AiError("Harvest assistant is not configured on the server.", 503);
  }
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(message)) {
    return new AiError("Harvest assistant authentication failed. Please contact support.", 503);
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|QUOTA|RATE_LIMIT/i.test(message)) {
    return new AiError(
      "Gemini is busy right now (free-tier limit). Please try again shortly.",
      503,
      true,
    );
  }
  return new AiError("Harvest assistant is temporarily unavailable.", 502, true);
};

/** Deterministic, strictly database-grounded explanation when ranking is throttled. */
const groundedFallbackAnswer = (
  intent: GeminiIntent,
  batches: HarvestBatchResult[],
): string => {
  if (batches.length === 0) {
    return "I couldn't find any open batches matching that request right now. Try a different crop, district, quantity or month.";
  }
  const parts = batches.slice(0, 3).map(
    (batch) =>
      `${batch.title} in ${batch.district}: ${batch.availableKg} kg available at ${batch.pricePerKg} BDT/kg (minimum ${batch.minOrderKg} kg, harvest ${new Date(batch.harvestDate).toLocaleDateString("en-GB", { timeZone: "UTC" })}, ${batch.farmName}).`,
  );
  const context = [
    intent.crop ? ` for ${intent.crop}` : "",
    intent.district ? ` in ${intent.district}` : "",
    intent.quantityKg ? ` (${intent.quantityKg} kg requested)` : "",
  ].join("");
  return `Here are real open KrishiHaat harvests${context}: ${parts.join(" ")} Open a batch below to pre-order.`;
};

export const createAiService = (options: { gemini?: GeminiClient; model?: string } = {}) => {
  const model = options.model ?? config.gemini.model;
  const client = (): GeminiClient =>
    options.gemini ??
    createGeminiClient(
      requireConfigValue(config.gemini.apiKey, "GEMINI_API_KEY"),
      model,
      config.gemini.timeoutMs,
    );

  const generate = async (request: GeminiRequest): Promise<string> => {
    try {
      return await client().generate(request);
    } catch (error) {
      const status = (error as { status?: number }).status;
      // Retry only transient network/5xx; never retry quota, auth, validation or timeout.
      const transient =
        !(error instanceof GeminiTimeoutError) &&
        (status === undefined || (status >= 500 && status !== 504));
      if (transient) {
        await sleep(250);
        try {
          return await client().generate(request);
        } catch (retryError) {
          throw asAiError(retryError);
        }
      }
      throw asAiError(error);
    }
  };

  return {
    async harvestAssistant(message: string): Promise<HarvestAssistantResponse> {
      // 1. Let Gemini understand the natural-language request. Provide the
      // current UTC date explicitly so "this month" resolves against real time.
      const now = new Date();
      const currentMonth = now.toISOString().slice(0, 7);
      const intentText = await generate({
        systemInstruction: `${SYSTEM_INSTRUCTION}\nExtract only the structured intent. Use YYYY-MM for harvestMonth. Today's date (UTC) is ${now.toISOString().slice(0, 10)}. "This month" is ${currentMonth}. Omit optional fields when absent; never output "null" or "none" as a string.`,
        prompt: `Buyer message: ${message}`,
        schema: INTENT_SCHEMA,
      });
      let intentRaw: unknown;
      try {
        intentRaw = parseJson(intentText);
      } catch {
        throw new AiError("Harvest assistant returned an unreadable response.", 502);
      }
      // Guard against string "null" / "none" values from smaller models.
      const normalizedIntent =
        intentRaw && typeof intentRaw === "object" && !Array.isArray(intentRaw)
          ? Object.fromEntries(
              Object.entries(intentRaw as Record<string, unknown>).map(([key, value]) => [
                key,
                typeof value === "string" && /^(null|none|n\/a|-)$/i.test(value.trim())
                  ? undefined
                  : value,
              ]),
            )
          : intentRaw;
      const parsedIntent = geminiIntentSchema.safeParse(normalizedIntent);
      if (!parsedIntent.success) {
        throw new AiError("Harvest assistant could not understand that request.", 422);
      }
      const intent = parsedIntent.data;

      // 2. Search REAL open batches in MongoDB using the extracted intent.
      const filter: Record<string, unknown> = {
        status: "open",
        availableKg: intent.quantityKg ? { $gte: intent.quantityKg } : { $gt: 0 },
      };
      if (intent.crop) {
        const pattern = new RegExp(escapeRegex(intent.crop.trim()), "i");
        filter.$or = [{ cropName: pattern }, { category: pattern }, { title: pattern }];
      }
      const district = BD_DISTRICTS.find(
        (value) => value.toLowerCase() === (intent.district ?? "").toLowerCase(),
      );
      if (district) filter.district = district;
      // "This month" pre-orders legitimately include imminent next-month harvests.
      const nextMonthDate = new Date();
      nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
      const harvestRange =
        intent.harvestMonth === currentMonth
          ? {
              $gte: new Date(`${currentMonth}-01T00:00:00.000Z`),
              $lte: new Date(
                Date.UTC(
                  nextMonthDate.getUTCFullYear(),
                  nextMonthDate.getUTCMonth() + 1,
                  0,
                  23,
                  59,
                  59,
                  999,
                ),
              ),
            }
          : monthRange(intent.harvestMonth);
      if (harvestRange) filter.harvestDate = harvestRange;

      const docs = await Batch.find(filter)
        .sort({ harvestDate: 1, availableKg: -1 })
        .limit(10)
        .lean()
        .exec();

      const candidates: HarvestBatchResult[] = docs.map((doc) => {
        const id = (doc as unknown as { _id: { toString(): string } })._id.toString();
        return {
          id,
          link: `/batches/${id}`,
          title: doc.title,
          cropName: doc.cropName,
          category: doc.category,
          district: doc.district,
          harvestDate: new Date(doc.harvestDate).toISOString(),
          availableKg: doc.availableKg,
          totalKg: doc.totalKg,
          pricePerKg: doc.pricePerKg,
          minOrderKg: doc.minOrderKg,
          deliveryCharge: doc.deliveryCharge,
          operatorName: doc.operatorName,
          farmName: doc.farmName,
        };
      });

      if (candidates.length === 0) {
        return {
          answer:
            "I couldn't find any open batches matching that request right now. Try a different crop, district, quantity or month.",
          intent,
          batches: [],
          meta: { model, matched: 0 },
        };
      }

      // 3. Gemini ranks/explains only supplied real data. If the provider is
      // throttled or slow on this second call, fall back to a strictly
      // database-grounded factual answer instead of failing the whole request.
      let answer: string;
      let rankedIds: string[] = [];
      try {
        const recommendationText = await generate({
          systemInstruction: SYSTEM_INSTRUCTION,
          prompt: `Buyer message: ${message}\nActual batches (JSON): ${JSON.stringify(candidates)}`,
          schema: RECOMMENDATION_SCHEMA,
        });
        let recommendationRaw: unknown;
        try {
          recommendationRaw = parseJson(recommendationText);
        } catch {
          throw new AiError("Harvest assistant returned an unreadable response.", 502);
        }
        const recommendation = geminiRecommendationSchema.safeParse(recommendationRaw);
        if (!recommendation.success) {
          throw new AiError("Harvest assistant returned an invalid response.", 502);
        }
        answer = recommendation.data.answer;
        rankedIds = recommendation.data.rankedIds;
      } catch (error) {
        if (!(error instanceof AiError && error.providerFailure)) throw error;
        console.warn("[AI] using database-grounded ranking fallback");
        answer = groundedFallbackAnswer(intent, candidates);
        rankedIds = candidates.map((batch) => batch.id);
      }

      const byId = new Map(candidates.map((batch) => [batch.id, batch]));
      const ordered: HarvestBatchResult[] = [];
      for (const id of rankedIds) {
        const batch = byId.get(id);
        if (batch && !ordered.includes(batch)) ordered.push(batch);
      }
      for (const batch of candidates) {
        if (!ordered.includes(batch)) ordered.push(batch);
      }

      // Final verification: confirm every returned batch is still open with
      // stock in MongoDB before sending links to the buyer.
      const live = await Batch.find({
        _id: { $in: ordered.map((batch) => new Types.ObjectId(batch.id)) },
        status: "open",
        availableKg: { $gt: 0 },
      })
        .select("_id")
        .lean()
        .exec();
      const liveIds = new Set(live.map((row) => String((row as { _id: unknown })._id)));
      const verified = ordered.filter((batch) => liveIds.has(batch.id));

      return {
        answer: verified.length > 0 ? answer : groundedFallbackAnswer(intent, []),
        intent,
        batches: verified,
        meta: { model, matched: verified.length },
      };
    },
  };
};

export const aiService = createAiService();
export type AiService = ReturnType<typeof createAiService>;
