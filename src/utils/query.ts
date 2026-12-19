import { ObjectId } from "mongodb";
import { ApiError } from "./ApiError.js";

export function toObjectId(value: unknown, label = "id"): ObjectId {
  if (value instanceof ObjectId) return value;
  if (typeof value !== "string" || !/^[a-fA-F0-9]{24}$/.test(value)) {
    throw new ApiError(400, `Invalid ${label}.`);
  }
  return new ObjectId(value);
}

export function isObjectIdString(value: unknown): value is string {
  return typeof value === "string" && /^[a-fA-F0-9]{24}$/.test(value);
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function pickString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function pickNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export interface Pagination {
  page: number;
  limit: number;
  skip: number;
}

export function parsePagination(
  query: Record<string, unknown>,
  defaultLimit = 12,
  maxLimit = 60
): Pagination {
  const rawPage = pickNumber(query.page);
  const rawLimit = pickNumber(query.limit);
  const page = rawPage && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const limit = rawLimit && rawLimit >= 1 ? Math.min(Math.floor(rawLimit), maxLimit) : defaultLimit;
  return { page, limit, skip: (page - 1) * limit };
}

export function buildMeta(total: number, page: number, limit: number): { total: number; page: number; limit: number; totalPages: number } {
  return {
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function isHttpUrl(value: string): boolean {
  if (value.startsWith("/")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter((item) => item.length > 0);
  }
  if (typeof value === "string") {
    return value
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  return [];
}
