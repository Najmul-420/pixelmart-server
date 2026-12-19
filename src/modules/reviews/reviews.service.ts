import { ObjectId, type Filter } from "mongodb";
import { collections } from "../../config/db.js";
import type { ReviewDocument, UserDocument } from "../../types/models.js";
import { badRequest, conflict, forbidden, notFound } from "../../utils/ApiError.js";
import {
  buildMeta,
  escapeRegex,
  parsePagination,
  pickNumber,
  pickString,
  toObjectId,
} from "../../utils/query.js";
import { serializeReview } from "../../utils/serializers.js";
import { recalculateProductRating } from "../products/products.service.js";

function validateRating(value: unknown): number {
  const rating = pickNumber(value);
  if (rating === undefined || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw badRequest("Rating must be a whole number between 1 and 5.");
  }
  return rating;
}

function validateComment(value: unknown): string {
  const comment = pickString(value);
  if (comment.length < 3 || comment.length > 1500) {
    throw badRequest("Review comment must be between 3 and 1500 characters.");
  }
  return comment;
}

function distributionMap(rows: { _id: number; count: number }[]): Record<string, number> {
  const dist: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  for (const row of rows) dist[String(row._id)] = row.count;
  return dist;
}

/** Public: reviews for a product, newest first, with rating summary. */
export async function getProductReviews(rawProductId: string) {
  const productId = toObjectId(rawProductId, "product id");
  const [reviews, agg] = await Promise.all([
    collections.reviews.find({ productId }).sort({ createdAt: -1 }).limit(100).toArray(),
    collections.reviews
      .aggregate<{ _id: number; count: number }>([
        { $match: { productId } },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);
  const total = agg.reduce((sum, row) => sum + row.count, 0);
  const weighted = agg.reduce((sum, row) => sum + row._id * row.count, 0);
  return {
    data: reviews.map(serializeReview),
    meta: {
      total,
      averageRating: total > 0 ? Math.round((weighted / total) * 10) / 10 : 0,
      distribution: distributionMap(agg),
    },
  };
}

/** Public: dynamic customer reviews for the home page (approved products, 4-5 stars). */
export async function getFeaturedReviews(limit = 6) {
  const safeLimit = Math.min(Math.max(limit, 1), 12);
  const items = await collections.reviews
    .aggregate([
      { $match: { rating: { $gte: 4 }, comment: { $exists: true, $ne: "" } } },
      { $lookup: { from: "products", localField: "productId", foreignField: "_id", as: "product" } },
      { $unwind: "$product" },
      { $match: { "product.status": "approved" } },
      { $sort: { rating: -1, createdAt: -1 } },
      { $limit: safeLimit },
      {
        $project: {
          _id: 0,
          id: { $toString: "$_id" },
          productId: { $toString: "$productId" },
          buyerName: 1,
          buyerAvatar: 1,
          rating: 1,
          comment: 1,
          createdAt: 1,
          productName: "$product.name",
          productThumbnail: "$product.thumbnail",
          productCategory: "$product.category",
        },
      },
    ])
    .toArray();
  return items;
}

export async function getMyReviews(user: UserDocument) {
  const docs = await collections.reviews.find({ buyerId: user._id }).sort({ createdAt: -1 }).toArray();
  return docs.map(serializeReview);
}

/** Seller: read-only, filterable reviews across all their products. */
export async function getSellerReviews(user: UserDocument, query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, 12, 60);
  const baseFilter: Filter<ReviewDocument> = { sellerId: user._id };
  const filter: Filter<ReviewDocument> = { ...baseFilter };

  const rating = pickNumber(query.rating);
  if (rating !== undefined && rating >= 1 && rating <= 5) filter.rating = Math.floor(rating);
  const productIdRaw = pickString(query.productId);
  if (productIdRaw) filter.productId = toObjectId(productIdRaw, "product id");

  const [docs, total, agg, baseAgg] = await Promise.all([
    collections.reviews.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.reviews.countDocuments(filter),
    collections.reviews
      .aggregate<{ _id: number; count: number }>([
        { $match: baseFilter },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
      ])
      .toArray(),
    collections.reviews
      .aggregate<{ avg: number; count: number }>([
        { $match: baseFilter },
        { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  const baseTotal = baseAgg[0]?.count ?? 0;
  return {
    data: docs.map(serializeReview),
    meta: {
      ...buildMeta(total, page, limit),
      averageRating: baseTotal > 0 ? Math.round((baseAgg[0]?.avg ?? 0) * 10) / 10 : 0,
      distribution: distributionMap(agg),
      totalSellerReviews: baseTotal,
    },
  };
}

export async function listAdminReviews(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, 15, 60);
  const filter: Filter<ReviewDocument> = {};
  const rating = pickNumber(query.rating);
  if (rating !== undefined && rating >= 1 && rating <= 5) filter.rating = Math.floor(rating);
  const search = pickString(query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ buyerName: rx }, { buyerEmail: rx }, { productName: rx }, { comment: rx }];
  }
  const [docs, total] = await Promise.all([
    collections.reviews.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.reviews.countDocuments(filter),
  ]);
  return { data: docs.map(serializeReview), meta: buildMeta(total, page, limit) };
}

/** Tells the product page whether this user can create / edit / delete a review. */
export async function getReviewEligibility(user: UserDocument, rawProductId: string) {
  const productId = toObjectId(rawProductId, "product id");
  const product = await collections.products.findOne({ _id: productId }, { projection: { sellerId: 1, status: 1 } });
  if (!product) throw notFound("Product not found.");

  const [existing, paidOrder] = await Promise.all([
    collections.reviews.findOne({ productId, buyerId: user._id }),
    collections.orders.findOne({ buyerId: user._id, paymentStatus: "paid", "items.productId": productId }),
  ]);

  const isOwnProduct = product.sellerId.equals(user._id);
  const purchased = Boolean(paidOrder);
  const canReview = purchased && !isOwnProduct && user.role === "buyer" && !existing;

  return {
    productId: rawProductId,
    purchased,
    isOwnProduct,
    canReview,
    existingReview: existing ? serializeReview(existing) : null,
    orderId: paidOrder ? paidOrder._id.toString() : null,
  };
}

/** Creates a review. Only verified buyers (paid order, buyer role) may review, never own products. */
export async function createReview(user: UserDocument, body: Record<string, unknown>) {
  if (user.role !== "buyer") throw forbidden("Only buyer accounts can leave reviews.");

  const productId = toObjectId(body.productId, "product id");
  const rating = validateRating(body.rating);
  const comment = validateComment(body.comment);

  const product = await collections.products.findOne({ _id: productId });
  if (!product) throw notFound("Product not found.");
  if (product.sellerId.equals(user._id)) throw forbidden("Sellers cannot review their own products.");
  if (product.status !== "approved") throw badRequest("Only approved products can be reviewed.");

  const paidOrder = await collections.orders.findOne({
    buyerId: user._id,
    paymentStatus: "paid",
    "items.productId": productId,
  });
  if (!paidOrder) throw forbidden("Only verified buyers who purchased this product can write a review.");

  const existing = await collections.reviews.findOne({ productId, buyerId: user._id });
  if (existing) throw conflict("You have already reviewed this product. Edit your existing review instead.");

  const now = new Date();
  const doc: ReviewDocument = {
    _id: new ObjectId(),
    productId,
    orderId: paidOrder._id,
    buyerId: user._id,
    buyerName: user.name,
    buyerEmail: user.email,
    buyerAvatar: user.image ?? null,
    productName: product.name,
    productThumbnail: product.thumbnail,
    sellerId: product.sellerId,
    rating,
    comment,
    createdAt: now,
    updatedAt: now,
  };
  await collections.reviews.insertOne(doc);

  const stats = await recalculateProductRating(productId);
  return { ...serializeReview(doc), productRating: stats.rating, productReviewCount: stats.reviewCount };
}

/** Buyers can edit their own reviews (rating + comment). */
export async function updateReview(user: UserDocument, rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "review id");
  const existing = await collections.reviews.findOne({ _id: id });
  if (!existing) throw notFound("Review not found.");
  if (!existing.buyerId.equals(user._id)) throw forbidden("You can only edit your own review.");

  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (body.rating !== undefined) update.rating = validateRating(body.rating);
  if (body.comment !== undefined) update.comment = validateComment(body.comment);
  if (Object.keys(update).length === 1) throw badRequest("Provide a rating or comment to update.");

  await collections.reviews.updateOne({ _id: id }, { $set: update });
  const stats = await recalculateProductRating(existing.productId);
  return { ...serializeReview({ ...existing, ...update, _id: id }), productRating: stats.rating, productReviewCount: stats.reviewCount };
}

/**
 * Owners can delete their own review.
 * Admins can delete any review, but a non-empty moderationReason is mandatory.
 */
export async function deleteReview(user: UserDocument, rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "review id");
  const existing = await collections.reviews.findOne({ _id: id });
  if (!existing) throw notFound("Review not found.");

  const isOwner = existing.buyerId.equals(user._id);
  const isAdmin = user.role === "admin";
  let moderationReason: string | null = null;

  if (!isOwner) {
    if (!isAdmin) throw forbidden("You can only delete your own review.");
    moderationReason = pickString(body.moderationReason);
    if (moderationReason.length < 3) {
      throw badRequest("A moderation reason is required when an admin deletes a review.");
    }
  }

  await collections.reviews.deleteOne({ _id: id });
  await recalculateProductRating(existing.productId);

  return {
    id: rawId,
    productId: existing.productId.toString(),
    moderationReason,
  };
}
