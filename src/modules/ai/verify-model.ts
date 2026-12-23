import { Type } from "@google/genai";

import { config, requireConfigValue } from "../../config/env.js";
import { createGeminiClient, listAvailableGeminiModels } from "./gemini.client.js";

/** Diagnostic CLI: confirms GEMINI_MODEL is available to GEMINI_API_KEY. */
const main = async (): Promise<void> => {
  const apiKey = requireConfigValue(config.gemini.apiKey, "GEMINI_API_KEY");
  const model = config.gemini.model;
  const available = await listAvailableGeminiModels(apiKey);
  const names = available.map((name) => name.replace(/^models\//, ""));
  if (!names.includes(model.replace(/^models\//, ""))) {
    throw new Error(
      `GEMINI_MODEL="${model}" is not available to this API key. Available models: ${names.slice(0, 15).join(", ")}`,
    );
  }
  const text = await createGeminiClient(apiKey, model, config.gemini.timeoutMs).generate({
    systemInstruction: "Reply with JSON only.",
    prompt: 'Return {"ok":true}',
    schema: {
      type: Type.OBJECT,
      properties: { ok: { type: Type.BOOLEAN } },
      required: ["ok"],
    },
  });
  if (!/"ok"\s*:\s*true/.test(text)) {
    throw new Error("Gemini model probe returned an unexpected response");
  }
  console.log(`GEMINI_MODEL="${model}" verified and responding.`);
};

main().catch((error: unknown) => {
  // Sanitized diagnostics only — never log provider response bodies or keys.
  console.error("Gemini model verification failed", {
    status: (error as { status?: number }).status,
    name: error instanceof Error ? error.name : "Error",
  });
  process.exitCode = 1;
});
