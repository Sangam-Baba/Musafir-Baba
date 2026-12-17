import { Router } from "express";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";
import { approveCustomizedTourUpdates, rejectCustomizedTourUpdates } from "../controllers/customizedTourPackage.controller.js";

// Customized Packages: who may Approve / Reject waiting changes.
//
// Owner decision: the same permission as packages ("Approve package changes",
// holidays-approve), instead of anyone with Customized Packages access.
//
// Behind its own switch, CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION=true.
// Mounted just BEFORE the existing /customizedtourpackage routes:
//   - switch OFF: every request passes straight through to the existing routes,
//     exactly as before this file existed.
//   - switch ON: PATCH /:id/approve and /:id/reject are answered here with the
//     packages rule (admins, superadmins, staff with holidays-approve) and the
//     SAME existing controller functions. Everything else passes through.
// The existing route file and controller are not changed.
export const APPROVE_PERMISSION = "holidays-approve";
export const isCustomizedApproveSwitchOn = () => process.env.CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION === "true";

const router = Router();

router.use((req, res, next) => (isCustomizedApproveSwitchOn() ? next() : next("router")));

router.patch("/:id/approve", isAuthenticated, validateSession, authorizedRoles(["admin", "superadmin"], APPROVE_PERMISSION), approveCustomizedTourUpdates);
router.patch("/:id/reject", isAuthenticated, validateSession, authorizedRoles(["admin", "superadmin"], APPROVE_PERMISSION), rejectCustomizedTourUpdates);

export default router;
