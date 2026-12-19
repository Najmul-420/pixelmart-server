import type { ErrorRequestHandler, RequestHandler } from "express";
import { ApiError } from "../utils/ApiError.js";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);

  let statusCode = 500;
  let message = "Internal server error. Please try again later.";
  let errors: unknown;

  const e = err as {
    statusCode?: number;
    status?: number;
    message?: string;
    errors?: unknown;
    code?: number | string;
    name?: string;
    type?: string;
    details?: unknown;
  };

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    message = err.message;
    errors = err.errors;
  } else if (e?.type === "entity.parse.failed") {
    statusCode = 400;
    message = "Invalid JSON body.";
  } else if (e?.type === "entity.too.large") {
    statusCode = 413;
    message = "Request body is too large.";
  } else if (e?.code === 11000) {
    statusCode = 409;
    message = "A record with these details already exists.";
  } else if (e?.name === "BSONError" || e?.name === "BSONTypeError") {
    statusCode = 400;
    message = "Invalid identifier supplied.";
  } else if (typeof e?.statusCode === "number" && e.statusCode >= 400 && e.statusCode < 500) {
    statusCode = e.statusCode;
    message = e.message || message;
  } else if (typeof e?.status === "number" && e.status >= 400 && e.status < 500) {
    statusCode = e.status;
    message = e.message || message;
  }

  if (statusCode >= 500) {
    console.error("[error]", err);
  }

  const body: Record<string, unknown> = { success: false, message };
  if (errors) body.errors = errors;
  res.status(statusCode).json(body);
};
