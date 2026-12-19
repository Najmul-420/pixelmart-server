import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as reviewsService from "./reviews.service.js";

export const productReviews = asyncHandler(async (req: Request, res: Response) => {
  const result = await reviewsService.getProductReviews(String(req.params.productId));
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const featuredReviews = asyncHandler(async (req: Request, res: Response) => {
  const limit = Number.parseInt(String(req.query.limit ?? "6"), 10) || 6;
  const data = await reviewsService.getFeaturedReviews(limit);
  return sendSuccess(res, data);
});

export const myReviews = asyncHandler(async (req: Request, res: Response) => {
  const data = await reviewsService.getMyReviews(req.user!);
  return sendSuccess(res, data);
});

export const sellerReviews = asyncHandler(async (req: Request, res: Response) => {
  const result = await reviewsService.getSellerReviews(req.user!, req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const adminReviews = asyncHandler(async (req: Request, res: Response) => {
  const result = await reviewsService.listAdminReviews(req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const reviewEligibility = asyncHandler(async (req: Request, res: Response) => {
  const data = await reviewsService.getReviewEligibility(req.user!, String(req.params.productId));
  return sendSuccess(res, data);
});

export const createReview = asyncHandler(async (req: Request, res: Response) => {
  const data = await reviewsService.createReview(req.user!, req.body as Record<string, unknown>);
  return sendSuccess(res, data, { status: 201, message: "Review published. Thank you for your feedback!" });
});

export const updateReview = asyncHandler(async (req: Request, res: Response) => {
  const data = await reviewsService.updateReview(req.user!, String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, { message: "Review updated." });
});

export const deleteReview = asyncHandler(async (req: Request, res: Response) => {
  const data = await reviewsService.deleteReview(req.user!, String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, {
    message: data.moderationReason ? "Review removed by moderation." : "Review deleted.",
  });
});
