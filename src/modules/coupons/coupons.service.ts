import { ObjectId } from "mongodb";
import { collections } from "../../config/db.js";
import type { CouponDocument, DiscountType } from "../../types/models.js";
import { badRequest, conflict, notFound } from "../../utils/ApiError.js";
import { pickNumber, pickString, round2, toObjectId } from "../../utils/query.js";
import { serializeCoupon } from "../../utils/serializers.js";

/** Computes the coupon discount in dollars, never reducing an order below $0.50. */
export function computeCouponDiscount(coupon: Pick<CouponDocument, "discountType" | "value" | "maxDiscount">, subtotal: number): number {
  let discount = 0;
  if (coupon.discountType === "percentage") {
    discount = (subtotal * coupon.value) / 100;
    if (typeof coupon.maxDiscount === "number" && coupon.maxDiscount > 0) {
      discount = Math.min(discount, coupon.maxDiscount);
    }
  } else {
    discount = coupon.value;
  }
  const maxAllowed = Math.max(0, round2(subtotal - 0.5));
  return round2(Math.max(0, Math.min(discount, maxAllowed)));
}

/**
 * Validates a coupon code against a subtotal. Throws a descriptive 400 error when invalid.
 * Shared by coupon validation endpoint and Stripe checkout.
 */
export async function validateCouponForSubtotal(
  rawCode: unknown,
  subtotal: number
): Promise<{ coupon: CouponDocument; discount: number }> {
  const code = pickString(rawCode).toUpperCase();
  if (!code) throw badRequest("Please enter a coupon code.");

  const coupon = await collections.coupons.findOne({ kind: "coupon", code });
  if (!coupon) throw badRequest("This coupon code is not valid.");
  if (!coupon.active) throw badRequest("This coupon is no longer active.");
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    throw badRequest("This coupon has expired.");
  }
  if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
    throw badRequest("This coupon has reached its usage limit.");
  }
  const minPurchase = Number(coupon.minPurchase ?? 0);
  if (subtotal < minPurchase) {
    throw badRequest(`This coupon requires a minimum purchase of $${minPurchase.toFixed(2)}.`);
  }

  const discount = computeCouponDiscount(coupon, subtotal);
  if (discount <= 0) throw badRequest("This coupon does not apply to your order.");
  return { coupon, discount };
}

export async function listCoupons() {
  const items = await collections.coupons.find({ kind: "coupon" }).sort({ createdAt: -1 }).toArray();
  return items.map(serializeCoupon);
}

function validateCouponFields(body: Record<string, unknown>, partial: boolean) {
  const out: Record<string, unknown> = {};

  if (!partial || body.code !== undefined) {
    const code = pickString(body.code).toUpperCase();
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) {
      throw badRequest("Coupon code must be 3–24 characters using letters, numbers, dashes or underscores.");
    }
    out.code = code;
  }
  if (!partial || body.description !== undefined) {
    out.description = pickString(body.description).slice(0, 160);
  }
  if (!partial || body.discountType !== undefined) {
    const discountType = pickString(body.discountType) as DiscountType;
    if (!["percentage", "fixed"].includes(discountType)) {
      throw badRequest('discountType must be either "percentage" or "fixed".');
    }
    out.discountType = discountType;
  }
  if (!partial || body.value !== undefined) {
    const value = pickNumber(body.value);
    if (value === undefined || value <= 0) throw badRequest("Discount value must be greater than 0.");
    out.value = value;
  }
  if (!partial || body.minPurchase !== undefined) {
    const minPurchase = pickNumber(body.minPurchase);
    if (minPurchase !== undefined && minPurchase < 0) throw badRequest("Minimum purchase cannot be negative.");
    out.minPurchase = minPurchase ?? 0;
  }
  if (!partial || body.maxDiscount !== undefined) {
    const maxDiscount = pickNumber(body.maxDiscount);
    if (maxDiscount !== undefined && maxDiscount < 0) throw badRequest("Maximum discount cannot be negative.");
    out.maxDiscount = maxDiscount ?? null;
  }
  if (!partial || body.expiresAt !== undefined) {
    const raw = pickString(body.expiresAt);
    if (!raw) {
      out.expiresAt = null;
    } else {
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) throw badRequest("Expiry date is invalid.");
      out.expiresAt = date;
    }
  }
  if (!partial || body.usageLimit !== undefined) {
    const raw = body.usageLimit;
    if (raw === null || raw === "" || raw === undefined) {
      out.usageLimit = null;
    } else {
      const usageLimit = pickNumber(raw);
      if (usageLimit === undefined || usageLimit < 1 || !Number.isInteger(usageLimit)) {
        throw badRequest("Usage limit must be a whole number of at least 1.");
      }
      out.usageLimit = usageLimit;
    }
  }
  if (!partial || body.active !== undefined) {
    out.active = body.active === undefined ? true : Boolean(body.active);
  }
  return out;
}

export async function createCoupon(body: Record<string, unknown>) {
  const fields = validateCouponFields(body, false);
  const discountType = fields.discountType as DiscountType;
  const value = fields.value as number;
  if (discountType === "percentage" && value > 90) throw badRequest("Percentage discount cannot exceed 90%.");
  if (discountType === "fixed" && value > 50000) throw badRequest("Fixed discount is too large.");

  const existing = await collections.coupons.findOne({ kind: "coupon", code: fields.code as string });
  if (existing) throw conflict("A coupon with this code already exists.");

  const now = new Date();
  const doc = {
    _id: new ObjectId(),
    kind: "coupon" as const,
    code: fields.code as string,
    description: (fields.description as string) ?? "",
    discountType,
    value,
    minPurchase: (fields.minPurchase as number) ?? 0,
    maxDiscount: (fields.maxDiscount as number | null) ?? null,
    expiresAt: (fields.expiresAt as Date | null) ?? null,
    usageLimit: (fields.usageLimit as number | null) ?? null,
    usedCount: 0,
    active: fields.active !== false,
    createdAt: now,
    updatedAt: now,
  };
  await collections.coupons.insertOne(doc);
  return serializeCoupon(doc);
}

export async function updateCoupon(rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "coupon id");
  const existing = await collections.coupons.findOne({ _id: id, kind: "coupon" });
  if (!existing) throw notFound("Coupon not found.");

  const fields = validateCouponFields(body, true);
  if (fields.code && fields.code !== existing.code) {
    const duplicate = await collections.coupons.findOne({ kind: "coupon", code: fields.code as string, _id: { $ne: id } });
    if (duplicate) throw conflict("A coupon with this code already exists.");
  }
  if (fields.discountType === "percentage" && typeof fields.value === "number" && fields.value > 90) {
    throw badRequest("Percentage discount cannot exceed 90%.");
  }
  if (fields.description === undefined && existing.description === undefined) fields.description = "";

  const update = { ...fields, updatedAt: new Date() };
  await collections.coupons.updateOne({ _id: id }, { $set: update });
  return serializeCoupon({ ...existing, ...update, _id: id });
}

export async function deleteCoupon(rawId: string) {
  const id = toObjectId(rawId, "coupon id");
  const existing = await collections.coupons.findOne({ _id: id, kind: "coupon" });
  if (!existing) throw notFound("Coupon not found.");
  await collections.coupons.deleteOne({ _id: id });
  return { id: rawId };
}
