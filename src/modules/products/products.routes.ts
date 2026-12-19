import { Router } from "express";
import {
  attachOptionalUser,
  checkActiveUser,
  verifyAdmin,
  verifySeller,
  verifyToken,
} from "../../middlewares/auth.js";
import * as controller from "./products.controller.js";

const router = Router();

// Public catalog
router.get("/", controller.listProducts);
router.get("/featured", controller.featuredProducts);
router.get("/trending", controller.trendingProducts);

// Seller
router.get("/seller/mine", verifyToken, checkActiveUser, verifySeller, controller.listMyProducts);
router.post("/", verifyToken, checkActiveUser, verifySeller, controller.createProduct);

// Admin
router.get("/admin/all", verifyToken, checkActiveUser, verifyAdmin, controller.adminListProducts);
router.patch("/:id/status", verifyToken, checkActiveUser, verifyAdmin, controller.updateProductStatus);

// Detail + owner actions
router.get("/:id", attachOptionalUser, controller.getProduct);
router.patch("/:id", verifyToken, checkActiveUser, controller.updateProduct);
router.delete("/:id", verifyToken, checkActiveUser, controller.deleteProduct);

export default router;
