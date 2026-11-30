import {
  createPackage,
  deletePackage,
  editPackage,
  approvePackageUpdates,
  rejectPackageUpdates,
  getPackageBySlug,
  getPackages,
  getAllPackages,
  getPackageById,
  getBestSeller,
  getPackageByCategorySlug,
} from "../controllers/package.controller.js";
import { Router } from "express";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";
// import upload from "../middleware/multer.middleware.js";
// Approving / rejecting staff edits: admins, superadmins, and staff given the
// "Approve package changes" permission in Settings → Roles (before: any staff
// with Packages access could call these, though only admins saw the buttons).
const APPROVE = "holidays-approve";

const pkgRoute = Router();

pkgRoute.get("/best-seller", getBestSeller);
pkgRoute.get("/all", getAllPackages);
pkgRoute.get("/category/:slug", getPackageByCategorySlug);
pkgRoute.get("/id/:id", getPackageById);
pkgRoute.get("/:slug", getPackageBySlug);
pkgRoute.post(
  "/",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], "holidays"),
  createPackage
);
pkgRoute.delete(
  "/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], "holidays"),
  deletePackage
);
pkgRoute.patch(
  "/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], "holidays"),
  editPackage
);
pkgRoute.patch(
  "/:id/approve",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], APPROVE),
  approvePackageUpdates
);
pkgRoute.patch(
  "/:id/reject",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], APPROVE),
  rejectPackageUpdates
);
pkgRoute.get("/", getPackages);

export default pkgRoute;
