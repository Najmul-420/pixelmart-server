import type { Request, Response } from "express";
import { badRequest } from "../../utils/ApiError.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { pickNumber, pickString, round2 } from "../../utils/query.js";
import { sendSuccess } from "../../utils/response.js";
import * as service from "./coupons.service.js";

export const validateCoupon = asyncHandler(async (req: Request, res: Response) => {
  const subtotal = pickNumber(req.body?.subtotal);
  if (subtotal === undefined || subtotal < 0) throw badRequest("A valid order subtotal is required.");
  const { coupon, discount } = await service.validateCouponForSubtotal(req.body?.code, subtotal);
  return sendSuccess(res, {
    code: coupon.code,
    description: coupon.description ?? "",
    discountType: coupon.discountType,
    value: coupon.value,
    discount,
    total: round2(Math.max(0, subtotal - discount)),
  }, { message: "Coupon applied successfully." });
});

export const listCoupons = asyncHandler(async (_req: Request, res: Response) => {
  const data = await service.listCoupons();
  return sendSuccess(res, data);
});

export const createCoupon = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.createCoupon(req.body as Record<string, unknown>);
  return sendSuccess(res, data, { status: 201, message: "Coupon created successfully." });
});

export const updateCoupon = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.updateCoupon(String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, { message: "Coupon updated successfully." });
});

export const deleteCoupon = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.deleteCoupon(String(req.params.id));
  return sendSuccess(res, data, { message: "Coupon deleted successfully." });
});

export const lookupCouponCode = pickString;
