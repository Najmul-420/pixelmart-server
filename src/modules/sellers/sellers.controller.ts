import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as sellersService from "./sellers.service.js";

export const applyAsSeller = asyncHandler(async (req: Request, res: Response) => {
  const data = await sellersService.applyAsSeller(req.user!, req.body as Record<string, unknown>);
  return sendSuccess(res, data, {
    status: 201,
    message: "Seller application submitted. Our team will review it shortly.",
  });
});

export const getMyApplication = asyncHandler(async (req: Request, res: Response) => {
  const data = await sellersService.getMyApplication(req.user!);
  return sendSuccess(res, data);
});

export const listApplications = asyncHandler(async (req: Request, res: Response) => {
  const result = await sellersService.listApplications(req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const reviewApplication = asyncHandler(async (req: Request, res: Response) => {
  const data = await sellersService.reviewApplication(req.user!, String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, {
    message:
      data?.status === "approved"
        ? "Application approved. The applicant is now a seller."
        : "Application rejected.",
  });
});

export const featuredCreators = asyncHandler(async (req: Request, res: Response) => {
  const limit = Number.parseInt(String(req.query.limit ?? "4"), 10) || 4;
  const data = await sellersService.getFeaturedCreators(limit);
  return sendSuccess(res, data);
});

export const requestVerification = asyncHandler(async (req: Request, res: Response) => {
  const data = await sellersService.requestVerification(req.user!);
  return sendSuccess(res, data, { message: "Verification request submitted for admin review." });
});

export const listVerificationRequests = asyncHandler(async (_req: Request, res: Response) => {
  const data = await sellersService.listVerificationRequests();
  return sendSuccess(res, data);
});

export const reviewVerification = asyncHandler(async (req: Request, res: Response) => {
  const data = await sellersService.reviewVerification(String(req.params.userId), req.body as Record<string, unknown>);
  return sendSuccess(res, data, {
    message: data?.isVerifiedSeller ? "Seller verified successfully." : "Verification request rejected.",
  });
});
