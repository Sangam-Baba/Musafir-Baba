import { Staff } from "../models/Staff.js";
import { isSchedulesEnabled } from "./config.js";
import { getAdapter } from "./adapters/index.js";
import { getVersionDetail, listRestores, listVersionSummaries, restoreVersion } from "./restore.service.js";
import {
  ScheduleError,
  accessFor,
  approveSchedule,
  canSchedule,
  cancelSchedule,
  createLater,
  createSchedule,
  getSchedule,
  listSchedules,
  rescheduleSchedule,
  saveAndSchedule,
  scheduleCounts,
} from "./schedule.service.js";

// Everything under /api/schedules answers 404 while the feature is off.
export const requireSchedulesEnabled = (req, res, next) => {
  if (!isSchedulesEnabled()) return res.status(404).json({ success: false, message: "Scheduled publishing is turned off." });
  next();
};

// Who is doing this, from the signed-in user (admins and staff both live in
// Staff). Permissions are read fresh from the database, never from the token.
async function actorOf(req) {
  const id = req.user?.sub;
  const staff = id ? await Staff.findById(id).select("name email role permissions").lean() : null;
  return {
    id: staff?._id || id || null,
    name: staff?.name || req.user?.name || staff?.email || "Unknown",
    role: staff?.role || req.user?.role || "",
    permissions: Array.isArray(staff?.permissions) ? staff.permissions : [],
    // Sign-in email, from the database: used only to confirm a restore.
    email: staff?.email || "",
  };
}

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof ScheduleError) return res.status(error.status).json({ success: false, message: error.message });
    console.error("[schedules] request failed:", error);
    return res.status(500).json({ success: false, message: "Something went wrong with scheduling. Nothing was changed." });
  }
};

export const create = handle(async (req, res) => {
  const actor = await actorOf(req);
  const { module = "package", targetId, action, runAt } = req.body || {};
  const data = await createSchedule({ module, targetId, action, runAt, actor });
  res.status(201).json({ success: true, data });
});

export const saveAndScheduleHandler = handle(async (req, res) => {
  const actor = await actorOf(req);
  const { data, runAt, unpublishAt, publishToo } = req.body || {};
  const result = await saveAndSchedule({ module: req.params.module, targetId: req.params.id, data, runAt, unpublishAt, publishToo: publishToo === true, actor });
  res.status(201).json({ success: true, data: result });
});

// Create a new item at a set time (Destinations Meta).
export const createLaterHandler = handle(async (req, res) => {
  const actor = await actorOf(req);
  const { data, runAt } = req.body || {};
  const result = await createLater({ module: req.params.module, data, runAt, actor });
  res.status(201).json({ success: true, data: result });
});

export const cancel = handle(async (req, res) => {
  const actor = await actorOf(req);
  const reason = String(req.body?.reason || "").slice(0, 300);
  const data = await cancelSchedule({ id: req.params.id, actor, reason });
  res.json({ success: true, data });
});

export const reschedule = handle(async (req, res) => {
  const actor = await actorOf(req);
  const data = await rescheduleSchedule({ id: req.params.id, runAt: req.body?.runAt, actor });
  res.json({ success: true, data });
});

export const list = handle(async (req, res) => {
  const actor = await actorOf(req);
  const data = await listSchedules({ ...req.query, actor });
  res.json({ success: true, ...data });
});

export const counts = handle(async (req, res) => {
  res.json({ success: true, data: await scheduleCounts(await actorOf(req)) });
});

export const getOne = handle(async (req, res) => {
  res.json({ success: true, data: await getSchedule(req.params.id, await actorOf(req)) });
});

export const approve = handle(async (req, res) => {
  const actor = await actorOf(req);
  const data = await approveSchedule({ id: req.params.id, runAt: req.body?.runAt, actor });
  res.json({ success: true, data });
});

// Saved copies of an item's content (newest first, at most 10). Admins and
// staff with Scheduling.
export const versions = handle(async (req, res) => {
  const actor = await actorOf(req);
  res.json({ success: true, data: await listVersionSummaries({ module: req.params.module, targetId: req.params.id, actor }) });
});

export const versionDetail = handle(async (req, res) => {
  const actor = await actorOf(req);
  res.json({ success: true, data: await getVersionDetail({ versionId: req.params.versionId, actor }) });
});

export const restores = handle(async (req, res) => {
  const actor = await actorOf(req);
  res.json({ success: true, data: await listRestores({ module: req.params.module, targetId: req.params.id, actor }) });
});

// Put a saved copy back. The person must type their sign-in email.
export const restore = handle(async (req, res) => {
  const actor = await actorOf(req);
  const ipAddress = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || req.ip || "");
  const userAgent = String(req.headers["user-agent"] || "");
  const result = await restoreVersion({
    versionId: req.params.versionId,
    email: req.body?.email,
    note: req.body?.note,
    actor,
    meta: { ipAddress, userAgent },
  });
  // The change itself is also logged by the existing audit plugin (it runs
  // inside this request); this entry says it was a restore and of which copy.
  try {
    req.logAction?.({
      actionType: "OTHER",
      moduleName: result.adapter.auditModuleName,
      entityId: result.after._id,
      documentTitle: result.restore.targetTitle,
      description: `Restored a saved copy from ${new Date(result.restore.versionSavedAt).toISOString()} (fields: ${result.fields.join(", ")}). Confirmed with email ${result.restore.confirmedEmail}. Restore record ${result.restore._id}.`,
      oldValue: Object.fromEntries(result.fields.map((f) => [f, result.before[f] ?? null])),
      newValue: Object.fromEntries(result.fields.map((f) => [f, result.after[f] ?? null])),
    });
  } catch (error) {
    console.error("[schedules] could not write restore audit log:", error.message);
  }
  res.json({ success: true, data: { restore: result.restore, fields: result.fields } });
});

export const access = handle(async (req, res) => {
  res.json({ success: true, data: accessFor(await actorOf(req)) });
});
