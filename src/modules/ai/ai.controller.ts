import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as aiService from "./ai.service.js";

export const recommend = asyncHandler(async (req: Request, res: Response) => {
  const body = (req.method === "GET" ? req.query : req.body) as Record<string, unknown>;
  const result = await aiService.recommendProducts(body);
  return sendSuccess(res, result.data, { meta: result.meta });
});
