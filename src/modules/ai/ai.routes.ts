import { Router } from "express";
import * as controller from "./ai.controller.js";

const router = Router();

// Public product finder used by the home-page AI widget (guests welcome).
router.post("/recommend", controller.recommend);
router.get("/recommend", controller.recommend);

export default router;
