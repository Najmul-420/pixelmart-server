import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as service from "./categories.service.js";

export const listCategories = asyncHandler(async (_req: Request, res: Response) => {
  const data = await service.listCategories();
  return sendSuccess(res, data);
});

export const createCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.createCategory(req.body as Record<string, unknown>);
  return sendSuccess(res, data, { status: 201, message: "Category created." });
});

export const updateCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.updateCategory(String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, { message: "Category updated." });
});

export const deleteCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.deleteCategory(String(req.params.id));
  return sendSuccess(res, data, { message: "Category deleted." });
});
