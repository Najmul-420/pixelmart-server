/* eslint-disable @typescript-eslint/no-explicit-any */

function str(value: any): string | undefined {
  return value == null ? undefined : String(value);
}

export function serializeUser(user: any): any {
  if (!user) return null;
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    image: user.image ?? null,
    role: user.role ?? "buyer",
    status: user.status ?? "active",
    phone: user.phone ?? "",
    bio: user.bio ?? "",
    wishlist: Array.isArray(user.wishlist) ? user.wishlist.map(String) : [],
    isVerifiedSeller: Boolean(user.isVerifiedSeller),
    verificationRequested: Boolean(user.verificationRequested),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/** Strips the private storageKey and normalizes ids to strings. */
export function serializeProduct(product: any): any {
  if (!product) return null;
  const { _id, storageKey: _storageKey, ...rest } = product;
  return {
    ...rest,
    id: String(_id),
    sellerId: str(rest.sellerId),
  };
}

export function serializeOrder(order: any): any {
  if (!order) return null;
  const { _id, buyerId, items, ...rest } = order;
  return {
    ...rest,
    id: String(_id),
    buyerId: str(buyerId),
    items: Array.isArray(items)
      ? items.map((item: any) => ({
          ...item,
          productId: str(item.productId),
          sellerId: str(item.sellerId),
        }))
      : [],
  };
}

export function serializeReview(review: any): any {
  if (!review) return null;
  const { _id, productId, buyerId, sellerId, orderId, ...rest } = review;
  return {
    ...rest,
    id: String(_id),
    productId: str(productId),
    buyerId: str(buyerId),
    sellerId: str(sellerId),
    orderId: str(orderId) ?? null,
  };
}

export function serializeApplication(app: any): any {
  if (!app) return null;
  const { _id, userId, reviewedBy, ...rest } = app;
  return {
    ...rest,
    id: String(_id),
    userId: str(userId),
    reviewedBy: str(reviewedBy) ?? null,
  };
}

export function serializeCategory(category: any): any {
  if (!category) return null;
  const { _id, ...rest } = category;
  return { ...rest, id: String(_id) };
}

export function serializeCoupon(coupon: any): any {
  if (!coupon) return null;
  const { _id, ...rest } = coupon;
  return { ...rest, id: String(_id) };
}
