import { randomUUID } from "node:crypto";
import { ObjectId, type Filter, type Sort } from "mongodb";
import { EDITABLE_CRITICAL_FIELDS } from "../../config/constants.js";
import { collections } from "../../config/db.js";
import type { ProductDocument, ProductStatus, UserDocument } from "../../types/models.js";
import { PRODUCT_STATUSES } from "../../types/models.js";
import { ApiError, badRequest, forbidden, notFound } from "../../utils/ApiError.js";
import {
  buildMeta,
  escapeRegex,
  isHttpUrl,
  parsePagination,
  parseStringArray,
  pickNumber,
  pickString,
  round1,
  toObjectId,
} from "../../utils/query.js";
import { serializeProduct } from "../../utils/serializers.js";

type Query = Record<string, unknown>;

interface ProductPayload {
  name: string;
  shortDescription: string;
  description: string;
  category: string;
  price: number;
  fileType: string;
  fileSize: string;
  thumbnail: string;
  gallery: string[];
  demoUrl: string;
  whatsIncluded: string[];
  tags: string[];
}

function validateUrlField(value: string, label: string, required = false): string {
  const v = value.trim();
  if (!v) {
    if (required) throw badRequest(`${label} is required.`);
    return "";
  }
  if (v.length > 1000 || !isHttpUrl(v)) {
    throw badRequest(`${label} must be a valid http(s) URL.`);
  }
  return v;
}

async function validateCategory(category: string): Promise<string> {
  const cat = await collections.categories.findOne({ kind: "category", name: category });
  if (!cat) throw badRequest("Please choose a valid category.");
  return cat.name;
}

/** Validates and normalizes product input. Client-sent status/owner/storage keys are ignored. */
async function validateProductPayload(
  body: Record<string, unknown>,
  partial: boolean
): Promise<Partial<ProductPayload>> {
  const out: Partial<ProductPayload> = {};
  const has = (key: string) => body[key] !== undefined;

  if (!partial || has("name")) {
    const name = pickString(body.name);
    if (name.length < 3 || name.length > 120) throw badRequest("Product name must be between 3 and 120 characters.");
    out.name = name;
  }

  if (!partial || has("description")) {
    const description = pickString(body.description);
    if (description.length < 20 || description.length > 5000) {
      throw badRequest("Description must be between 20 and 5000 characters.");
    }
    out.description = description;
  }

  if (!partial || has("shortDescription")) {
    const shortDescription = pickString(body.shortDescription);
    if (shortDescription.length > 240) throw badRequest("Short description must be 240 characters or fewer.");
    out.shortDescription = shortDescription;
  }

  if (!partial || has("category")) {
    const category = pickString(body.category);
    if (!category) throw badRequest("Category is required.");
    out.category = await validateCategory(category);
  }

  if (!partial || has("price")) {
    const price = pickNumber(body.price);
    if (price === undefined || price < 0.5 || price > 100000) {
      throw badRequest("Price must be a number between $0.50 and $100,000.");
    }
    out.price = Math.round(price * 100) / 100;
  }

  if (!partial || has("fileType")) {
    const fileType = pickString(body.fileType);
    if (!fileType || fileType.length > 30) throw badRequest("File type is required (max 30 characters).");
    out.fileType = fileType;
  }

  if (!partial || has("fileSize")) {
    const fileSize = pickString(body.fileSize);
    if (fileSize.length > 40) throw badRequest("File size must be 40 characters or fewer.");
    out.fileSize = fileSize;
  }

  if (!partial || has("thumbnail")) {
    out.thumbnail = validateUrlField(pickString(body.thumbnail), "Thumbnail", true);
  }

  if (!partial || has("gallery")) {
    const gallery = parseStringArray(body.gallery).map((url, i) => validateUrlField(url, `Gallery image ${i + 1}`));
    if (gallery.length > 8) throw badRequest("Gallery can contain at most 8 images.");
    out.gallery = gallery;
  }

  if (!partial || has("demoUrl")) {
    out.demoUrl = validateUrlField(pickString(body.demoUrl), "Demo URL");
  }

  if (!partial || has("whatsIncluded")) {
    const included = parseStringArray(body.whatsIncluded).map((item) => item.slice(0, 140));
    if (included.length > 15) throw badRequest("What's included can contain at most 15 items.");
    out.whatsIncluded = included;
  }

  if (!partial || has("tags")) {
    const rawTags = parseStringArray(body.tags).map((tag) => tag.replace(/^#/, "").slice(0, 30));
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const tag of rawTags) {
      const key = tag.toLowerCase();
      if (!tag || seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
    if (tags.length > 12) throw badRequest("You can add at most 12 tags.");
    out.tags = tags;
  }

  return out;
}

function publicSort(sortKey: string): Sort {
  switch (sortKey) {
    case "price_asc":
      return { price: 1, createdAt: -1 };
    case "price_desc":
      return { price: -1, createdAt: -1 };
    case "best_selling":
      return { totalSales: -1, rating: -1, createdAt: -1 };
    case "rating":
      return { rating: -1, reviewCount: -1 };
    case "recent":
    default:
      return { createdAt: -1 };
  }
}

/** Public catalog — only approved products, with search, filters, sorting & pagination. */
export async function listPublicProducts(query: Query) {
  const { page, limit, skip } = parsePagination(query, 12, 48);
  const filter: Filter<ProductDocument> = { status: "approved" };

  const category = pickString(query.category);
  if (category) filter.category = category;

  const fileType = pickString(query.fileType);
  if (fileType) {
    filter.fileType = { $regex: `^${escapeRegex(fileType)}$`, $options: "i" };
  }

  const minPrice = pickNumber(query.minPrice);
  const maxPrice = pickNumber(query.maxPrice);
  if (minPrice !== undefined || maxPrice !== undefined) {
    const price: { $gte?: number; $lte?: number } = {};
    if (minPrice !== undefined) price.$gte = Math.max(0, minPrice);
    if (maxPrice !== undefined) price.$lte = Math.max(0, maxPrice);
    filter.price = price;
  }

  const rating = pickNumber(query.rating);
  if (rating !== undefined && rating > 0) filter.rating = { $gte: Math.min(5, rating) };

  const search = (pickString(query.search) || pickString(query.q)).slice(0, 100);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { shortDescription: rx }, { description: rx }, { tags: rx }, { category: rx }];
  }

  const sort = publicSort(pickString(query.sort) || "recent");

  const [items, total] = await Promise.all([
    collections.products
      .find(filter, { projection: { storageKey: 0 } })
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .toArray(),
    collections.products.countDocuments(filter),
  ]);

  return { data: items.map(serializeProduct), meta: buildMeta(total, page, limit) };
}

export async function getFeaturedProducts(limit = 6) {
  const items = await collections.products
    .find({ status: "approved" }, { projection: { storageKey: 0 } })
    .sort({ rating: -1, totalSales: -1, createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 12))
    .toArray();
  return items.map(serializeProduct);
}

export async function getTrendingProducts(limit = 8) {
  const items = await collections.products
    .find({ status: "approved" }, { projection: { storageKey: 0 } })
    .sort({ totalSales: -1, rating: -1, createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 24))
    .toArray();
  return items.map(serializeProduct);
}

/** Product detail. Non-approved products are visible only to their owner or an admin. */
export async function getProductDetail(rawId: string, viewer?: UserDocument) {
  const id = toObjectId(rawId, "product id");
  const product = await collections.products.findOne({ _id: id }, { projection: { storageKey: 0 } });
  if (!product) throw notFound("Product not found.");

  const isOwner = viewer && product.sellerId.equals(viewer._id);
  const isAdmin = viewer?.role === "admin";
  if (product.status !== "approved" && !isOwner && !isAdmin) {
    throw notFound("Product not found.");
  }

  const seller = await collections.users.findOne(
    { _id: product.sellerId },
    { projection: { name: 1, image: 1, bio: 1, isVerifiedSeller: 1, createdAt: 1 } }
  );

  return {
    ...serializeProduct(product),
    seller: seller
      ? {
          id: String(seller._id),
          name: seller.name,
          image: seller.image ?? null,
          bio: seller.bio ?? "",
          isVerifiedSeller: Boolean(seller.isVerifiedSeller),
          memberSince: seller.createdAt,
        }
      : null,
  };
}

/** Seller's own products (all statuses). */
export async function listSellerProducts(user: UserDocument, query: Query) {
  const { page, limit, skip } = parsePagination(query, 50, 100);
  const filter: Filter<ProductDocument> = { sellerId: user._id };
  const status = pickString(query.status);
  if (status && (PRODUCT_STATUSES as string[]).includes(status)) filter.status = status as ProductStatus;
  const search = pickString(query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { category: rx }];
  }
  const [items, total] = await Promise.all([
    collections.products.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.products.countDocuments(filter),
  ]);
  return { data: items.map(serializeProduct), meta: buildMeta(total, page, limit) };
}

export async function createProduct(user: UserDocument, body: Record<string, unknown>) {
  if (user.role !== "seller") throw forbidden("Only approved sellers can publish products.");
  const payload = (await validateProductPayload(body, false)) as ProductPayload;
  const now = new Date();
  const slug =
    payload.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "asset";

  const doc: ProductDocument = {
    _id: new ObjectId(),
    ...payload,
    shortDescription: payload.shortDescription || payload.description.slice(0, 150),
    status: "pending",
    rejectionReason: null,
    sellerId: user._id,
    sellerName: user.name,
    sellerEmail: user.email,
    sellerAvatar: user.image ?? null,
    storageKey: `private/products/${user._id.toString()}/${slug}-${randomUUID()}`,
    totalSales: 0,
    rating: 0,
    reviewCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await collections.products.insertOne(doc);
  return serializeProduct(doc);
}

/**
 * Seller updates a product. Any edit to content resets an already-reviewed product
 * back to "pending" so admins can re-approve it. `archive` / `restore` are explicit flags.
 */
export async function updateProduct(user: UserDocument, rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "product id");
  const existing = await collections.products.findOne({ _id: id });
  if (!existing) throw notFound("Product not found.");

  const isOwner = existing.sellerId.equals(user._id);
  const isAdmin = user.role === "admin";
  if (!isOwner && !isAdmin) throw forbidden("You can only edit your own products.");

  if (body.archive === true) {
    await collections.products.updateOne({ _id: id }, { $set: { status: "archived", updatedAt: new Date() } });
    return serializeProduct({ ...existing, status: "archived" });
  }
  if (body.restore === true) {
    if (!isOwner && !isAdmin) throw forbidden("You can only restore your own products.");
    await collections.products.updateOne(
      { _id: id },
      { $set: { status: "pending", rejectionReason: null, updatedAt: new Date() } }
    );
    return serializeProduct({ ...existing, status: "pending", rejectionReason: null });
  }

  const payload = await validateProductPayload(body, true);
  if (Object.keys(payload).length === 0) {
    throw badRequest("No valid fields were provided to update.");
  }

  const update: Record<string, unknown> = { ...payload, updatedAt: new Date() };
  if ("shortDescription" in payload && !payload.shortDescription && (payload.description ?? existing.description)) {
    update.shortDescription = (payload.description ?? existing.description).slice(0, 150);
  }

  let resetsToPending = false;
  if (existing.status !== "pending") {
    for (const field of EDITABLE_CRITICAL_FIELDS) {
      if (!(field in payload)) continue;
      const before = JSON.stringify((existing as unknown as Record<string, unknown>)[field] ?? "");
      const after = JSON.stringify((payload as Record<string, unknown>)[field] ?? "");
      if (before !== after) {
        resetsToPending = true;
        break;
      }
    }
  }

  if (resetsToPending) {
    update.status = "pending";
    update.rejectionReason = null;
  }

  await collections.products.updateOne({ _id: id }, { $set: update });
  return serializeProduct({ ...existing, ...update, _id: id });
}

export async function deleteProduct(user: UserDocument, rawId: string) {
  const id = toObjectId(rawId, "product id");
  const existing = await collections.products.findOne({ _id: id });
  if (!existing) throw notFound("Product not found.");
  const isOwner = existing.sellerId.equals(user._id);
  if (!isOwner && user.role !== "admin") throw forbidden("You can only delete your own products.");

  await collections.products.deleteOne({ _id: id });
  await collections.reviews.deleteMany({ productId: id });
  return { id: rawId };
}

/** Admin listing — all products, any status. */
export async function listAdminProducts(query: Query) {
  const { page, limit, skip } = parsePagination(query, 12, 60);
  const filter: Filter<ProductDocument> = {};
  const status = pickString(query.status);
  if (status && (PRODUCT_STATUSES as string[]).includes(status)) filter.status = status as ProductStatus;
  const category = pickString(query.category);
  if (category) filter.category = category;
  const search = pickString(query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { sellerName: rx }, { sellerEmail: rx }, { category: rx }];
  }
  const [items, total] = await Promise.all([
    collections.products.find(filter, { projection: { storageKey: 0 } }).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.products.countDocuments(filter),
  ]);
  return { data: items.map(serializeProduct), meta: buildMeta(total, page, limit) };
}

/** Admin moderation — approve / reject (reason mandatory) / archive / reset to pending. */
export async function updateProductStatus(rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "product id");
  const status = pickString(body.status) as ProductStatus;
  if (!["approved", "rejected", "archived", "pending"].includes(status)) {
    throw badRequest('Status must be one of "approved", "rejected", "archived" or "pending".');
  }

  const existing = await collections.products.findOne({ _id: id });
  if (!existing) throw notFound("Product not found.");

  const rejectionReason = pickString(body.rejectionReason);
  if (status === "rejected" && rejectionReason.length < 3) {
    throw badRequest("A rejection reason is required when rejecting a product.");
  }

  const update: Record<string, unknown> = { status, updatedAt: new Date() };
  if (status === "rejected") update.rejectionReason = rejectionReason;
  else update.rejectionReason = null;

  await collections.products.updateOne({ _id: id }, { $set: update });

  // Keep the category catalog in sync if an approved product references a missing category.
  if (status === "approved") {
    const exists = await collections.categories.findOne({ kind: "category", name: existing.category });
    if (!exists) {
      const now = new Date();
      const slug =
        existing.category.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "general";
      try {
        await collections.categories.insertOne({
          _id: new ObjectId(),
          kind: "category",
          name: existing.category,
          slug,
          description: "",
          createdAt: now,
          updatedAt: now,
        });
      } catch {
        // Unique slug conflict — ignore, category already exists under another name.
      }
    }
  }

  return serializeProduct({ ...existing, ...update, _id: id });
}

/** Recomputes the denormalized rating/reviewCount on a product from the reviews collection. */
export async function recalculateProductRating(productId: ProductDocument["_id"]): Promise<{ rating: number; reviewCount: number }> {
  const [stats] = await collections.reviews
    .aggregate<{ avg: number; count: number }>([
      { $match: { productId } },
      { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();
  const rating = round1(stats?.avg ?? 0);
  const reviewCount = stats?.count ?? 0;
  await collections.products.updateOne({ _id: productId }, { $set: { rating, reviewCount, updatedAt: new Date() } });
  return { rating, reviewCount };
}

export function assertStatus(value: string): asserts value is ProductStatus {
  if (!(PRODUCT_STATUSES as string[]).includes(value)) {
    throw new ApiError(400, "Invalid product status.");
  }
}
