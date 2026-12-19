import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { client, db } from "./db.js";
import { allowedOrigins, env } from "./env.js";

/**
 * Better Auth configuration (mounted at /api/auth):
 *  - Email + password (no email verification, no forgot-password flow)
 *  - Google OAuth
 *  - Custom user fields with safe server-side defaults
 */
const isProduction =
  env.nodeEnv === "production" || env.betterAuthUrl.startsWith("https://");

export const auth = betterAuth({
  appName: "PixelMart",
  baseURL: env.betterAuthUrl,
  basePath: "/api/auth",
  secret: env.betterAuthSecret,
  database: mongodbAdapter(db, { client, transaction: false }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    maxPasswordLength: 128,
    autoSignIn: true,
  },
  socialProviders: {
    google: {
      clientId: env.googleClientId || "google-client-id-not-configured",
      clientSecret: env.googleClientSecret || "google-client-secret-not-configured",
    },
  },
  user: {
    modelName: "user",
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "buyer",
        input: false,
      },
      status: {
        type: "string",
        required: false,
        defaultValue: "active",
        input: false,
      },
      phone: {
        type: "string",
        required: false,
        defaultValue: "",
        input: true,
      },
      bio: {
        type: "string",
        required: false,
        defaultValue: "",
        input: true,
      },
      wishlist: {
        type: "string[]",
        required: false,
        defaultValue: [],
        input: false,
      },
      isVerifiedSeller: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
      verificationRequested: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },
  trustedOrigins: allowedOrigins,
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh once per day
  },
  advanced: {
    cookiePrefix: "pixelmart",
    // The client and API are deployed on different Vercel domains, so the
    // session cookie must be sent on cross-site requests in production.
    useSecureCookies: isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: isProduction ? "none" : "lax",
      secure: isProduction,
      path: "/",
    },
  },
});

export type AuthSession = typeof auth.$Infer.Session;
