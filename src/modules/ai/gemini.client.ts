import { GoogleGenAI, type Schema } from "@google/genai";

export interface GeminiRequest {
  systemInstruction: string;
  prompt: string;
  schema: Schema;
}

/** Minimal seam so tests can simulate Gemini without network or credentials. */
export interface GeminiClient {
  generate(request: GeminiRequest): Promise<string>;
}

/** Official Google Gen AI SDK (@google/genai) client. API key never leaves server. */
export const createGeminiClient = (apiKey: string, model: string): GeminiClient => {
  const genai = new GoogleGenAI({ apiKey });

  return {
    async generate({ systemInstruction, prompt, schema }) {
      const response = await genai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: schema,
          temperature: 0.2,
        },
      });
      return response.text ?? "";
    },
  };
};
