import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as productsService from "./products.service.js";

export const listProducts = asyncHandler(async (req: Request, res: Response) => {
  const result = await productsService.listPublicProducts(req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const featuredProducts = asyncHandler(async (req: Request, res: Response) => {
  const limit = Number.parseInt(String(req.query.limit ?? "6"), 10) || 6;
  const data = await productsService.getFeaturedProducts(limit);
  return sendSuccess(res, data);
});

export const trendingProducts = asyncHandler(async (req: Request, res: Response) => {
  const limit = Number.parseInt(String(req.query.limit ?? "8"), 10) || 8;
  const data = await productsService.getTrendingProducts(limit);
  return sendSuccess(res, data);
});

export const getProduct = asyncHandler(async (req: Request, res: Response) => {
  const data = await productsService.getProductDetail(String(req.params.id), req.user);
  return sendSuccess(res, data);
});

export const listMyProducts = asyncHandler(async (req: Request, res: Response) => {
  const result = await productsService.listSellerProducts(req.user!, req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const createProduct = asyncHandler(async (req: Request, res: Response) => {
  const data = await productsService.createProduct(req.user!, req.body as Record<string, unknown>);
  return sendSuccess(res, data, {
    status: 201,
    message: "Product submitted for review. It will be visible once approved.",
  });
});

export const updateProduct = asyncHandler(async (req: Request, res: Response) => {
  const data = await productsService.updateProduct(req.user!, String(req.params.id), req.body as Record<string, unknown>);
  return sendSuccess(res, data, { message: "Product updated successfully." });
});

export const deleteProduct = asyncHandler(async (req: Request, res: Response) => {
  const data = await productsService.deleteProduct(req.user!, String(req.params.id));
  return sendSuccess(res, data, { message: "Product deleted successfully." });
});

export const adminListProducts = asyncHandler(async (req: Request, res: Response) => {
  const result = await productsService.listAdminProducts(req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

export const updateProductStatus = asyncHandler(async (req: Request, res: Response) => {
  const data = await productsService.updateProductStatus(String(req.params.id), req.body as Record<string, unknown>);
  const messages: Record<string, string> = {
    approved: "Product approved and published.",
    rejected: "Product rejected.",
    archived: "Product archived.",
    pending: "Product moved back to pending review.",
  };
  return sendSuccess(res, data, { message: messages[String(data?.status)] ?? "Product status updated." });
});
