import mongoose from "mongoose";
import { ScheduledAction, ACTIVE_STATES, EXCLUSIVE_ACTIONS, SCHEDULE_ACTIONS, SCHEDULE_STATES } from "../models/ScheduledAction.js";
import { allModules, getAdapter } from "./adapters/index.js";
import { MAX_AHEAD_MS, MIN_LEAD_MS, SCHEDULING_PERMISSION } from "./config.js";
import { wordsFor } from "./words.js";

export class ScheduleError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const ADMIN_ROLES = ["admin", "superadmin"];
export const isAdminActor = (actor) => ADMIN_ROLES.includes(actor?.role);

// --- Who may do what ------------------------------------------------------
// `actor` is { id, name, role, permissions }. Only id/name/role are stored.
const permsOf = (actor) => (Array.isArray(actor?.permissions) ? actor.permissions : []);

// Admins/superadmins, or staff with the "scheduling" permission (any section).
export const canSchedule = (actor) => isAdminActor(actor) || permsOf(actor).includes(SCHEDULING_PERMISSION);

// Sections with an approval step (packages): admins, or staff with that
// section's approve permission. Sections without one: nobody needs approval.
export const canApproveIn = (actor, adapter) =>
  isAdminActor(actor) || (!!adapter?.approvalPermission && permsOf(actor).includes(adapter.approvalPermission));

const needsApproval = (actor, adapter) => !!adapter?.approvalPermission && !canApproveIn(actor, adapter);

const approverModules = (actor) => allModules().filter((m) => getAdapter(m).approvalPermission && canApproveIn(actor, getAdapter(m)));

export const stored = (actor) => ({ id: asObjectIdOrNull(actor?.id), name: actor?.name || "", role: actor?.role || "" });
function asObjectIdOrNull(id) {
  return id && mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null;
}

// Which schedules this person may see: admins see all; others see their own,
// plus, for approvers, everything awaiting approval in sections they approve.
const asObjectId = (id) => (id && mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null);

function visibilityFilter(actor) {
  if (isAdminActor(actor)) return {};
  const or = [{ "createdBy.id": asObjectId(actor?.id) }];
  const modules = approverModules(actor);
  if (modules.length) or.push({ state: "awaiting_approval", module: { $in: modules } });
  return { $or: or };
}

function requireCanSchedule(actor) {
  if (!canSchedule(actor)) throw new ScheduleError(403, "You don't have the Scheduling permission.");
}

// Sections whose own save routes are admin-only (categories) keep that rule for
// scheduling too, so the Scheduling permission never opens a new way in.
// The name shown for an item in schedules: an adapter may describe it (e.g. a
// page without a title of its own), otherwise its title.
const titleOf = async (adapter, doc) => (typeof adapter.describe === "function" ? await adapter.describe(doc) : adapter.title(doc));

export const canUseSection = (actor, adapter) => !adapter?.adminOnly || isAdminActor(actor);
function requireSectionAccess(actor, adapter) {
  if (!canUseSection(actor, adapter)) throw new ScheduleError(403, `Only admins can schedule ${adapter.labelPlural || adapter.label.toLowerCase() + "s"}, the same as editing them.`);
}

const fmtIST = (d) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export const historyEntry = (at, event, by, fromState, toState, note = "") => ({
  at,
  event,
  by: by ? { id: by.id || null, name: by.name || "", role: by.role || "" } : null,
  fromState: fromState || null,
  toState: toState || null,
  note,
});

const unlocked = (now) => ({ $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] });

function parseRunAt(value, now, label = "Scheduled time") {
  const runAt = value ? new Date(value) : null;
  if (!runAt || Number.isNaN(runAt.getTime())) throw new ScheduleError(400, `${label} is missing or not a valid date.`);
  if (runAt.getTime() < now.getTime() + MIN_LEAD_MS) {
    throw new ScheduleError(400, `${label} must be at least 2 minutes from now.`);
  }
  if (runAt.getTime() > now.getTime() + MAX_AHEAD_MS) {
    throw new ScheduleError(400, `${label} can be at most one year ahead.`);
  }
  return runAt;
}

function requireAdapter(module) {
  const adapter = getAdapter(module);
  if (!adapter) throw new ScheduleError(400, "This module can't be scheduled.");
  return adapter;
}

function requireId(id, what = "item") {
  if (!mongoose.isValidObjectId(id)) throw new ScheduleError(400, `Invalid ${what} id.`);
  return new mongoose.Types.ObjectId(String(id));
}

const findActive = (module, targetId, action) =>
  ScheduledAction.findOne({ module, targetId, action, active: true }).lean();

// Works out what a publish schedule for this item would record, or refuses.
// `ignoreId` skips the schedule being rescheduled when checking order.
async function planPublish(adapter, doc, runAt, ignoreId = null) {
  const w = wordsFor(adapter);
  const snap = adapter.snapshotForPublish(doc);
  if (adapter.isPublished(doc) && !snap.withChanges) {
    throw new ScheduleError(
      400,
      adapter.approvalPermission
        ? `This is already ${w.live} and has no changes waiting for approval, so there is nothing to ${w.publish}.`
        : `This is already ${w.live}, so there is nothing to ${w.publish}.`
    );
  }
  const unpublish = await findActive(adapter.module, doc._id, "unpublish");
  if (unpublish && String(unpublish._id) !== String(ignoreId) && unpublish.runAt.getTime() <= runAt.getTime()) {
    throw new ScheduleError(400, `${w.Publish} time must be before the scheduled ${w.unpublish} (${fmtIST(unpublish.runAt)}).`);
  }
  return { expected: { status: snap.status, pendingAt: snap.pendingAt }, withChanges: snap.withChanges, linkedPublishId: null };
}

async function planUnpublish(adapter, doc, runAt) {
  const w = wordsFor(adapter);
  const publish = await findActive(adapter.module, doc._id, "publish");
  if (publish && publish.runAt.getTime() >= runAt.getTime()) {
    throw new ScheduleError(400, `${w.Unpublish} time must be after the scheduled ${w.publish} (${fmtIST(publish.runAt)}).`);
  }
  if (adapter.isPublished(doc)) {
    return { expected: { status: "published", pendingAt: null }, withChanges: false, linkedPublishId: null };
  }
  if (!publish) {
    throw new ScheduleError(400, `This is ${w.aDraft} with no scheduled ${w.publish}, so there is nothing to ${w.unpublish}.`);
  }
  return { expected: { status: "published", pendingAt: null }, withChanges: false, linkedPublishId: publish._id };
}

// Things worth knowing about a schedule (e.g. a sub-destination whose parent is
// still a draft). Shown to the person and written into the history; they never
// block. Sections without such checks return none.
async function warningsFor(adapter, doc, action, runAt) {
  if (typeof adapter.warnings !== "function") return [];
  const activeAt = async (id, act) => (await findActive(adapter.module, id, act))?.runAt || null;
  try {
    return await adapter.warnings(doc, action, runAt, {
      findPublishAt: (id) => activeAt(id, "publish"),
      findUnpublishAt: (id) => activeAt(id, "unpublish"),
    });
  } catch {
    return [];
  }
}

async function insertSchedule(fields) {
  try {
    return (await ScheduledAction.create(fields)).toObject();
  } catch (error) {
    if (error?.code === 11000) {
      throw new ScheduleError(409, `This already has a scheduled ${fields.action}. Reschedule or cancel that one instead.`);
    }
    throw error;
  }
}

// Initial state for a new schedule by this person in this section.
const initialState = (actor, adapter) => (needsApproval(actor, adapter) ? "awaiting_approval" : "pending");
const approvalNote = (state) => (state === "awaiting_approval" ? " Waiting for approval by an admin or an approver." : "");

export async function createSchedule({ module, targetId, action, runAt: runAtRaw, actor, now = new Date() }) {
  requireCanSchedule(actor);
  const adapter = requireAdapter(module);
  if (!EXCLUSIVE_ACTIONS.includes(action)) throw new ScheduleError(400, "Action must be publish or unpublish.");
  if (adapter.canPublish === false) throw new ScheduleError(400, `${adapter.labelPlural || adapter.label} have no draft/published status. Use Save & schedule for content changes.`);
  requireSectionAccess(actor, adapter);
  const w = wordsFor(adapter);
  const id = requireId(targetId);
  const runAt = parseRunAt(runAtRaw, now, action === "publish" ? `${w.Publish} time` : `${w.Unpublish} time`);

  const doc = await adapter.load(id);
  if (!doc) throw new ScheduleError(404, `${adapter.label} not found.`);

  const existing = await findActive(module, id, action);
  if (existing) throw new ScheduleError(409, `This already has a scheduled ${action} (${fmtIST(existing.runAt)}). Reschedule or cancel that one instead.`);

  const plan = action === "publish" ? await planPublish(adapter, doc, runAt) : await planUnpublish(adapter, doc, runAt);
  const state = initialState(actor, adapter);
  const warnings = await warningsFor(adapter, doc, action, runAt);

  const note =
    (action === "publish"
      ? plan.withChanges
        ? `Publish with the waiting changes at ${fmtIST(runAt)}.`
        : `${w.Publish} at ${fmtIST(runAt)}.`
      : `${w.Unpublish} at ${fmtIST(runAt)}.`) +
    approvalNote(state) +
    (warnings.length ? ` Note: ${warnings.join(" ")}` : "");

  const created = await insertSchedule({
    module,
    targetId: id,
    targetTitle: await titleOf(adapter, doc),
    action,
    exclusive: true,
    runAt,
    state,
    active: true,
    ...plan,
    createdBy: stored(actor),
    history: [historyEntry(now, "created", actor, null, state, note)],
  });
  return warnings.length ? { ...created, warnings } : created;
}

// "Save & schedule" from an edit form: schedule the fields this person changed
// (compared with the live item) to be applied at runAt. Several such content
// changes may wait for the same item; they run in time order. Optionally also
// schedule a publish (for a draft) and/or an unpublish.
export async function saveAndSchedule({
  module,
  targetId,
  data,
  runAt: runAtRaw,
  publishToo = false,
  unpublishAt: unpublishRaw,
  actor,
  now = new Date(),
}) {
  requireCanSchedule(actor);
  const adapter = requireAdapter(module);
  if (typeof adapter.diffContent !== "function") throw new ScheduleError(400, "Save & schedule isn't available for this section.");
  requireSectionAccess(actor, adapter);
  const id = requireId(targetId);
  const runAt = parseRunAt(runAtRaw, now, "Time");
  const unpublishAt = unpublishRaw ? parseRunAt(unpublishRaw, now, "Unpublish time") : null;
  if (unpublishAt && unpublishAt.getTime() <= runAt.getTime()) throw new ScheduleError(400, "Unpublish time must be after the time of the changes.");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ScheduleError(400, "Nothing to save.");

  const doc = await adapter.load(id);
  if (!doc) throw new ScheduleError(404, `${adapter.label} not found.`);

  const { changes, baseValues, fields } = adapter.diffContent(doc, data);
  if (!fields.length) throw new ScheduleError(400, "Nothing has changed compared with the live version, so there is nothing to schedule.");
  if (typeof adapter.validateContent === "function") {
    try {
      await adapter.validateContent(id, changes);
    } catch (error) {
      throw new ScheduleError(400, error.message);
    }
  }

  const state = initialState(actor, adapter);
  const update = await insertSchedule({
    module,
    targetId: id,
    targetTitle: adapter.title(doc),
    action: "update",
    exclusive: false,
    runAt,
    state,
    active: true,
    ...(typeof adapter.describe === "function" ? { targetTitle: await adapter.describe(doc) } : {}),
    changes,
    baseValues,
    changedFields: fields,
    createdBy: stored(actor),
    history: [
      historyEntry(now, "created", actor, null, state, `Change ${fields.length} field${fields.length === 1 ? "" : "s"} (${fields.join(", ")}) at ${fmtIST(runAt)}.${approvalNote(state)}`),
    ],
  });

  const result = { update, publish: null, unpublish: null, errors: [] };

  if (adapter.canPublish === false) return result;
  if (publishToo && !adapter.isPublished(doc)) {
    if (adapter.pendingAt?.(doc)) {
      result.errors.push("It has changes waiting for approval, so publishing wasn't scheduled. Approve or reject them, then schedule the publish.");
    } else {
      try {
        // One second after the content change, so the change is applied first.
        result.publish = await createSchedule({ module, targetId: id, action: "publish", runAt: new Date(runAt.getTime() + 1000), actor, now });
      } catch (error) {
        result.errors.push(`Publish wasn't scheduled: ${error.message}`);
      }
    }
  }
  if (unpublishAt) {
    try {
      result.unpublish = await createSchedule({ module, targetId: id, action: "unpublish", runAt: unpublishAt, actor, now });
    } catch (error) {
      result.errors.push(`Unpublish wasn't scheduled: ${error.message}`);
    }
  }
  return result;
}

async function loadActive(id) {
  const schedule = await ScheduledAction.findById(requireId(id, "schedule")).lean();
  if (!schedule) throw new ScheduleError(404, "Schedule not found.");
  if (!schedule.active) throw new ScheduleError(409, `This schedule is already ${schedule.state.replace("_", " ")}.`);
  return schedule;
}

const isCreator = (schedule, actor) => String(schedule.createdBy?.id) === String(actor?.id);

// Cancel: admins any; the creator their own; an approver may reject (cancel)
// a schedule that is awaiting approval in a section they approve.
export async function cancelSchedule({ id, actor, reason = "", now = new Date() }) {
  const schedule = await loadActive(id);
  const adapter = getAdapter(schedule.module);
  const rejecting = schedule.state === "awaiting_approval" && !isCreator(schedule, actor) && canApproveIn(actor, adapter);
  if (!isAdminActor(actor) && !isCreator(schedule, actor) && !rejecting) {
    throw new ScheduleError(403, "You can only change schedules you created.");
  }
  const event = rejecting ? "rejected" : "cancelled";
  const note = `${rejecting ? "Rejected" : "Cancelled"}${reason ? `: ${reason}` : "."}`;
  const updated = await ScheduledAction.findOneAndUpdate(
    { _id: schedule._id, active: true, ...unlocked(now) },
    {
      $set: {
        state: "cancelled",
        active: false,
        cancelledBy: stored(actor),
        reason: reason || (rejecting ? "Rejected by an approver." : "Cancelled by a person."),
        finishedAt: now,
        lockedBy: null,
        lockedUntil: null,
      },
      $push: { history: historyEntry(now, event, actor, schedule.state, "cancelled", note) },
    },
    { new: true }
  ).lean();
  if (!updated) throw new ScheduleError(409, "This schedule is running right now or has just changed. Refresh and try again.");

  // An unpublish that only existed because of this publish has nothing left to
  // take down if the item is still draft, so it is cancelled too.
  if (schedule.action === "publish") {
    const doc = adapter ? await adapter.load(schedule.targetId) : null;
    const dependents = await ScheduledAction.find({ linkedPublishId: schedule._id, active: true }).lean();
    for (const dep of dependents) {
      if (doc && adapter.isPublished(doc)) {
        // findOneAndUpdate (not updateOne) so the audit plugin records it.
        await ScheduledAction.findOneAndUpdate(
          { _id: dep._id, active: true },
          { $set: { linkedPublishId: null }, $push: { history: historyEntry(now, "unlinked", actor, dep.state, dep.state, "The publish before it was cancelled, but the item is live, so this unpublish still stands.") } }
        );
      } else {
        await ScheduledAction.findOneAndUpdate(
          { _id: dep._id, active: true, ...unlocked(now) },
          {
            $set: { state: "cancelled", active: false, cancelledBy: stored(actor), reason: "The scheduled publish it depended on was cancelled.", finishedAt: now },
            $push: { history: historyEntry(now, "cancelled", actor, dep.state, "cancelled", "The scheduled publish it depended on was cancelled, so there is nothing to take down.") },
          }
        );
      }
    }
  }
  return updated;
}

// Approve a schedule that is awaiting approval. If its time has passed (or is
// under 2 minutes away), a new time must be given.
export async function approveSchedule({ id, runAt: runAtRaw, actor, now = new Date() }) {
  const schedule = await loadActive(id);
  const adapter = requireAdapter(schedule.module);
  if (schedule.state !== "awaiting_approval") throw new ScheduleError(409, "This schedule isn't waiting for approval.");
  if (!canApproveIn(actor, adapter)) throw new ScheduleError(403, "You can't approve changes in this section.");

  let runAt = new Date(schedule.runAt);
  if (runAtRaw) runAt = parseRunAt(runAtRaw, now, "Time");
  else if (runAt.getTime() < now.getTime() + MIN_LEAD_MS) {
    throw new ScheduleError(400, "Its time has passed. Pick a new time to approve it.");
  }
  const moved = runAt.getTime() !== new Date(schedule.runAt).getTime();
  const note = `Approved${moved ? `; time changed ${fmtIST(schedule.runAt)} → ${fmtIST(runAt)}` : ""}. Runs at ${fmtIST(runAt)}.`;

  const updated = await ScheduledAction.findOneAndUpdate(
    { _id: schedule._id, active: true, state: "awaiting_approval" },
    {
      $set: { state: "pending", runAt, approvedBy: stored(actor), approvedAt: now, reason: "" },
      $push: { history: historyEntry(now, "approved", actor, "awaiting_approval", "pending", note) },
    },
    { new: true }
  ).lean();
  if (!updated) throw new ScheduleError(409, "This schedule has just changed. Refresh and try again.");
  return updated;
}

// Reschedule (admins any, the creator their own). For a held publish this is
// also how a person confirms what should go live: the item's current state is
// recorded again as what the job expects. A schedule by someone who needs
// approval goes back to awaiting approval when its time changes.
export async function rescheduleSchedule({ id, runAt: runAtRaw, actor, now = new Date() }) {
  const schedule = await loadActive(id);
  if (!isAdminActor(actor) && !isCreator(schedule, actor)) throw new ScheduleError(403, "You can only change schedules you created.");
  const adapter = requireAdapter(schedule.module);
  requireSectionAccess(actor, adapter);
  const w = wordsFor(adapter);
  const runAt = parseRunAt(runAtRaw, now, schedule.action === "publish" ? `${w.Publish} time` : schedule.action === "unpublish" ? `${w.Unpublish} time` : "Time");
  // A scheduled creation has no item yet.
  const doc = schedule.action === "create" ? null : await adapter.load(schedule.targetId);
  if (!doc && schedule.action !== "create") throw new ScheduleError(404, `${adapter.label} not found. It may have been deleted.`);

  // A content update / creation keeps its saved data; only its time moves.
  const plan =
    schedule.action === "publish"
      ? await planPublish(adapter, doc, runAt, schedule._id)
      : schedule.action === "unpublish"
        ? await planUnpublish(adapter, doc, runAt)
        : { expected: schedule.expected, withChanges: false, linkedPublishId: null };

  const state = schedule.state === "awaiting_approval" || needsApproval(actor, adapter) ? "awaiting_approval" : "pending";
  const wasHeld = schedule.state === "held";
  const note = `${wasHeld ? "Confirmed and rescheduled" : "Rescheduled"}: ${fmtIST(schedule.runAt)} → ${fmtIST(runAt)}.${
    schedule.action === "publish" && plan.withChanges ? " Will publish the waiting changes as they are now." : ""
  }${approvalNote(state)}`;

  const updated = await ScheduledAction.findOneAndUpdate(
    { _id: schedule._id, active: true, ...unlocked(now) },
    {
      $set: {
        runAt,
        state,
        targetTitle: await titleOf(adapter, doc),
        expected: plan.expected,
        withChanges: plan.withChanges,
        linkedPublishId: plan.linkedPublishId,
        attempts: 0,
        lastError: "",
        reason: "",
        lockedBy: null,
        lockedUntil: null,
        ...(state === "awaiting_approval" ? { approvedBy: null, approvedAt: null } : {}),
      },
      $push: { history: historyEntry(now, wasHeld ? "confirmed" : "rescheduled", actor, schedule.state, state, note) },
    },
    { new: true }
  ).lean();
  if (!updated) throw new ScheduleError(409, "This schedule is running right now or has just changed. Refresh and try again.");
  return updated;
}

// "Create & schedule" for sections that create the item itself at the chosen
// time (Destinations Meta): the form's values are kept on the schedule and an
// id is reserved for the new item, so badges and history can point at it.
export async function createLater({ module, data, runAt: runAtRaw, actor, now = new Date() }) {
  requireCanSchedule(actor);
  const adapter = requireAdapter(module);
  if (typeof adapter.prepareCreate !== "function") throw new ScheduleError(400, "Scheduled creation isn't available for this section.");
  requireSectionAccess(actor, adapter);
  const runAt = parseRunAt(runAtRaw, now, "Time");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ScheduleError(400, "Nothing to create.");

  let prepared;
  try {
    prepared = await adapter.prepareCreate(data);
  } catch (error) {
    throw new ScheduleError(400, error.message);
  }

  const state = initialState(actor, adapter);
  const fields = Object.keys(data).filter((k) => !["_id", "__v", "createdAt", "updatedAt"].includes(k));
  return insertSchedule({
    module,
    targetId: new mongoose.Types.ObjectId(),
    targetTitle: prepared.title,
    action: "create",
    exclusive: false,
    runAt,
    state,
    active: true,
    changes: Object.fromEntries(fields.map((k) => [k, data[k]])),
    changedFields: fields,
    createdBy: stored(actor),
    history: [historyEntry(now, "created", actor, null, state, `Create “${prepared.title}” at ${fmtIST(runAt)}.${approvalNote(state)}`)],
  });
}

export async function getSchedule(id, actor) {
  const schedule = await ScheduledAction.findOne({ _id: requireId(id, "schedule"), ...visibilityFilter(actor) }).lean();
  if (!schedule) throw new ScheduleError(404, "Schedule not found.");
  return schedule;
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function listSchedules({ state, module, action, targetIds, mine, search, page = 1, limit = 20, actor }) {
  const query = { ...visibilityFilter(actor) };
  if (state === "active") query.active = true;
  else if (SCHEDULE_STATES.includes(state)) query.state = state;
  if (module && allModules().includes(module)) query.module = module;
  if (SCHEDULE_ACTIONS.includes(action)) query.action = action;
  if (targetIds) {
    const ids = String(targetIds)
      .split(",")
      .filter((x) => mongoose.isValidObjectId(x))
      .slice(0, 200)
      .map((x) => new mongoose.Types.ObjectId(x));
    query.targetId = { $in: ids };
  }
  if ((mine === true || mine === "true") && actor?.id) query["createdBy.id"] = asObjectId(actor.id);
  if (search) query.targetTitle = { $regex: escapeRegex(String(search).slice(0, 100)), $options: "i" };

  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);
  const pg = Math.max(parseInt(page, 10) || 1, 1);
  const activeOnly = query.active === true || ACTIVE_STATES.includes(query.state);
  const sort = activeOnly ? { runAt: 1 } : { updatedAt: -1 };

  const [items, total] = await Promise.all([
    ScheduledAction.find(query).sort(sort).skip((pg - 1) * lim).limit(lim).lean(),
    ScheduledAction.countDocuments(query),
  ]);
  return { items, total, page: pg, limit: lim };
}

export async function scheduleCounts(actor) {
  const rows = await ScheduledAction.aggregate([{ $match: visibilityFilter(actor) }, { $group: { _id: "$state", n: { $sum: 1 } } }]);
  const counts = Object.fromEntries(SCHEDULE_STATES.map((s) => [s, 0]));
  for (const r of rows) counts[r._id] = r.n;
  return counts;
}

// What the signed-in person may do, for the admin screens.
export function accessFor(actor) {
  return {
    canSchedule: canSchedule(actor),
    isAdmin: isAdminActor(actor),
    approves: approverModules(actor),
    modules: allModules().map((m) => ({ module: m, label: getAdapter(m).label })),
  };
}
