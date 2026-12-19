import { ObjectId, type Filter } from "mongodb";
import { collections } from "../../config/db.js";
import type { ApplicationStatus, SellerApplicationDocument, UserDocument } from "../../types/models.js";
import { badRequest, conflict, notFound } from "../../utils/ApiError.js";
import {
  buildMeta,
  escapeRegex,
  isHttpUrl,
  parsePagination,
  parseStringArray,
  pickString,
  toObjectId,
} from "../../utils/query.js";
import { serializeApplication, serializeUser } from "../../utils/serializers.js";

const APPLICATION_STATUSES: ApplicationStatus[] = ["pending", "approved", "rejected"];

function validateApplicationPayload(body: Record<string, unknown>) {
  const fullName = pickString(body.fullName);
  if (fullName.length < 2 || fullName.length > 80) throw badRequest("Full name must be between 2 and 80 characters.");

  const phone = pickString(body.phone);
  if (!/^[+()\-.\s\d]{6,30}$/.test(phone)) throw badRequest("Please enter a valid phone number.");

  const portfolioUrl = pickString(body.portfolioUrl);
  if (portfolioUrl && (portfolioUrl.length > 1000 || !isHttpUrl(portfolioUrl))) {
    throw badRequest("Portfolio URL must be a valid http(s) link.");
  }

  const experience = pickString(body.experience);
  if (experience.length < 10 || experience.length > 2000) {
    throw badRequest("Please describe your experience in at least 10 characters.");
  }

  const skills = parseStringArray(body.skills).map((skill) => skill.slice(0, 40));
  if (skills.length === 0) throw badRequest("Please list at least one skill.");
  if (skills.length > 15) throw badRequest("You can list at most 15 skills.");

  const motivation = pickString(body.motivation);
  if (motivation.length > 1000) throw badRequest("Motivation must be 1000 characters or fewer.");

  return { fullName, phone, portfolioUrl, experience, skills, motivation };
}

/** Buyer submits (or re-submits after rejection) a seller application. */
export async function applyAsSeller(user: UserDocument, body: Record<string, unknown>) {
  if (user.role === "seller") throw badRequest("You are already an approved seller.");
  if (user.role === "admin") throw badRequest("Admin accounts cannot apply to become sellers.");

  const payload = validateApplicationPayload(body);
  const existing = await collections.sellerApplications.find({ userId: user._id }).sort({ createdAt: -1 }).limit(1).toArray();
  const latest = existing[0];

  if (latest?.status === "pending") throw conflict("You already have a seller application pending review.");
  if (latest?.status === "approved") throw conflict("Your seller application has already been approved.");

  const now = new Date();

  if (latest?.status === "rejected") {
    const update = {
      ...payload,
      status: "pending" as ApplicationStatus,
      rejectionReason: null,
      reviewedBy: null,
      reviewedAt: null,
      userName: user.name,
      userEmail: user.email,
      userAvatar: user.image ?? null,
      updatedAt: now,
    };
    await collections.sellerApplications.updateOne({ _id: latest._id }, { $set: update });
    return serializeApplication({ ...latest, ...update, _id: latest._id });
  }

  const doc: SellerApplicationDocument = {
    _id: new ObjectId(),
    userId: user._id,
    userName: user.name,
    userEmail: user.email,
    userAvatar: user.image ?? null,
    ...payload,
    status: "pending",
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await collections.sellerApplications.insertOne(doc);
  return serializeApplication(doc);
}

export async function getMyApplication(user: UserDocument) {
  const [latest] = await collections.sellerApplications
    .find({ userId: user._id })
    .sort({ createdAt: -1 })
    .limit(1)
    .toArray();
  return latest ? serializeApplication(latest) : null;
}

/** Admin: paginated seller applications with live status counts. */
export async function listApplications(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, 10, 50);
  const filter: Filter<SellerApplicationDocument> = {};
  const status = pickString(query.status);
  if (status && (APPLICATION_STATUSES as string[]).includes(status)) {
    filter.status = status as ApplicationStatus;
  }
  const search = pickString(query.search);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ fullName: rx }, { userEmail: rx }, { userName: rx }];
  }

  const [docs, total, countsAgg] = await Promise.all([
    collections.sellerApplications.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.sellerApplications.countDocuments(filter),
    collections.sellerApplications
      .aggregate<{ _id: ApplicationStatus; count: number }>([{ $group: { _id: "$status", count: { $sum: 1 } } }])
      .toArray(),
  ]);

  const counts: Record<string, number> = { pending: 0, approved: 0, rejected: 0, total: 0 };
  for (const row of countsAgg) {
    counts[row._id] = row.count;
    counts.total += row.count;
  }

  return { data: docs.map(serializeApplication), meta: { ...buildMeta(total, page, limit), counts } };
}

/** Admin: approve (auto-promotes buyer -> seller) or reject an application. */
export async function reviewApplication(admin: UserDocument, rawId: string, body: Record<string, unknown>) {
  const id = toObjectId(rawId, "application id");
  const status = pickString(body.status) as ApplicationStatus;
  if (status !== "approved" && status !== "rejected") {
    throw badRequest('Decision must be either "approved" or "rejected".');
  }
  const rejectionReason = pickString(body.rejectionReason);
  if (status === "rejected" && rejectionReason.length < 3) {
    throw badRequest("A rejection reason is required when rejecting an application.");
  }

  const application = await collections.sellerApplications.findOne({ _id: id });
  if (!application) throw notFound("Seller application not found.");
  if (application.status !== "pending") throw badRequest("This application has already been reviewed.");

  const now = new Date();
  const update = {
    status,
    rejectionReason: status === "rejected" ? rejectionReason : null,
    reviewedBy: admin._id,
    reviewedAt: now,
    updatedAt: now,
  };
  await collections.sellerApplications.updateOne({ _id: id }, { $set: update });

  if (status === "approved") {
    const applicant = await collections.users.findOne({ _id: application.userId });
    if (applicant && applicant.role === "buyer") {
      await collections.users.updateOne(
        { _id: applicant._id },
        { $set: { role: "seller", updatedAt: now } }
      );
    }
  }

  return serializeApplication({ ...application, ...update, _id: id });
}

/** Public: featured creators with live product/sales/rating stats. */
export async function getFeaturedCreators(limit = 4) {
  const safeLimit = Math.min(Math.max(limit, 1), 12);
  const items = await collections.users
    .aggregate([
      { $match: { role: "seller", status: "active" } },
      {
        $lookup: {
          from: "products",
          let: { sellerId: "$_id" },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ["$sellerId", "$$sellerId"] }, { $eq: ["$status", "approved"] }] } } },
            {
              $group: {
                _id: null,
                productCount: { $sum: 1 },
                totalSales: { $sum: "$totalSales" },
                avgRating: { $avg: "$rating" },
              },
            },
          ],
          as: "stats",
        },
      },
      {
        $addFields: {
          productCount: { $ifNull: [{ $arrayElemAt: ["$stats.productCount", 0] }, 0] },
          totalSales: { $ifNull: [{ $arrayElemAt: ["$stats.totalSales", 0] }, 0] },
          avgRating: { $ifNull: [{ $arrayElemAt: ["$stats.avgRating", 0] }, 0] },
        },
      },
      { $sort: { totalSales: -1, productCount: -1, createdAt: 1 } },
      { $limit: safeLimit },
      {
        $project: {
          _id: 1,
          name: 1,
          image: 1,
          bio: 1,
          isVerifiedSeller: 1,
          createdAt: 1,
          productCount: 1,
          totalSales: 1,
          avgRating: 1,
        },
      },
    ])
    .toArray();

  return items.map((u) => ({
    id: String(u._id),
    name: u.name as string,
    image: (u.image as string | null) ?? null,
    bio: (u.bio as string) ?? "",
    isVerifiedSeller: Boolean(u.isVerifiedSeller),
    memberSince: u.createdAt as Date,
    productCount: Number(u.productCount ?? 0),
    totalSales: Number(u.totalSales ?? 0),
    avgRating: Math.round(Number(u.avgRating ?? 0) * 10) / 10,
  }));
}

/** Seller (Optional Feature 4): request a verified creator badge. */
export async function requestVerification(user: UserDocument) {
  if (user.role !== "seller") throw badRequest("Only approved sellers can request verification.");
  if (user.isVerifiedSeller) throw badRequest("Your store is already verified.");
  if (user.verificationRequested) throw conflict("You already have a verification request pending review.");

  const update = { verificationRequested: true, updatedAt: new Date() };
  await collections.users.updateOne({ _id: user._id }, { $set: update });
  return serializeUser({ ...user, ...update, _id: user._id });
}

/** Admin: sellers waiting for a verified badge. */
export async function listVerificationRequests() {
  const items = await collections.users
    .aggregate([
      { $match: { role: "seller", verificationRequested: true, isVerifiedSeller: { $ne: true } } },
      {
        $lookup: {
          from: "products",
          let: { sellerId: "$_id" },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ["$sellerId", "$$sellerId"] }, { $eq: ["$status", "approved"] }] } } },
            {
              $group: {
                _id: null,
                productCount: { $sum: 1 },
                totalSales: { $sum: "$totalSales" },
                avgRating: { $avg: "$rating" },
              },
            },
          ],
          as: "stats",
        },
      },
      {
        $addFields: {
          productCount: { $ifNull: [{ $arrayElemAt: ["$stats.productCount", 0] }, 0] },
          totalSales: { $ifNull: [{ $arrayElemAt: ["$stats.totalSales", 0] }, 0] },
          avgRating: { $ifNull: [{ $arrayElemAt: ["$stats.avgRating", 0] }, 0] },
        },
      },
      { $sort: { updatedAt: -1 } },
      {
        $project: {
          _id: 1,
          name: 1,
          email: 1,
          image: 1,
          phone: 1,
          bio: 1,
          createdAt: 1,
          updatedAt: 1,
          productCount: 1,
          totalSales: 1,
          avgRating: 1,
        },
      },
    ])
    .toArray();

  return items.map((u) => ({
    id: String(u._id),
    name: u.name as string,
    email: u.email as string,
    image: (u.image as string | null) ?? null,
    phone: (u.phone as string) ?? "",
    bio: (u.bio as string) ?? "",
    requestedAt: u.updatedAt as Date,
    memberSince: u.createdAt as Date,
    productCount: Number(u.productCount ?? 0),
    totalSales: Number(u.totalSales ?? 0),
    avgRating: Math.round(Number(u.avgRating ?? 0) * 10) / 10,
  }));
}

/** Admin: approve or reject a seller verification request. */
export async function reviewVerification(rawUserId: string, body: Record<string, unknown>) {
  const userId = toObjectId(rawUserId, "user id");
  if (typeof body.approve !== "boolean") throw badRequest('"approve" must be true or false.');

  const seller = await collections.users.findOne({ _id: userId, role: "seller" });
  if (!seller) throw notFound("Seller not found.");
  if (!seller.verificationRequested) throw badRequest("This seller has no pending verification request.");

  const update = {
    isVerifiedSeller: body.approve === true,
    verificationRequested: false,
    updatedAt: new Date(),
  };
  await collections.users.updateOne({ _id: userId }, { $set: update });
  return serializeUser({ ...seller, ...update, _id: userId } as UserDocument);
}
