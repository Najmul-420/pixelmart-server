import { MongoClient, ObjectId, ServerApiVersion, type Collection, type Db } from "mongodb";
import type {
  CategoryDocument,
  CouponDocument,
  OrderDocument,
  ProductDocument,
  ReviewDocument,
  SellerApplicationDocument,
  UserDocument,
} from "../types/models.js";
import { DEFAULT_CATEGORIES } from "./constants.js";
import { env } from "./env.js";

export const client = new MongoClient(env.mongoUri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

export const db: Db = client.db(env.dbName);

/**
 * Domain collections — exactly six physical collections:
 *   user, products, orders, reviews, sellerApplications, categories
 * Coupons are embedded as config documents ("kind": "coupon") inside `categories`.
 * (Better Auth additionally manages its internal session/account/verification collections.)
 */
export const collections: {
  users: Collection<UserDocument>;
  products: Collection<ProductDocument>;
  orders: Collection<OrderDocument>;
  reviews: Collection<ReviewDocument>;
  sellerApplications: Collection<SellerApplicationDocument>;
  categories: Collection<CategoryDocument>;
  coupons: Collection<CouponDocument>;
} = {
  users: db.collection<UserDocument>("user"),
  products: db.collection<ProductDocument>("products"),
  orders: db.collection<OrderDocument>("orders"),
  reviews: db.collection<ReviewDocument>("reviews"),
  sellerApplications: db.collection<SellerApplicationDocument>("sellerApplications"),
  categories: db.collection<CategoryDocument>("categories"),
  coupons: db.collection<CouponDocument>("categories"),
};

async function createIndexesSafe(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    console.warn(`[indexes] ${label} warning:`, error instanceof Error ? error.message : error);
  }
}

export async function ensureIndexes(): Promise<void> {
  await createIndexesSafe("user", async () => {
    await collections.users.createIndexes([
      { key: { role: 1, status: 1 }, name: "role_status_idx" },
      { key: { createdAt: -1 }, name: "user_created_idx" },
    ]);
  });

  await createIndexesSafe("products", async () => {
    await collections.products.createIndexes([
      {
        key: { name: "text", description: "text", tags: "text" },
        name: "product_text_idx",
        weights: { name: 6, tags: 3, description: 1 },
      },
      { key: { status: 1, category: 1, price: 1 }, name: "status_category_price_idx" },
      { key: { status: 1, totalSales: -1, rating: -1 }, name: "status_sales_rating_idx" },
      { key: { status: 1, createdAt: -1 }, name: "status_created_idx" },
      { key: { status: 1, rating: -1, price: 1 }, name: "status_rating_price_idx" },
      { key: { sellerId: 1, status: 1, createdAt: -1 }, name: "seller_status_created_idx" },
    ]);
  });

  await createIndexesSafe("orders", async () => {
    await collections.orders.createIndexes([
      { key: { orderNumber: 1 }, name: "orderNumber_unique_idx", unique: true },
      { key: { buyerId: 1, createdAt: -1 }, name: "buyer_created_idx" },
      { key: { buyerEmail: 1, paymentStatus: 1, transactionId: 1 }, name: "buyerEmail_paymentStatus_transactionId_idx" },
      { key: { paymentStatus: 1, createdAt: -1 }, name: "paymentStatus_created_idx" },
      { key: { transactionId: 1 }, name: "transactionId_idx", sparse: true },
      { key: { stripeSessionId: 1 }, name: "stripeSessionId_unique_idx", unique: true, sparse: true },
      { key: { "items.sellerId": 1, paymentStatus: 1, paidAt: -1 }, name: "seller_paid_idx" },
    ]);
  });

  await createIndexesSafe("reviews", async () => {
    await collections.reviews.createIndexes([
      { key: { productId: 1, buyerId: 1 }, name: "product_buyer_unique_idx", unique: true },
      { key: { productId: 1, createdAt: -1 }, name: "product_reviews_idx" },
      { key: { sellerId: 1, createdAt: -1 }, name: "seller_reviews_idx" },
      { key: { buyerId: 1, createdAt: -1 }, name: "buyer_reviews_idx" },
    ]);
  });

  await createIndexesSafe("sellerApplications", async () => {
    await collections.sellerApplications.createIndexes([
      { key: { userId: 1, createdAt: -1 }, name: "user_applications_idx" },
      { key: { status: 1, createdAt: -1 }, name: "status_applications_idx" },
    ]);
  });

  await createIndexesSafe("categories", async () => {
    await collections.categories.createIndexes([
      {
        key: { slug: 1 },
        name: "category_slug_unique_idx",
        unique: true,
        partialFilterExpression: { kind: "category" },
      },
      { key: { kind: 1 }, name: "categories_kind_idx" },
    ]);
    await collections.coupons.createIndexes([
      {
        key: { code: 1 },
        name: "coupon_code_unique_idx",
        unique: true,
        partialFilterExpression: { kind: "coupon" },
      },
    ]);
  });
}

/** Seeds the default category documents once, when the collection is empty. */
export async function seedDefaultCategories(): Promise<void> {
  const existing = await db.collection("categories").countDocuments({ kind: { $ne: "coupon" } });
  if (existing > 0) return;
  const now = new Date();
  await collections.categories.insertMany(
    DEFAULT_CATEGORIES.map((cat) => ({
      _id: new ObjectId(),
      kind: "category" as const,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      createdAt: now,
      updatedAt: now,
    }))
  );
  console.log("[db] Seeded default categories");
}

export async function connectDB(): Promise<Db> {
  if (!env.mongoUri) {
    throw new Error("MONGODB_URI is missing. Add it to pixelmart-server/.env");
  }
  await client.connect();
  await db.command({ ping: 1 });
  await ensureIndexes();
  await seedDefaultCategories();
  console.log(`[db] Connected to MongoDB database "${env.dbName}"`);
  return db;
}

export async function disconnectDB(): Promise<void> {
  await client.close();
}
