import { createHash } from "node:crypto";
import dotenv from "dotenv";

dotenv.config();

/** Trim whitespace / stray trailing semicolons from env values. */
function clean(value: string | undefined): string {
  return (value ?? "").trim().replace(/[;\s]+$/g, "").trim();
}

const rawPort = clean(process.env.PORT);
const parsedPort = Number.parseInt(rawPort || "5000", 10);
const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 5000;

const rawSecret = clean(process.env.BETTER_AUTH_SECRET);
/** Better Auth wants a strong secret; derive a stable 64-char key if the provided one is short. */
const betterAuthSecret =
  rawSecret.length >= 32
    ? rawSecret
    : createHash("sha256").update(rawSecret || "pixelmart-development-secret").digest("hex");

/** Placeholders such as `your_stripe_secret_key` should be treated as "not configured". */
export function isConfigured(value: string | undefined): boolean {
  const v = clean(value);
  if (!v) return false;
  if (/^your[_-]/i.test(v)) return false;
  if (/(placeholder|change[_-]?me|xxx+)/i.test(v)) return false;
  if (/_here$/i.test(v)) return false;
  return true;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port,
  mongoUri: clean(process.env.MONGODB_URI),
  dbName: clean(process.env.DB_NAME) || "pixelmartDB",
  clientUrl: (clean(process.env.CLIENT_URL) || "http://localhost:3000").replace(/\/+$/, ""),
  betterAuthUrl: (clean(process.env.BETTER_AUTH_URL) || "http://localhost:5000").replace(/\/+$/, ""),
  betterAuthSecret,
  googleClientId: clean(process.env.GOOGLE_CLIENT_ID) || clean(process.env.BETTER_AUTH_CLIENT_ID),
  googleClientSecret: clean(process.env.GOOGLE_CLIENT_SECRET) || clean(process.env.BETTER_AUTH_CLIENT_SECRET),
  stripeSecretKey: clean(process.env.STRIPE_SECRET_KEY),
  stripeWebhookSecret: clean(process.env.STRIPE_WEBHOOK_SECRET),
  geminiApiKey: clean(process.env.GEMINI_API_KEY),
  geminiModel: clean(process.env.GEMINI_MODEL) || "gemini-2.0-flash",
  adminEmail: clean(process.env.ADMIN_EMAIL),
  adminPassword: clean(process.env.ADMIN_PASSWORD),
};

export const allowedOrigins = Array.from(
  new Set([env.clientUrl, "http://localhost:3000", "http://127.0.0.1:3000"])
);
