import type { ObjectId } from "mongodb";

export type UserRole = "buyer" | "seller" | "admin";
export type UserStatus = "active" | "blocked";
export type ProductStatus = "pending" | "approved" | "rejected" | "archived";
export type ApplicationStatus = "pending" | "approved" | "rejected";
export type PaymentStatus = "pending" | "paid" | "failed" | "cancelled" | "refunded";
export type OrderStatus = "pending" | "completed" | "failed" | "cancelled";
export type DiscountType = "percentage" | "fixed";

/** Collection: `user` (managed by Better Auth + additional fields) */
export interface UserDocument {
  _id: ObjectId;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  createdAt: Date;
  updatedAt: Date;
  role: UserRole;
  status: UserStatus;
  phone?: string;
  bio?: string;
  wishlist?: string[];
  isVerifiedSeller?: boolean;
  verificationRequested?: boolean;
}

/** Collection: `products` */
export interface ProductDocument {
  _id: ObjectId;
  name: string;
  shortDescription: string;
  description: string;
  category: string;
  price: number;
  tags: string[];
  fileType: string;
  fileSize?: string;
  thumbnail: string;
  gallery: string[];
  demoUrl?: string;
  whatsIncluded: string[];
  status: ProductStatus;
  rejectionReason?: string | null;
  sellerId: ObjectId;
  sellerName: string;
  sellerEmail: string;
  sellerAvatar?: string | null;
  /** Private storage reference — never returned by public APIs */
  storageKey: string;
  totalSales: number;
  rating: number;
  reviewCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Collection: `orders` */
export interface OrderItem {
  productId: ObjectId;
  name: string;
  thumbnail: string;
  category: string;
  fileType: string;
  price: number;
  quantity: number;
  sellerId: ObjectId;
  sellerName: string;
  sellerEmail: string;
  platformFee: number;
  sellerEarning: number;
}

export interface OrderDocument {
  _id: ObjectId;
  orderNumber: string;
  buyerId: ObjectId;
  buyerName: string;
  buyerEmail: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  couponCode?: string | null;
  total: number;
  currency: string;
  platformFee: number;
  sellerEarnings: number;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  stripeSessionId?: string | null;
  transactionId?: string | null;
  paidAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Collection: `reviews` */
export interface ReviewDocument {
  _id: ObjectId;
  productId: ObjectId;
  orderId?: ObjectId | null;
  buyerId: ObjectId;
  buyerName: string;
  buyerEmail: string;
  buyerAvatar?: string | null;
  productName: string;
  productThumbnail: string;
  sellerId: ObjectId;
  rating: number;
  comment: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Collection: `sellerApplications` */
export interface SellerApplicationDocument {
  _id: ObjectId;
  userId: ObjectId;
  userName: string;
  userEmail: string;
  userAvatar?: string | null;
  fullName: string;
  phone: string;
  portfolioUrl?: string;
  experience: string;
  skills: string[];
  motivation?: string;
  status: ApplicationStatus;
  rejectionReason?: string | null;
  reviewedBy?: ObjectId | null;
  reviewedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Collection: `categories` (documents with kind: "category") */
export interface CategoryDocument {
  _id: ObjectId;
  kind: "category";
  name: string;
  slug: string;
  description?: string;
  icon?: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Collection: `categories` (embedded config documents with kind: "coupon") */
export interface CouponDocument {
  _id: ObjectId;
  kind: "coupon";
  code: string;
  description?: string;
  discountType: DiscountType;
  value: number;
  minPurchase: number;
  maxDiscount?: number | null;
  expiresAt?: Date | null;
  usageLimit?: number | null;
  usedCount: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type CategoryOrCoupon = CategoryDocument | CouponDocument;

export const PRODUCT_STATUSES: ProductStatus[] = ["pending", "approved", "rejected", "archived"];
export const USER_ROLES: UserRole[] = ["buyer", "seller", "admin"];
export const PLATFORM_FEE_RATE = 0.1;
export const DEFAULT_COMMISSION_RATE = 0.1;
