import { Router } from "express";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { validateSession } from "../middleware/session.middleware.js";
import {
  access,
  approve,
  cancel,
  counts,
  create,
  createLaterHandler,
  getOne,
  list,
  requireSchedulesEnabled,
  reschedule,
  restore,
  restores,
  saveAndScheduleHandler,
  versionDetail,
  versions,
} from "./schedule.controller.js";
import { allModules, getAdapter } from "./adapters/index.js";
import { SCHEDULING_PERMISSION } from "./config.js";

// /api/schedules — scheduled publishing.
// Who gets in: admins and superadmins; staff with "scheduling" (Staff → Roles
// → Schedules); and approvers of sections with an approval step (e.g. "Approve
// package changes"), who may only approve/reject what awaits approval. The
// exact rules are applied per action in the service. The existing auth /
// session / role middlewares are used as they are.
const ENTRY_PERMISSIONS = [
  SCHEDULING_PERMISSION,
  ...new Set(allModules().map((m) => getAdapter(m).approvalPermission).filter(Boolean)),
];

const router = Router();

router.use(requireSchedulesEnabled);
router.use(isAuthenticated, validateSession, authorizedRoles(["admin", "superadmin"], ENTRY_PERMISSIONS));

router.get("/", list);
router.get("/counts", counts);
router.get("/access", access);
router.get("/versions/:module/:id", versions);
router.get("/version/:versionId", versionDetail);
router.get("/restores/:module/:id", restores);
router.get("/:id", getOne);
router.post("/", create);
router.post("/:module/:id/save-and-schedule", saveAndScheduleHandler);
router.post("/create-later/:module", createLaterHandler);
router.post("/:id/cancel", cancel);
router.post("/:id/approve", approve);
router.post("/version/:versionId/restore", restore);
router.patch("/:id", reschedule);

export default router;
