import { ObjectId } from "mongodb";
import { collections } from "../../config/db.js";
import { badRequest, conflict, notFound } from "../../utils/ApiError.js";
import { pickString, toObjectId } from "../../utils/query.js";
import { serializeCategory } from "../../utils/serializers.js";

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Public list with live count of approved products per category. */
export async function listCategories() {
  const items = await collections.categories
    .aggregate([
      { $match: { kind: { $ne: "coupon" } } },
      {
        $lookup: {
          from: "products",
          let: { catName: "$name" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [{ $eq: ["$category", "$$catName"] }, { $eq: ["$status", "approved"] }],
                },
              },
            },
            { $count: "count" },
          ],
          as: "productStats",
        },
      },
      {
        $addFields: {
          productCount: { $ifNull: [{ $arrayElemAt: ["$productStats.count", 0] }, 0] },
        },
      },
      { $project: { productStats: 0 } },
      { $sort: { name: 1 } },
    ])
    .toArray();

  return items.map(serializeCategory);
}

export async function createCategory(body: Record<string, unknown>) {
  const name = pickString(body.name);
  if (name.length < 2 || name.length > 50) throw badRequest("Category name must be between 2 and 50 characters.");
  const slug = toSlug(name);
  if (!slug) throw badRequest("Category name must contain letters or numbers.");

  const duplicate = await collections.categories.findOne({
    kind: "category",
    $or: [{ name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" } }, { slug }],
  });
  if (duplicate) throw conflict("A category with this name already exists.");

  const now = new Date();
  const doc = {
    _id: new ObjectId(),
    kind: "category" as const,
    name,
    slug,
    description: pickString(body.description).slice(0, 240),
    icon: pickString(body.icon).slice(0, 40),
    createdAt: now,
    updatedAt: now,
  };
  await collections.categories.insertOne(doc);
  return serializeCategory(doc);
}

export async function updateCategory(rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "category id");
  const existing = await collections.categories.findOne({ _id: id, kind: "category" });
  if (!existing) throw notFound("Category not found.");

  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (body.name !== undefined) {
    const name = pickString(body.name);
    if (name.length < 2 || name.length > 50) throw badRequest("Category name must be between 2 and 50 characters.");
    update.name = name;
    update.slug = toSlug(name) || existing.slug;
    // Keep product documents in sync with the renamed category.
    if (name !== existing.name) {
      await collections.products.updateMany({ category: existing.name }, { $set: { category: name } });
    }
  }
  if (body.description !== undefined) update.description = pickString(body.description).slice(0, 240);
  if (body.icon !== undefined) update.icon = pickString(body.icon).slice(0, 40);

  await collections.categories.updateOne({ _id: id }, { $set: update });
  return serializeCategory({ ...existing, ...update, _id: id });
}

export async function deleteCategory(rawId: string) {
  const id = toObjectId(rawId, "category id");
  const existing = await collections.categories.findOne({ _id: id, kind: "category" });
  if (!existing) throw notFound("Category not found.");
  const inUse = await collections.products.countDocuments({ category: existing.name });
  if (inUse > 0) throw badRequest("This category still has products assigned to it and cannot be deleted.");
  await collections.categories.deleteOne({ _id: id });
  return { id: rawId };
}
