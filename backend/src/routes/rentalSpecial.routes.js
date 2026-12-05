import { Router } from "express";
import {
  getAllSpecialTypes,
  getSpecialTypeById,
  createSpecialType,
  updateSpecialType,
  deleteSpecialType,
  getAllSpecialPages,
  getSpecialPageById,
  createSpecialPage,
  updateSpecialPage,
  deleteSpecialPage,
  lookupSpecialPage,
  getAllSubCategories,
  getSubCategoryById,
  createSubCategory,
  updateSubCategory,
  deleteSubCategory,
  getRelatedPageOptions,
  matchSpecialPage,
} from "../controllers/rentalSpecial.controller.js";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";

// Staff access: special types follow "master-vehicle-type", special pages
// follow "master-pickup-destination" (same as City + Type pages). Passed
// explicitly, so the shared permission map is not changed.
const adminWith = (permission) => [
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], permission),
];
const typeAdmin = adminWith("master-vehicle-type");
const pageAdmin = adminWith("master-pickup-destination");

const rentalSpecialRoutes = Router();

// Public (used by /rental/{location}/{special-type}[/{slug}])
rentalSpecialRoutes.get("/lookup", lookupSpecialPage);
// Public: the special page for a searched route (rental search box)
rentalSpecialRoutes.get("/match", matchSpecialPage);

rentalSpecialRoutes.get("/types", ...typeAdmin, getAllSpecialTypes);
rentalSpecialRoutes.get("/types/:id", ...typeAdmin, getSpecialTypeById);
rentalSpecialRoutes.post("/types", ...typeAdmin, createSpecialType);
rentalSpecialRoutes.patch("/types/:id", ...typeAdmin, updateSpecialType);
rentalSpecialRoutes.delete("/types/:id", ...typeAdmin, deleteSpecialType);

// Sub-categories: same access as special types
rentalSpecialRoutes.get("/subcategories", ...typeAdmin, getAllSubCategories);
rentalSpecialRoutes.get("/subcategories/:id", ...typeAdmin, getSubCategoryById);
rentalSpecialRoutes.post("/subcategories", ...typeAdmin, createSubCategory);
rentalSpecialRoutes.patch("/subcategories/:id", ...typeAdmin, updateSubCategory);
rentalSpecialRoutes.delete("/subcategories/:id", ...typeAdmin, deleteSubCategory);

// The pages that can be picked as "Related pages" (same access as special pages)
rentalSpecialRoutes.get("/link-options", ...pageAdmin, getRelatedPageOptions);
rentalSpecialRoutes.get("/pages", ...pageAdmin, getAllSpecialPages);
rentalSpecialRoutes.get("/pages/:id", ...pageAdmin, getSpecialPageById);
rentalSpecialRoutes.post("/pages", ...pageAdmin, createSpecialPage);
rentalSpecialRoutes.patch("/pages/:id", ...pageAdmin, updateSpecialPage);
rentalSpecialRoutes.delete("/pages/:id", ...pageAdmin, deleteSpecialPage);

export default rentalSpecialRoutes;
