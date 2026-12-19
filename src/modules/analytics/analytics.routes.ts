import { Router } from "express";
import {
  checkActiveUser,
  verifyAdmin,
  verifyBuyer,
  verifySeller,
  verifyToken,
} from "../../middlewares/auth.js";
import * as controller from "./analytics.controller.js";

const router = Router();

router.get("/buyer", verifyToken, checkActiveUser, verifyBuyer, controller.buyerAnalytics);
router.get("/seller", verifyToken, checkActiveUser, verifySeller, controller.sellerAnalytics);
router.get("/admin", verifyToken, checkActiveUser, verifyAdmin, controller.adminAnalytics);

export default router;
