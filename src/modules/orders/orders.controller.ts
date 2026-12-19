import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as ordersService from "./orders.service.js";

export const createOrder = asyncHandler(async (req: Request, res: Response) => {
  const data = await ordersService.createOrder(req.user!, req.body as Record<string, unknown>);
  return sendSuccess(res, data, { status: 201, message: "Order created. Continue to secure checkout." });
});

export const myOrders = asyncHandler(async (req: Request, res: Response) => {
  const data = await ordersService.getBuyerOrders(req.user!, req.query as Record<string, unknown>);
  return sendSuccess(res, data);
});

export const getOrder = asyncHandler(async (req: Request, res: Response) => {
  const data = await ordersService.getOrderById(req.user!, String(req.params.id));
  return sendSuccess(res, data);
});

export const sellerSales = asyncHandler(async (req: Request, res: Response) => {
  const result = await ordersService.getSellerSales(req.user!, req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.summary });
});

export const adminOrders = asyncHandler(async (req: Request, res: Response) => {
  const result = await ordersService.listAdminOrders(req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

/**
 * Secure download — only buyers with a PAID order for this product receive the asset.
 * Generates a licensed download receipt (text package) tied to the paid order.
 */
export const downloadProduct = asyncHandler(async (req: Request, res: Response) => {
  const { product, order } = await ordersService.getDownloadEntitlement(req.user!, String(req.params.productId));
  const licenseKey = `PM-${order._id.toString().slice(-8).toUpperCase()}-${product._id.toString().slice(-8).toUpperCase()}`;
  const slug = product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "asset";

  const content = [
    "PIXELMART — DIGITAL ASSET LICENSE & DOWNLOAD RECEIPT",
    "====================================================",
    "",
    `Product      : ${product.name}`,
    `Category     : ${product.category}`,
    `File type    : ${product.fileType}${product.fileSize ? ` (${product.fileSize})` : ""}`,
    `Seller       : ${product.sellerName}`,
    "",
    `Order number : ${order.orderNumber}`,
    `Transaction  : ${order.transactionId ?? "N/A"}`,
    `Purchased on : ${(order.paidAt ?? order.createdAt).toISOString()}`,
    `Licensed to  : ${req.user!.name} <${req.user!.email}>`,
    `License key  : ${licenseKey}`,
    "",
    "LICENSE",
    "-------",
    "This purchase grants you a non-exclusive, non-transferable license to use",
    "the digital asset in personal and commercial projects. Redistribution or",
    "resale of the source files, in whole or in part, is not permitted.",
    "",
    "Thank you for supporting independent creators on PixelMart.",
    `Downloaded at: ${new Date().toISOString()}`,
    "",
  ].join("\n");

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="pixelmart-${slug}-${order.orderNumber}.txt"`);
  res.setHeader("Cache-Control", "no-store");
  res.status(200).send(content);
});
