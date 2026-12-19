import { randomBytes } from "node:crypto";
import { ObjectId, type Filter } from "mongodb";
import { collections } from "../../config/db.js";
import type {
  OrderDocument,
  OrderItem,
  PaymentStatus,
  ProductDocument,
  UserDocument,
} from "../../types/models.js";
import { PLATFORM_FEE_RATE } from "../../types/models.js";
import { badRequest, forbidden, notFound } from "../../utils/ApiError.js";
import {
  buildMeta,
  escapeRegex,
  parsePagination,
  pickString,
  round2,
  toObjectId,
} from "../../utils/query.js";
import { serializeOrder } from "../../utils/serializers.js";

function extractProductIds(body: Record<string, unknown>): string[] {
  const raw: unknown[] = [];
  if (Array.isArray(body.items)) {
    for (const entry of body.items) {
      if (typeof entry === "string") raw.push(entry);
      else if (entry && typeof entry === "object") {
        const e = entry as Record<string, unknown>;
        raw.push(e.productId ?? e.id ?? e._id);
      }
    }
  }
  if (body.productId) raw.push(body.productId);

  const ids: string[] = [];
  for (const candidate of raw) {
    const s = typeof candidate === "string" ? candidate.trim() : "";
    if (s && !ids.includes(s)) ids.push(s);
  }
  return ids;
}

function generateOrderNumber(): string {
  return `PM-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

/**
 * Creates a pending order. Prices and product availability are always re-read from MongoDB;
 * commission is split per item: 10% platform fee, 90% seller net earnings.
 */
export async function createOrder(user: UserDocument, body: Record<string, unknown>) {
  const productIds = extractProductIds(body);
  if (productIds.length === 0) throw badRequest("Your order must contain at least one product.");
  if (productIds.length > 20) throw badRequest("An order can contain at most 20 products.");

  const objectIds = productIds.map((id) => toObjectId(id, "product id"));
  const products = await collections.products.find({ _id: { $in: objectIds } }).toArray();
  const byId = new Map<string, ProductDocument>(products.map((p) => [p._id.toString(), p]));

  const ordered: ProductDocument[] = [];
  for (let i = 0; i < productIds.length; i += 1) {
    const product = byId.get(objectIds[i].toString());
    if (!product) throw badRequest("One or more products in your order no longer exist.");
    if (product.status !== "approved") throw badRequest(`"${product.name}" is not available for purchase.`);
    if (product.sellerId.equals(user._id)) throw badRequest("You cannot purchase your own product.");
    ordered.push(product);
  }

  const items: OrderItem[] = ordered.map((p) => {
    const price = round2(p.price);
    const platformFee = round2(price * PLATFORM_FEE_RATE);
    return {
      productId: p._id,
      name: p.name,
      thumbnail: p.thumbnail,
      category: p.category,
      fileType: p.fileType,
      price,
      quantity: 1,
      sellerId: p.sellerId,
      sellerName: p.sellerName,
      sellerEmail: p.sellerEmail,
      platformFee,
      sellerEarning: round2(price - platformFee),
    };
  });

  const subtotal = round2(items.reduce((sum, item) => sum + item.price, 0));
  const platformFee = round2(items.reduce((sum, item) => sum + item.platformFee, 0));
  const sellerEarnings = round2(items.reduce((sum, item) => sum + item.sellerEarning, 0));
  const now = new Date();

  const doc: OrderDocument = {
    _id: new ObjectId(),
    orderNumber: generateOrderNumber(),
    buyerId: user._id,
    buyerName: user.name,
    buyerEmail: user.email,
    items,
    subtotal,
    discount: 0,
    couponCode: null,
    total: subtotal,
    currency: "usd",
    platformFee,
    sellerEarnings,
    paymentStatus: "pending",
    status: "pending",
    stripeSessionId: null,
    transactionId: null,
    paidAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await collections.orders.insertOne(doc);
  return serializeOrder(doc);
}

export async function getBuyerOrders(user: UserDocument, query: Record<string, unknown>) {
  const filter: Filter<OrderDocument> = { buyerId: user._id };
  const paymentStatus = pickString(query.paymentStatus);
  if (paymentStatus) filter.paymentStatus = paymentStatus as PaymentStatus;
  const docs = await collections.orders.find(filter).sort({ createdAt: -1 }).limit(200).toArray();
  return docs.map(serializeOrder);
}

export async function getOrderById(user: UserDocument, rawId: string) {
  const id = toObjectId(rawId, "order id");
  const order = await collections.orders.findOne({ _id: id });
  if (!order) throw notFound("Order not found.");
  const isAdmin = user.role === "admin";
  const isBuyer = order.buyerId.equals(user._id);
  const isSeller = order.items.some((item) => item.sellerId.equals(user._id));
  if (!isAdmin && !isBuyer && !isSeller) throw forbidden("You do not have access to this order.");
  return serializeOrder(order);
}

/** Seller sales ledger — paid orders only, flattened to line items for this seller. */
export async function getSellerSales(user: UserDocument, query: Record<string, unknown>) {
  const sellerId = user._id;
  const pipeline: Record<string, unknown>[] = [
    { $match: { paymentStatus: "paid" } },
    { $unwind: "$items" },
    { $match: { "items.sellerId": sellerId } },
  ];
  const search = pickString(query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    pipeline.push({ $match: { $or: [{ orderNumber: rx }, { buyerEmail: rx }, { "items.name": rx }] } });
  }
  pipeline.push(
    { $sort: { paidAt: -1, createdAt: -1 } },
    {
      $project: {
        _id: 0,
        orderId: "$_id",
        orderNumber: 1,
        buyerName: 1,
        buyerEmail: 1,
        transactionId: 1,
        paidAt: 1,
        createdAt: 1,
        paymentStatus: 1,
        productId: "$items.productId",
        productName: "$items.name",
        thumbnail: "$items.thumbnail",
        category: "$items.category",
        fileType: "$items.fileType",
        price: "$items.price",
        platformFee: "$items.platformFee",
        sellerEarning: "$items.sellerEarning",
      },
    }
  );

  const rows = await collections.orders.aggregate(pipeline).toArray();
  const data: Array<Record<string, any>> = rows.map((row) => ({
    ...row,
    orderId: String(row.orderId),
    productId: String(row.productId),
  }));

  const summary = data.reduce(
    (acc, row) => {
      acc.gross = round2(acc.gross + Number(row.price ?? 0));
      acc.fee = round2(acc.fee + Number(row.platformFee ?? 0));
      acc.net = round2(acc.net + Number(row.sellerEarning ?? 0));
      acc.units += 1;
      acc.orderIds.add(String(row.orderId));
      return acc;
    },
    { gross: 0, fee: 0, net: 0, units: 0, orderIds: new Set<string>() }
  );

  return {
    data,
    summary: {
      gross: summary.gross,
      fee: summary.fee,
      net: summary.net,
      units: summary.units,
      orderCount: summary.orderIds.size,
      commissionRate: PLATFORM_FEE_RATE,
    },
  };
}

export async function listAdminOrders(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, 12, 60);
  const filter: Filter<OrderDocument> = {};

  const paymentStatus = pickString(query.paymentStatus);
  if (paymentStatus && paymentStatus !== "all") filter.paymentStatus = paymentStatus as PaymentStatus;
  const status = pickString(query.status);
  if (status && status !== "all") filter.status = status as OrderDocument["status"];

  const search = pickString(query.search) || pickString(query.q);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { orderNumber: rx },
      { buyerEmail: rx },
      { buyerName: rx },
      { transactionId: rx },
      { "items.name": rx },
    ];
  }

  const [docs, total, totalsAgg] = await Promise.all([
    collections.orders.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.orders.countDocuments(filter),
    collections.orders
      .aggregate<{ totalValue: number; paidValue: number }>([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalValue: { $sum: "$total" },
            paidValue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$total", 0] } },
          },
        },
      ])
      .toArray(),
  ]);

  const totals = totalsAgg[0] ?? { totalValue: 0, paidValue: 0 };
  return {
    data: docs.map(serializeOrder),
    meta: {
      ...buildMeta(total, page, limit),
      totals: { orderValue: round2(totals.totalValue), paidValue: round2(totals.paidValue) },
    },
  };
}

/** Confirms a paid order exists for this buyer + product before releasing a download. */
export async function getDownloadEntitlement(user: UserDocument, rawProductId: string) {
  const productId = toObjectId(rawProductId, "product id");
  const product = await collections.products.findOne({ _id: productId });
  if (!product) throw notFound("Product not found.");

  const order = await collections.orders.findOne(
    { buyerId: user._id, paymentStatus: "paid", "items.productId": productId },
    { sort: { paidAt: -1 } }
  );
  if (!order) {
    throw forbidden("Purchase required. You can only download products you have paid for.");
  }
  return { product, order };
}
