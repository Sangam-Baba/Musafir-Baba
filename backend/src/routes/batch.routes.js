import { Router } from "express";
import {
  createBatch,
  updateBatch,
  deleteBatch,
  getAllBatch,
  getBatchById,
  getBatchByIds,
  duplicateBatch,
} from "../controllers/batch.controller.js";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";

// Staff with Packages access ("holidays", same as /packages) can create, view
// and edit batches. Before, these routes named no permission and /api/batch
// isn't in the role middleware's URL map, so every staff request was refused.
// Deleting stays admin / superadmin only (no permission passed).
const PACKAGES = "holidays";

const batchRoutes = Router();

batchRoutes.post(
  "/",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], PACKAGES),
  createBatch
);
batchRoutes.post(
  "/duplicate/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], PACKAGES),
  duplicateBatch
);
batchRoutes.get(
  "/",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], PACKAGES),
  getAllBatch
);
batchRoutes.get(
  "/id/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], PACKAGES),
  getBatchById
);
batchRoutes.post(
  "/ids",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], PACKAGES),
  getBatchByIds
);
batchRoutes.patch(
  "/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"], PACKAGES),
  updateBatch
);
batchRoutes.delete(
  "/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"]),
  deleteBatch
);

export default batchRoutes;
