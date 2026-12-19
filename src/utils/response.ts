import type { Response } from "express";

interface SuccessOptions {
  status?: number;
  message?: string;
  meta?: Record<string, unknown>;
}

/** Standard success envelope: { success: true, message?, data, meta? } */
export function sendSuccess<T>(res: Response, data: T, options: SuccessOptions = {}): Response {
  const { status = 200, message, meta } = options;
  const body: Record<string, unknown> = { success: true };
  if (message) body.message = message;
  body.data = data ?? null;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}
