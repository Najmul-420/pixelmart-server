import type { Filter, ObjectId } from "mongodb";
import { collections } from "../../config/db.js";
import type { UserDocument, UserRole, UserStatus } from "../../types/models.js";
import { USER_ROLES } from "../../types/models.js";
import { badRequest, forbidden, notFound } from "../../utils/ApiError.js";
import {
  buildMeta,
  escapeRegex,
  isHttpUrl,
  isObjectIdString,
  parsePagination,
  pickString,
  toObjectId,
} from "../../utils/query.js";
import { serializeProduct, serializeUser } from "../../utils/serializers.js";

export async function updateMe(user: UserDocument, body: Record<string, unknown>) {
  const update: Record<string, unknown> = { updatedAt: new Date() };

  if (body.name !== undefined) {
    const name = pickString(body.name);
    if (name.length < 2 || name.length > 80) throw badRequest("Name must be between 2 and 80 characters.");
    update.name = name;
  }
  if (body.image !== undefined) {
    const image = pickString(body.image);
    if (image && (image.length > 1000 || !isHttpUrl(image))) {
      throw badRequest("Profile photo must be a valid http(s) URL.");
    }
    update.image = image || null;
  }
  if (body.phone !== undefined) {
    const phone = pickString(body.phone);
    if (phone.length > 30) throw badRequest("Phone number must be 30 characters or fewer.");
    if (phone && !/^[+()\-.\s\d]{6,30}$/.test(phone)) throw badRequest("Please enter a valid phone number.");
    update.phone = phone;
  }
  if (body.bio !== undefined) {
    const bio = typeof body.bio === "string" ? body.bio.trim() : "";
    if (bio.length > 600) throw badRequest("Bio must be 600 characters or fewer.");
    update.bio = bio;
  }

  // role, status, isVerifiedSeller, wishlist, email are intentionally NOT editable here.
  if (Object.keys(update).length === 1) throw badRequest("No editable fields were provided.");

  await collections.users.updateOne({ _id: user._id }, { $set: update });
  return serializeUser({ ...user, ...update, _id: user._id } as UserDocument);
}

async function getWishlistIds(userId: ObjectId): Promise<string[]> {
  const doc = await collections.users.findOne({ _id: userId }, { projection: { wishlist: 1 } });
  return Array.isArray(doc?.wishlist) ? doc.wishlist.map(String) : [];
}

export async function getWishlist(user: UserDocument) {
  const ids = (user.wishlist ?? []).filter(isObjectIdString);
  if (ids.length === 0) return [];
  const products = await collections.products
    .find({ _id: { $in: ids.map((id) => toObjectId(id)) }, status: "approved" }, { projection: { storageKey: 0 } })
    .toArray();
  const byId = new Map(products.map((p) => [p._id.toString(), p]));
  return ids.map((id) => byId.get(id)).filter(Boolean).map((p) => serializeProduct(p!));
}

export async function addToWishlist(user: UserDocument, rawProductId: string) {
  const productId = toObjectId(rawProductId, "product id");
  const product = await collections.products.findOne({ _id: productId }, { projection: { _id: 1, status: 1 } });
  if (!product) throw notFound("Product not found.");
  if (product.status !== "approved") throw badRequest("Only published products can be saved to your wishlist.");

  await collections.users.updateOne(
    { _id: user._id },
    { $addToSet: { wishlist: productId.toString() }, $set: { updatedAt: new Date() } }
  );
  return { wishlist: await getWishlistIds(user._id) };
}

export async function removeFromWishlist(user: UserDocument, rawProductId: string) {
  const productId = toObjectId(rawProductId, "product id");
  await collections.users.updateOne(
    { _id: user._id },
    { $pull: { wishlist: productId.toString() }, $set: { updatedAt: new Date() } }
  );
  return { wishlist: await getWishlistIds(user._id) };
}

/** Admin: paginated user directory with search and role/status filters. */
export async function listUsers(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, 15, 100);
  const filter: Filter<UserDocument> = {};

  const role = pickString(query.role);
  if (role && (USER_ROLES as string[]).includes(role)) filter.role = role as UserRole;
  const status = pickString(query.status);
  if (status === "active" || status === "blocked") filter.status = status as UserStatus;

  const search = pickString(query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
  }

  const [docs, total] = await Promise.all([
    collections.users.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.users.countDocuments(filter),
  ]);

  return { data: docs.map(serializeUser), meta: buildMeta(total, page, limit) };
}

async function countActiveAdmins(): Promise<number> {
  return collections.users.countDocuments({ role: "admin", status: "active" });
}

/** Admin: change a user's role. Protects self and the last active admin. */
export async function changeUserRole(admin: UserDocument, rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "user id");
  const role = pickString(body.role) as UserRole;
  if (!(USER_ROLES as string[]).includes(role)) {
    throw badRequest('Role must be one of "buyer", "seller" or "admin".');
  }
  if (id.equals(admin._id)) throw forbidden("You cannot change your own role.");

  const target = await collections.users.findOne({ _id: id });
  if (!target) throw notFound("User not found.");

  if (target.role === "admin" && role !== "admin" && target.status === "active") {
    const activeAdmins = await countActiveAdmins();
    if (activeAdmins <= 1) throw badRequest("You cannot demote the last active admin.");
  }

  const update: Record<string, unknown> = { role, updatedAt: new Date() };
  if (role !== "seller" && target.role === "seller") {
    update.verificationRequested = false;
  }
  await collections.users.updateOne({ _id: id }, { $set: update });
  return serializeUser({ ...target, ...update, _id: id } as UserDocument);
}

/** Admin: block or unblock a user. Protects self and the last active admin. */
export async function changeUserStatus(admin: UserDocument, rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "user id");
  const status = pickString(body.status) as UserStatus;
  if (status !== "active" && status !== "blocked") {
    throw badRequest('Status must be either "active" or "blocked".');
  }
  if (id.equals(admin._id)) throw forbidden("You cannot block or unblock your own account.");

  const target = await collections.users.findOne({ _id: id });
  if (!target) throw notFound("User not found.");

  if (status === "blocked" && target.role === "admin" && target.status === "active") {
    const activeAdmins = await countActiveAdmins();
    if (activeAdmins <= 1) throw badRequest("You cannot block the last active admin.");
  }

  const update = { status, updatedAt: new Date() };
  await collections.users.updateOne({ _id: id }, { $set: update });
  return serializeUser({ ...target, ...update, _id: id } as UserDocument);
}
