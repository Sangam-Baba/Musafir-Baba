import { Router } from "express";
import {
  getPublicNavMenu,
  getAllNavMenu,
  getNavMenuById,
  createNavMenuItem,
  updateNavMenuItem,
  deleteNavMenuItem,
  reorderNavMenu,
} from "../controllers/navMenu.controller.js";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";

const navMenuRoutes = Router();
const adminOnly = [
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"]),
];

navMenuRoutes.get("/", getPublicNavMenu);
// Static paths before "/:id"
navMenuRoutes.get("/all", ...adminOnly, getAllNavMenu);
navMenuRoutes.patch("/reorder", ...adminOnly, reorderNavMenu);
navMenuRoutes.get("/:id", ...adminOnly, getNavMenuById);
navMenuRoutes.post("/", ...adminOnly, createNavMenuItem);
navMenuRoutes.patch("/:id", ...adminOnly, updateNavMenuItem);
navMenuRoutes.delete("/:id", ...adminOnly, deleteNavMenuItem);

export default navMenuRoutes;
