import { Router } from "express";
import { brandController, typeController, destinationController, fuelTypeController, transmissionController, visaTypeController, visaValidityController, visaDurationController, visaRejectionReasonController, visaExpertTipController } from "../controllers/masterData.controller.js";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";
import { refuseSpecialTypeName } from "../controllers/rentalSpecial.controller.js";
import { syncVehicleTypeName } from "../controllers/vehicleTypeRename.js";

const masterDataRoutes = Router();

const applyRoutes = (path, controller) => {
  masterDataRoutes.post(
    path,
    isAuthenticated,
    validateSession,
    authorizedRoles(["admin", "superadmin"]),
    controller.create
  );
  
  // Publicly accessible for frontend fetching (or require auth if you prefer, but usually frontends need this list for dropdowns if available publicly, though here we will use it for admin and public)
  masterDataRoutes.get(path, controller.getAll);
  masterDataRoutes.get(`${path}/:id`, controller.getById);
  masterDataRoutes.get(`${path}/slug/:slug`, controller.getBySlug);
  
  masterDataRoutes.patch(
    `${path}/:id`,
    isAuthenticated,
    validateSession,
    authorizedRoles(["admin", "superadmin"]),
    controller.update
  );
  masterDataRoutes.delete(
    `${path}/:id`,
    isAuthenticated,
    validateSession,
    authorizedRoles(["admin", "superadmin"]),
    controller.delete
  );
};

// Vehicle types may not take a special rental type's name (both own
// /rental/{slug}); this check runs first and the type routes below are unchanged
masterDataRoutes.post("/type", refuseSpecialTypeName);
masterDataRoutes.patch("/type/:id", refuseSpecialTypeName);
// Renaming a type also renames it on its vehicles (their URLs follow)
masterDataRoutes.patch("/type/:id", syncVehicleTypeName);

applyRoutes("/brand", brandController);
applyRoutes("/type", typeController);
applyRoutes("/pickup-destination", destinationController);
applyRoutes("/fuel-type", fuelTypeController);
applyRoutes("/transmission", transmissionController);
applyRoutes("/visa-type", visaTypeController);
applyRoutes("/visa-validity", visaValidityController);
applyRoutes("/visa-duration", visaDurationController);
applyRoutes("/visa-rejection-reasons", visaRejectionReasonController);
applyRoutes("/visa-expert-tips", visaExpertTipController);

export default masterDataRoutes;
