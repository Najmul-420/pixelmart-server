import { Router } from "express";
import { checkActiveUser, verifyAdmin, verifyToken } from "../../middlewares/auth.js";
import * as controller from "./payments.controller.js";

const router = Router();

router.post("/create-checkout-session", verifyToken, checkActiveUser, controller.createCheckoutSession);
router.get("/verify-session", verifyToken, checkActiveUser, controller.verifySession);
router.get("/transactions", verifyToken, checkActiveUser, verifyAdmin, controller.listTransactions);

export default router;
