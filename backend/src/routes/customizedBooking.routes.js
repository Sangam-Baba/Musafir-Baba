import { Router } from "express";
import {
  createCutomizedBooking,
  updateCustomizedBooking,
  getCustomizedBookings,
  getCustomizedBookingsById,
  deleteCustomizedBooking,
} from "../controllers/customizedBookings.controller.js";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";
const customizedBookingRoutes = Router();

customizedBookingRoutes.post(
  "/",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "user", "superadmin"]),
  createCutomizedBooking
);
customizedBookingRoutes.get(
  "/",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"]),
  getCustomizedBookings
);
// These three had no login check: anyone could read, edit (even mark Paid) or
// delete any booking. Nothing in the website or apps calls them.
customizedBookingRoutes.get(
  "/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "user", "superadmin"]),
  getCustomizedBookingsById // a customer sees only their own
);
customizedBookingRoutes.patch(
  "/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"]),
  updateCustomizedBooking
);
customizedBookingRoutes.delete(
  "/:id",
  isAuthenticated,
  validateSession,
  authorizedRoles(["admin", "superadmin"]),
  deleteCustomizedBooking
);

export default customizedBookingRoutes;
