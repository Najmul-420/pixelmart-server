import { collections } from "../../config/db.js";
import type { UserDocument } from "../../types/models.js";
import { round2 } from "../../utils/query.js";
import { serializeOrder } from "../../utils/serializers.js";

interface MonthBucket {
  key: string;
  label: string;
}

function lastTwelveMonths(): MonthBucket[] {
  const now = new Date();
  const buckets: MonthBucket[] = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleString("en-US", { month: "short" }),
    });
  }
  return buckets;
}

function windowStart(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - 11, 1);
}

/** Merges sparse monthly aggregation rows into a dense 12-month series. */
function fillMonthly(
  months: MonthBucket[],
  rows: Array<Record<string, unknown> & { _id: string }>,
  defaults: Record<string, number>,
  fieldMap?: Record<string, string>
): Array<Record<string, unknown>> {
  const byKey = new Map(rows.map((row) => [row._id, row]));
  return months.map(({ key, label }) => {
    const row = byKey.get(key);
    const point: Record<string, unknown> = { month: key, label };
    for (const [outKey, defaultVal] of Object.entries(defaults)) {
      const sourceKey = fieldMap?.[outKey] ?? outKey;
      const raw = row ? Number(row[sourceKey] ?? defaultVal) : defaultVal;
      point[outKey] = Number.isFinite(raw) ? (Number.isInteger(defaultVal) ? Math.round(raw) : round2(raw)) : defaultVal;
    }
    return point;
  });
}

/* ------------------------------------------------------------------ */
/* BUYER ANALYTICS                                                     */
/* ------------------------------------------------------------------ */
export async function getBuyerAnalytics(user: UserDocument) {
  const buyerId = user._id;
  const months = lastTwelveMonths();
  const start = windowStart();

  const [orderAgg] = await collections.orders
    .aggregate([
      { $match: { buyerId } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                totalOrders: { $sum: 1 },
                paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
                totalSpent: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$total", 0] } },
                totalSaved: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$discount", 0] } },
                totalItems: {
                  $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, { $size: "$items" }, 0] },
                },
              },
            },
          ],
          monthly: [
            { $match: { paymentStatus: "paid", paidAt: { $gte: start } } },
            {
              $group: {
                _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } },
                spent: { $sum: "$total" },
                orders: { $sum: 1 },
              },
            },
          ],
          categories: [
            { $match: { paymentStatus: "paid" } },
            { $unwind: "$items" },
            { $group: { _id: "$items.category", value: { $sum: "$items.price" }, count: { $sum: 1 } } },
            { $sort: { value: -1 } },
          ],
          recentOrders: [{ $sort: { createdAt: -1 } }, { $limit: 5 }],
          recentPaid: [{ $match: { paymentStatus: "paid" } }, { $sort: { paidAt: -1 } }, { $limit: 5 }],
        },
      },
    ])
    .toArray();

  const totals = orderAgg?.totals?.[0] ?? {};
  const reviewsWritten = await collections.reviews.countDocuments({ buyerId });

  const monthlySpending = fillMonthly(months, orderAgg?.monthly ?? [], { spent: 0, orders: 0 });
  const categoryDistribution = (orderAgg?.categories ?? []).map((c: Record<string, unknown>) => ({
    category: String(c._id ?? "Other"),
    value: round2(Number(c.value ?? 0)),
    count: Number(c.count ?? 0),
  }));

  const recentDownloads = (orderAgg?.recentPaid ?? []).flatMap((order: Record<string, unknown>) => {
    const items = Array.isArray(order.items) ? (order.items as Array<Record<string, unknown>>) : [];
    return items.map((item) => ({
      orderId: String(order._id),
      orderNumber: order.orderNumber,
      productId: String(item.productId),
      name: item.name,
      thumbnail: item.thumbnail,
      category: item.category,
      fileType: item.fileType,
      price: item.price,
      paidAt: order.paidAt ?? order.createdAt,
    }));
  });

  return {
    stats: {
      totalOrders: Number(totals.totalOrders ?? 0),
      paidOrders: Number(totals.paidOrders ?? 0),
      totalSpent: round2(Number(totals.totalSpent ?? 0)),
      totalSaved: round2(Number(totals.totalSaved ?? 0)),
      totalItems: Number(totals.totalItems ?? 0),
      reviewsWritten,
      wishlistCount: Array.isArray(user.wishlist) ? user.wishlist.length : 0,
    },
    monthlySpending,
    categoryDistribution,
    recentOrders: (orderAgg?.recentOrders ?? []).map(serializeOrder),
    recentDownloads: recentDownloads.slice(0, 6),
  };
}

/* ------------------------------------------------------------------ */
/* SELLER ANALYTICS                                                    */
/* ------------------------------------------------------------------ */
export async function getSellerAnalytics(user: UserDocument) {
  const sellerId = user._id;
  const months = lastTwelveMonths();
  const start = windowStart();

  const [productStatusRows, orderAgg, reviewAgg] = await Promise.all([
    collections.products
      .aggregate<{ _id: string; count: number }>([{ $match: { sellerId } }, { $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
    collections.orders
      .aggregate([
        { $match: { paymentStatus: "paid" } },
        { $unwind: "$items" },
        { $match: { "items.sellerId": sellerId } },
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  units: { $sum: 1 },
                  gross: { $sum: "$items.price" },
                  fee: { $sum: "$items.platformFee" },
                  net: { $sum: "$items.sellerEarning" },
                  orders: { $addToSet: "$_id" },
                },
              },
            ],
            monthly: [
              { $match: { paidAt: { $gte: start } } },
              {
                $group: {
                  _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } },
                  gross: { $sum: "$items.price" },
                  net: { $sum: "$items.sellerEarning" },
                  units: { $sum: 1 },
                  orders: { $sum: 1 },
                },
              },
            ],
            bestSelling: [
              {
                $group: {
                  _id: "$items.productId",
                  name: { $first: "$items.name" },
                  thumbnail: { $first: "$items.thumbnail" },
                  category: { $first: "$items.category" },
                  units: { $sum: 1 },
                  gross: { $sum: "$items.price" },
                  net: { $sum: "$items.sellerEarning" },
                },
              },
              { $sort: { units: -1, gross: -1 } },
              { $limit: 5 },
            ],
            recentSales: [
              { $sort: { paidAt: -1 } },
              { $limit: 6 },
              {
                $project: {
                  _id: 0,
                  orderId: "$_id",
                  orderNumber: 1,
                  buyerName: 1,
                  productId: "$items.productId",
                  productName: "$items.name",
                  price: "$items.price",
                  sellerEarning: "$items.sellerEarning",
                  paidAt: 1,
                },
              },
            ],
          },
        },
      ])
      .toArray(),
    collections.reviews
      .aggregate<{ count: number; avg: number }>([
        { $match: { sellerId } },
        { $group: { _id: null, count: { $sum: 1 }, avg: { $avg: "$rating" } } },
      ])
      .toArray(),
  ]);

  const statusCounts = { total: 0, pending: 0, approved: 0, rejected: 0, archived: 0 };
  for (const row of productStatusRows) {
    if (row._id in statusCounts) statusCounts[row._id as keyof typeof statusCounts] = row.count;
    statusCounts.total += row.count;
  }

  const totals = orderAgg[0]?.totals?.[0] ?? {};
  const reviewStats = reviewAgg[0] ?? { count: 0, avg: 0 };
  const monthlySales = fillMonthly(months, orderAgg[0]?.monthly ?? [], { gross: 0, net: 0, units: 0, orders: 0 });

  return {
    stats: {
      totalProducts: statusCounts.total,
      pendingProducts: statusCounts.pending,
      approvedProducts: statusCounts.approved,
      rejectedProducts: statusCounts.rejected,
      archivedProducts: statusCounts.archived,
      unitsSold: Number(totals.units ?? 0),
      grossRevenue: round2(Number(totals.gross ?? 0)),
      platformFee: round2(Number(totals.fee ?? 0)),
      netEarnings: round2(Number(totals.net ?? 0)),
      totalOrders: Array.isArray(totals.orders) ? totals.orders.length : 0,
      totalReviews: reviewStats.count ?? 0,
      avgRating: Math.round(Number(reviewStats.avg ?? 0) * 10) / 10,
    },
    productStatus: statusCounts,
    monthlySales,
    bestSelling: (orderAgg[0]?.bestSelling ?? []).map((p: Record<string, unknown>) => ({
      id: String(p._id),
      name: p.name,
      thumbnail: p.thumbnail,
      category: p.category,
      units: Number(p.units ?? 0),
      gross: round2(Number(p.gross ?? 0)),
      net: round2(Number(p.net ?? 0)),
    })),
    recentSales: (orderAgg[0]?.recentSales ?? []).map((s: Record<string, unknown>) => ({
      orderId: String(s.orderId),
      orderNumber: s.orderNumber,
      buyerName: s.buyerName,
      productId: String(s.productId),
      productName: s.productName,
      price: round2(Number(s.price ?? 0)),
      sellerEarning: round2(Number(s.sellerEarning ?? 0)),
      paidAt: s.paidAt,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* ADMIN ANALYTICS                                                     */
/* ------------------------------------------------------------------ */
export async function getAdminAnalytics() {
  const months = lastTwelveMonths();
  const start = windowStart();

  const [userRoleRows, userMonthlyRows, productStatusRows, orderAgg, pendingApplications, totalReviews, totalCoupons] =
    await Promise.all([
      collections.users
        .aggregate<{ _id: { role?: string; status?: string }; count: number }>([
          { $group: { _id: { role: "$role", status: "$status" }, count: { $sum: 1 } } },
        ])
        .toArray(),
      collections.users
        .aggregate<{ _id: string; count: number }>([
          { $match: { createdAt: { $gte: start } } },
          { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, count: { $sum: 1 } } },
        ])
        .toArray(),
      collections.products
        .aggregate<{ _id: string; count: number }>([{ $group: { _id: "$status", count: { $sum: 1 } } }])
        .toArray(),
      collections.orders
        .aggregate([
          {
            $facet: {
              totals: [
                { $match: { paymentStatus: "paid" } },
                {
                  $group: {
                    _id: null,
                    paidOrders: { $sum: 1 },
                    grossRevenue: { $sum: "$total" },
                    subtotal: { $sum: "$subtotal" },
                    discounts: { $sum: "$discount" },
                    platformFee: { $sum: "$platformFee" },
                    sellerPayouts: { $sum: "$sellerEarnings" },
                    units: { $sum: { $size: "$items" } },
                  },
                },
              ],
              allOrders: [{ $count: "count" }],
              monthly: [
                { $match: { paymentStatus: "paid", paidAt: { $gte: start } } },
                {
                  $group: {
                    _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } },
                    revenue: { $sum: "$total" },
                    fees: { $sum: "$platformFee" },
                    payouts: { $sum: "$sellerEarnings" },
                    orders: { $sum: 1 },
                  },
                },
              ],
              categories: [
                { $match: { paymentStatus: "paid" } },
                { $unwind: "$items" },
                {
                  $group: {
                    _id: "$items.category",
                    revenue: { $sum: "$items.price" },
                    units: { $sum: 1 },
                  },
                },
                { $sort: { revenue: -1 } },
              ],
              topSellers: [
                { $match: { paymentStatus: "paid" } },
                { $unwind: "$items" },
                {
                  $group: {
                    _id: "$items.sellerId",
                    fallbackName: { $first: "$items.sellerName" },
                    revenue: { $sum: "$items.price" },
                    net: { $sum: "$items.sellerEarning" },
                    units: { $sum: 1 },
                  },
                },
                { $lookup: { from: "user", localField: "_id", foreignField: "_id", as: "seller" } },
                { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
                {
                  $project: {
                    _id: 0,
                    sellerId: { $toString: "$_id" },
                    name: { $ifNull: ["$seller.name", "$fallbackName"] },
                    email: "$seller.email",
                    image: "$seller.image",
                    isVerifiedSeller: { $ifNull: ["$seller.isVerifiedSeller", false] },
                    revenue: 1,
                    net: 1,
                    units: 1,
                  },
                },
                { $sort: { revenue: -1 } },
                { $limit: 5 },
              ],
            },
          },
        ])
        .toArray(),
      collections.sellerApplications.countDocuments({ status: "pending" }),
      collections.reviews.countDocuments(),
      collections.coupons.countDocuments({ kind: "coupon" }),
    ]);

  const userCounts = {
    totalUsers: 0,
    buyers: 0,
    sellers: 0,
    admins: 0,
    activeUsers: 0,
    blockedUsers: 0,
  };
  for (const row of userRoleRows) {
    const role = row._id?.role ?? "buyer";
    const status = row._id?.status ?? "active";
    userCounts.totalUsers += row.count;
    if (role === "admin") userCounts.admins += row.count;
    else if (role === "seller") userCounts.sellers += row.count;
    else userCounts.buyers += row.count;
    if (status === "blocked") userCounts.blockedUsers += row.count;
    else userCounts.activeUsers += row.count;
  }

  const productCounts = { totalProducts: 0, pendingProducts: 0, approvedProducts: 0, rejectedProducts: 0, archivedProducts: 0 };
  for (const row of productStatusRows) {
    productCounts.totalProducts += row.count;
    if (row._id === "pending") productCounts.pendingProducts = row.count;
    else if (row._id === "approved") productCounts.approvedProducts = row.count;
    else if (row._id === "rejected") productCounts.rejectedProducts = row.count;
    else if (row._id === "archived") productCounts.archivedProducts = row.count;
  }

  const facet = orderAgg[0] ?? {};
  const totals = facet.totals?.[0] ?? {};
  const allOrdersCount = facet.allOrders?.[0]?.count ?? 0;

  return {
    stats: {
      ...userCounts,
      ...productCounts,
      totalOrders: Number(allOrdersCount),
      paidOrders: Number(totals.paidOrders ?? 0),
      grossRevenue: round2(Number(totals.grossRevenue ?? 0)),
      subtotalRevenue: round2(Number(totals.subtotal ?? 0)),
      totalDiscounts: round2(Number(totals.discounts ?? 0)),
      platformFee: round2(Number(totals.platformFee ?? 0)),
      sellerPayouts: round2(Number(totals.sellerPayouts ?? 0)),
      unitsSold: Number(totals.units ?? 0),
      totalReviews,
      pendingApplications,
      totalCoupons,
    },
    monthlyRevenue: fillMonthly(months, facet.monthly ?? [], { revenue: 0, fees: 0, payouts: 0, orders: 0 }),
    monthlyRegistrations: fillMonthly(months, userMonthlyRows, { users: 0 }, { users: "count" }),
    categoryDistribution: (facet.categories ?? []).map((c: Record<string, unknown>) => ({
      category: String(c._id ?? "Other"),
      revenue: round2(Number(c.revenue ?? 0)),
      units: Number(c.units ?? 0),
    })),
    topSellers: (facet.topSellers ?? []).map((s: Record<string, unknown>) => ({
      sellerId: s.sellerId,
      name: s.name ?? "Unknown seller",
      email: (s.email as string) ?? "",
      image: s.image ?? null,
      isVerifiedSeller: Boolean(s.isVerifiedSeller),
      revenue: round2(Number(s.revenue ?? 0)),
      net: round2(Number(s.net ?? 0)),
      units: Number(s.units ?? 0),
    })),
  };
}
