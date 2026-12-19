import express from "express";
import { createApp } from "../src/app.js";
import { ensureAdminUser } from "../src/config/bootstrap.js";
import { connectDB } from "../src/config/db.js";

/**
 * Vercel Serverless entrypoint.
 *
 * The full PixelMart Express app (routes, auth, webhook + JSON body parsing and
 * error handlers) lives in `createApp()`. Here we wrap it in a tiny outer app
 * whose only job is to make sure MongoDB is connected and the admin/bootstrap
 * check has run once per cold start before the first request reaches a route.
 */

const api = createApp();

let initialization: Promise<void> | null = null;

function initialize(): Promise<void> {
  if (!initialization) {
    initialization = (async () => {
      await connectDB();
      await ensureAdminUser();
    })().catch((error) => {
      // Allow the next request to retry after a transient failure instead of
      // caching a rejected promise for the rest of the instance's lifetime.
      initialization = null;
      throw error;
    });
  }
  return initialization;
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(async (_req, res, next) => {
  try {
    await initialize();
    next();
  } catch (error) {
    console.error("[vercel] Initialization failed:", error);
    res.status(503).json({
      success: false,
      message: "Service is temporarily unavailable. Please try again shortly.",
    });
  }
});

app.use(api);

export default app;
