import { GoogleGenAI, type Schema } from "@google/genai";

import { config } from "../../config/env.js";

export interface GeminiRequest {
  systemInstruction: string;
  prompt: string;
  schema: Schema;
}

/** Minimal seam so tests can simulate Gemini without network or credentials. */
export interface GeminiClient {
  generate(request: GeminiRequest): Promise<string>;
}

export class GeminiTimeoutError extends Error {
  readonly status = 504;
  constructor(timeoutMs: number) {
    super(`Gemini request timed out after ${timeoutMs}ms`);
    this.name = "GeminiTimeoutError";
  }
}

/**
 * Official Google Gen AI SDK client. API key never leaves the server; every
 * call is bounded so a slow provider cannot exhaust a Vercel function budget.
 */
export const createGeminiClient = (
  apiKey: string,
  model: string,
  timeoutMs = config.gemini.timeoutMs,
): GeminiClient => {
  const genai = new GoogleGenAI({ apiKey });

  return {
    async generate({ systemInstruction, prompt, schema }) {
      try {
        const response = await genai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: schema,
            temperature: 0.2,
            abortSignal: AbortSignal.timeout(timeoutMs),
          },
        });
        return response.text ?? "";
      } catch (error) {
        if (
          error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "AbortError" ||
            /timeout|aborted/i.test(error.message))
        ) {
          throw new GeminiTimeoutError(timeoutMs);
        }
        throw error;
      }
    },
  };
};

/** Diagnostic helper: verifies GEMINI_MODEL is available to the configured key. */
export const listAvailableGeminiModels = async (
  apiKey: string,
): Promise<string[]> => {
  const genai = new GoogleGenAI({ apiKey });
  const page = await genai.models.list();
  return (page.page ?? []).map((model) => model.name ?? "").filter(Boolean);
};
