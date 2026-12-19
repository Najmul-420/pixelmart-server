import { Router } from "express";
import { checkActiveUser, verifyAdmin, verifyToken } from "../../middlewares/auth.js";
import * as controller from "./categories.controller.js";

const router = Router();

router.get("/", controller.listCategories);
router.post("/", verifyToken, checkActiveUser, verifyAdmin, controller.createCategory);
router.patch("/:id", verifyToken, checkActiveUser, verifyAdmin, controller.updateCategory);
router.delete("/:id", verifyToken, checkActiveUser, verifyAdmin, controller.deleteCategory);

export default router;
