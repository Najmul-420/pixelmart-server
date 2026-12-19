import { Router } from "express";
import {
  checkActiveUser,
  verifyAdmin,
  verifyBuyer,
  verifySeller,
  verifyToken,
} from "../../middlewares/auth.js";
import * as controller from "./reviews.controller.js";

const router = Router();

// Public
router.get("/featured", controller.featuredReviews);
router.get("/product/:productId", controller.productReviews);

// Buyer
router.get("/my-reviews", verifyToken, checkActiveUser, controller.myReviews);
router.get("/can-review/:productId", verifyToken, checkActiveUser, controller.reviewEligibility);
router.post("/", verifyToken, checkActiveUser, verifyBuyer, controller.createReview);

// Seller (read-only)
router.get("/seller-reviews", verifyToken, checkActiveUser, verifySeller, controller.sellerReviews);

// Admin
router.get("/admin/all", verifyToken, checkActiveUser, verifyAdmin, controller.adminReviews);

// Shared owner / admin actions
router.patch("/:id", verifyToken, checkActiveUser, controller.updateReview);
router.delete("/:id", verifyToken, checkActiveUser, controller.deleteReview);

export default router;
