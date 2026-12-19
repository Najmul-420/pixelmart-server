import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express from "express";
import { auth } from "./config/auth.js";
import { db } from "./config/db.js";
import { allowedOrigins } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.js";
import aiRoutes from "./modules/ai/ai.routes.js";
import analyticsRoutes from "./modules/analytics/analytics.routes.js";
import categoriesRoutes from "./modules/categories/categories.routes.js";
import couponsRoutes from "./modules/coupons/coupons.routes.js";
import ordersRoutes from "./modules/orders/orders.routes.js";
import { stripeWebhook } from "./modules/payments/payments.controller.js";
import paymentsRoutes from "./modules/payments/payments.routes.js";
import productsRoutes from "./modules/products/products.routes.js";
import reviewsRoutes from "./modules/reviews/reviews.routes.js";
import sellersRoutes from "./modules/sellers/sellers.routes.js";
import usersRoutes from "./modules/users/users.routes.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow browser requests from configured origins and non-browser clients (no Origin header).
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "Stripe-Signature"],
    })
  );

  app.get("/", (_req, res) => {
    res.json({
      success: true,
      message: "PixelMart API is running.",
      data: { name: "PixelMart – Digital Product Marketplace API", version: "1.0.0" },
    });
  });

  // Stripe webhook requires the raw request body — mount before express.json().
  app.post("/api/payments/webhook", express.raw({ type: "application/json" }), stripeWebhook);

  // Better Auth handler (must be mounted before the JSON body parser).
  app.all(/^\/api\/auth(?:\/.*)?$/, toNodeHandler(auth));

  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));

  app.get("/api/health", async (_req, res) => {
    try {
      await db.command({ ping: 1 });
      res.json({
        success: true,
        data: { status: "ok", database: "connected", timestamp: new Date().toISOString() },
      });
    } catch {
      res.status(503).json({ success: false, message: "Database is unavailable." });
    }
  });

  app.use("/api/users", usersRoutes);
  app.use("/api/products", productsRoutes);
  app.use("/api/sellers", sellersRoutes);
  app.use("/api/orders", ordersRoutes);
  app.use("/api/payments", paymentsRoutes);
  app.use("/api/reviews", reviewsRoutes);
  app.use("/api/analytics", analyticsRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api/categories", categoriesRoutes);
  app.use("/api/coupons", couponsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
