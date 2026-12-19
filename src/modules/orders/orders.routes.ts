import { Router } from "express";
import {
  checkActiveUser,
  verifyAdmin,
  verifyBuyer,
  verifySeller,
  verifyToken,
} from "../../middlewares/auth.js";
import * as controller from "./orders.controller.js";

const router = Router();

// Buyer
router.post("/", verifyToken, checkActiveUser, verifyBuyer, controller.createOrder);
router.get("/my-orders", verifyToken, checkActiveUser, controller.myOrders);
router.get("/download/:productId", verifyToken, checkActiveUser, controller.downloadProduct);

// Seller
router.get("/seller/sales", verifyToken, checkActiveUser, verifySeller, controller.sellerSales);

// Admin
router.get("/admin/all", verifyToken, checkActiveUser, verifyAdmin, controller.adminOrders);

// Shared (buyer owner / seller involved / admin)
router.get("/:id", verifyToken, checkActiveUser, controller.getOrder);

export default router;
