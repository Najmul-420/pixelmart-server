import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler } from "express";
import { ObjectId } from "mongodb";
import { auth } from "../config/auth.js";
import { collections } from "../config/db.js";
import { ApiError, forbidden, unauthorized } from "../utils/ApiError.js";

/**
 * verifyToken — validates the Better Auth session cookie/token and loads the
 * authoritative user document from MongoDB. Identity never comes from client payloads.
 */
export const verifyToken: RequestHandler = async (req, _res, next) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session?.user?.id) {
      return next(unauthorized("Authentication required. Please sign in."));
    }

    const user = await collections.users.findOne({ _id: new ObjectId(session.user.id) });
    if (!user) {
      return next(unauthorized("Account no longer exists. Please sign in again."));
    }

    req.user = user;
    req.session = {
      id: session.session.id,
      token: session.session.token,
      userId: session.user.id,
      expiresAt: session.session.expiresAt,
    };
    return next();
  } catch (error) {
    if (error instanceof ApiError) return next(error);
    return next(unauthorized("Invalid or expired session. Please sign in again."));
  }
};

/** Optional auth — attaches the user when a valid session exists, never rejects. */
export const attachOptionalUser: RequestHandler = async (req, _res, next) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });
    if (session?.user?.id) {
      const user = await collections.users.findOne({ _id: new ObjectId(session.user.id) });
      if (user) req.user = user;
    }
  } catch {
    // Ignore invalid sessions for public endpoints.
  }
  return next();
};

/** checkActiveUser — blocks accounts whose status is "blocked" with HTTP 403. */
export const checkActiveUser: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.status === "blocked") {
    return next(
      new ApiError(403, "Your account has been blocked. Please contact PixelMart support for assistance.")
    );
  }
  return next();
};

/** verifyAdmin — requires an authenticated, active admin. */
export const verifyAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== "admin") return next(forbidden("Admin access is required for this resource."));
  return next();
};

/** verifySeller — requires an approved seller account. */
export const verifySeller: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== "seller") {
    return next(forbidden("Only approved sellers can access this resource."));
  }
  return next();
};

/** verifyBuyer — requires a buyer account. */
export const verifyBuyer: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (req.user.role !== "buyer") return next(forbidden("This action is available to buyer accounts only."));
  return next();
};
