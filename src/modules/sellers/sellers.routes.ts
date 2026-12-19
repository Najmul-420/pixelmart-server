import { Router } from "express";
import {
  checkActiveUser,
  verifyAdmin,
  verifyBuyer,
  verifySeller,
  verifyToken,
} from "../../middlewares/auth.js";
import * as controller from "./sellers.controller.js";

const router = Router();

// Public
router.get("/featured", controller.featuredCreators);

// Buyer application flow
router.post("/apply", verifyToken, checkActiveUser, verifyBuyer, controller.applyAsSeller);
router.get("/my-application", verifyToken, checkActiveUser, controller.getMyApplication);

// Seller verification badge (Optional Feature 4)
router.post("/verification-request", verifyToken, checkActiveUser, verifySeller, controller.requestVerification);

// Admin review flows
router.get("/applications", verifyToken, checkActiveUser, verifyAdmin, controller.listApplications);
router.patch("/applications/:id", verifyToken, checkActiveUser, verifyAdmin, controller.reviewApplication);
router.get("/verification-requests", verifyToken, checkActiveUser, verifyAdmin, controller.listVerificationRequests);
router.patch("/verification-requests/:userId", verifyToken, checkActiveUser, verifyAdmin, controller.reviewVerification);

export default router;
