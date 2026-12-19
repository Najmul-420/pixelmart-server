import { Router } from "express";
import { checkActiveUser, verifyAdmin, verifyToken } from "../../middlewares/auth.js";
import * as controller from "./users.controller.js";

const router = Router();

// Authenticated profile & wishlist
router.get("/me", verifyToken, controller.getMe);
router.patch("/me", verifyToken, checkActiveUser, controller.updateMe);
router.get("/wishlist", verifyToken, checkActiveUser, controller.getWishlist);
router.post("/wishlist/:productId", verifyToken, checkActiveUser, controller.addToWishlist);
router.delete("/wishlist/:productId", verifyToken, checkActiveUser, controller.removeFromWishlist);

// Admin user management
router.get("/", verifyToken, checkActiveUser, verifyAdmin, controller.listUsers);
router.patch("/:id/role", verifyToken, checkActiveUser, verifyAdmin, controller.changeUserRole);
router.patch("/:id/status", verifyToken, checkActiveUser, verifyAdmin, controller.changeUserStatus);

export default router;
