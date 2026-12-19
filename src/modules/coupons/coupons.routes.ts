import { Router } from "express";
import { checkActiveUser, verifyAdmin, verifyToken } from "../../middlewares/auth.js";
import * as controller from "./coupons.controller.js";

const router = Router();

// Authenticated checkout helper
router.post("/validate", verifyToken, checkActiveUser, controller.validateCoupon);

// Admin management (coupons live inside the `categories` collection)
router.get("/", verifyToken, checkActiveUser, verifyAdmin, controller.listCoupons);
router.post("/", verifyToken, checkActiveUser, verifyAdmin, controller.createCoupon);
router.patch("/:id", verifyToken, checkActiveUser, verifyAdmin, controller.updateCoupon);
router.delete("/:id", verifyToken, checkActiveUser, verifyAdmin, controller.deleteCoupon);

export default router;
