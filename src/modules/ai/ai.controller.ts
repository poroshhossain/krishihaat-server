import type { Request, Response } from "express";
import { aiService, type AiService } from "./ai.service.js";

export const createAiController = (service: AiService) => ({
  async harvestAssistant(req: Request, res: Response): Promise<Response> {
    const result = await service.harvestAssistant(req.body.message);
    return res.json(result);
  },
});

export const aiController = createAiController(aiService);
