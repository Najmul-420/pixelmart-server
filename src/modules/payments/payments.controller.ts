import type { Request, Response } from "express";
import { badRequest } from "../../utils/ApiError.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { sendSuccess } from "../../utils/response.js";
import * as paymentsService from "./payments.service.js";

export const createCheckoutSession = asyncHandler(async (req: Request, res: Response) => {
  const data = await paymentsService.createCheckoutSession(req.user!, req.body as Record<string, unknown>);
  return sendSuccess(res, data, { status: 201, message: "Stripe checkout session created." });
});

export const verifySession = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.query.session_id ?? req.query.sessionId ?? "");
  const data = await paymentsService.verifyCheckoutSession(req.user!, sessionId);
  const message = data.alreadyPaid ? "Payment already confirmed." : "Payment confirmed. Your order is complete!";
  return sendSuccess(res, data, { message });
});

export const listTransactions = asyncHandler(async (req: Request, res: Response) => {
  const result = await paymentsService.listTransactions(req.query as Record<string, unknown>);
  return sendSuccess(res, result.data, { meta: result.meta });
});

/** Raw-body Stripe webhook handler (mounted before express.json in app.ts). */
export const stripeWebhook = async (req: Request, res: Response) => {
  try {
    const signature = req.headers["stripe-signature"];
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === "string" ? req.body : "");
    if (rawBody.length === 0) throw badRequest("Empty webhook payload.");
    const result = await paymentsService.handleStripeWebhook(rawBody, typeof signature === "string" ? signature : undefined);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    const status = error instanceof Error && "statusCode" in error ? Number((error as { statusCode?: number }).statusCode) : 400;
    res.status(status || 400).json({
      success: false,
      message: error instanceof Error ? error.message : "Webhook processing failed.",
    });
  }
};
