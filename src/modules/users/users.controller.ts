import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import { serializeUser } from "../../utils/serializers.js";
import * as usersService from "./users.service.js";

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  return sendSuccess(res, serializeUser(req.user));
});

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  const data = await usersService.updateMe(req.user!, req.body as Record<string, unknown>);
  return sendSuccess(res, data, { message: "Profile updated successfully." });
});

export const getWishlist = asyncHandler(async (req: Request, res: Response) => {
  const data = await usersService.getWishlist(req.user!);
  return sendSuccess(res, data);
});

export const addToWishlist = asyncHandler(async (req: Request, res: Response) => {
  const data = await usersService.addToWishlist(req.user!, String(req.params.productId));
  return sendSuccess(res, data, { message: "Added to your wishlist." });
});

export const removeFromWishlist = asyncHandler(async (req: Request, res: Response) => {
  const data = await usersService.removeFromWishlist(req.user!, String(req.params.productId));
  return sendSuccess(res, data, { message: "Removed from your wishlist." });
});

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const result = await usersService.listUsers(req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const changeUserRole = asyncHandler(async (req: Request, res: Response) => {
  const data = await usersService.changeUserRole(req.user!, String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, { message: `User role updated to ${data?.role}.` });
});

export const changeUserStatus = asyncHandler(async (req: Request, res: Response) => {
  const data = await usersService.changeUserStatus(req.user!, String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, {
    message: data?.status === "blocked" ? "User has been blocked." : "User has been unblocked.",
  });
});
