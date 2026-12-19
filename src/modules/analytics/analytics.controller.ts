import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as analyticsService from "./analytics.service.js";

export const buyerAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const data = await analyticsService.getBuyerAnalytics(req.user!);
  return sendSuccess(res, data);
});

export const sellerAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const data = await analyticsService.getSellerAnalytics(req.user!);
  return sendSuccess(res, data);
});

export const adminAnalytics = asyncHandler(async (_req: Request, res: Response) => {
  const data = await analyticsService.getAdminAnalytics();
  return sendSuccess(res, data);
});
