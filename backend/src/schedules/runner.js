import os from "os";
import crypto from "crypto";
import cron from "node-cron";

import { OLD_UNIQUE_INDEX, ScheduledAction } from "../models/ScheduledAction.js";
import { ContentVersion } from "../models/ContentVersion.js";
import { saveVersion } from "./versions.js";
import { getAdapter } from "./adapters/index.js";
import { logSystemAction } from "./audit.js";
import { historyEntry } from "./schedule.service.js";
import { wordsFor } from "./words.js";
import { isSchedulesEnabled, LOCK_MS, MAX_ATTEMPTS, RETRY_STEP_MS } from "./config.js";

// The scheduled-publishing job. Every minute it:
//   1. re-checks every pending/held schedule against the item as it is now
//      (deleted? changed by hand? waiting edit changed?) and cancels, holds or
//      resumes it, recording why;
//   2. claims each schedule whose time has come with ONE atomic update, so it
//      runs exactly once even with several servers, then runs it.
// Nothing here is called by, or calls into, any existing request handler.

const log = (...args) => console.log("[schedules]", ...args);

const fmtIST = (d) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

// Move a schedule to a new state, append history, write the audit log.
// `match` guards the update so two writers can't both move it.
async function transition(schedule, match, { state, reason, note, event, now, extra = {} }) {
  const final = !["pending", "held"].includes(state);
  const updated = await ScheduledAction.findOneAndUpdate(
    { _id: schedule._id, ...match },
    {
      $set: {
        state,
        active: !final,
        ...(reason !== undefined ? { reason } : {}),
        ...(final ? { finishedAt: now, lockedBy: null, lockedUntil: null } : {}),
        ...extra,
      },
      $push: { history: historyEntry(now, event, null, schedule.state, state, note) },
    },
    { new: true }
  ).lean();
  if (updated) {
    log(`${schedule.module} ${schedule.action} ${schedule._id} (${schedule.targetTitle}): ${schedule.state} → ${state}. ${note}`);
    logSystemAction({
      schedule,
      actionType: "OTHER",
      moduleName: "Schedules",
      entityId: schedule._id,
      documentTitle: `${schedule.action} · ${schedule.targetTitle}`,
      description: `Scheduled ${schedule.action} of "${schedule.targetTitle}" ${event}: ${note}`,
      oldValue: { state: schedule.state },
      newValue: { state, reason: reason ?? schedule.reason },
    });
  }
  return updated;
}

const sweepMatch = (s, now) => ({
  active: true,
  state: s.state,
  $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
});

// Is this schedule still valid against the item as it is now?
// Returns { ok } | { cancel } | { hold } | { skip }.
// `forRun` is true only when the schedule's own time has come and it is being
// run; the minute-by-minute sweep never skips anything, so expiry is always
// decided for a publish/unpublish pair together, in runAt order.
async function evaluate(schedule, adapter, doc, now, forRun = false) {
  // A scheduled creation has no item yet; the section checks it can still go ahead.
  if (schedule.action === "create") return adapter.checkCreate(schedule);
  if (!doc) return { cancel: "The item was deleted." };

  // Content updates run in time order whatever else happened to the item
  // (a copy of the content is saved before each one).
  if (schedule.action === "update") return { ok: true };

  if (schedule.action === "publish") return adapter.checkPublish(schedule, doc);

  // unpublish
  if (adapter.isPublished(doc)) return { ok: true };
  if (schedule.linkedPublishId) {
    const linked = await ScheduledAction.findById(schedule.linkedPublishId).lean();
    if (linked && linked.active) {
      // Still waiting for its publish. If our own time has come, the item never
      // went live in its window: skip this and the publish it depended on.
      if (forRun) return { skip: `Its time came before the ${adapter.label.toLowerCase()} went ${wordsFor(adapter).live} (the scheduled ${wordsFor(adapter).publish} before it hadn't run).`, alsoSkip: linked };
      return { ok: true };
    }
  }
  const w = wordsFor(adapter);
  return { cancel: `The ${adapter.label.toLowerCase()} is already ${w.draft} (${w.unpublishedByHand} by hand, or the ${w.publish} before it didn't happen).` };
}

// 1. Re-check every active schedule that isn't currently running.
export async function sweepActive(now = new Date()) {
  const active = await ScheduledAction.find({
    active: true,
    $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
  }).lean();

  for (const schedule of active) {
    try {
      const adapter = getAdapter(schedule.module);
      if (!adapter) continue;
      const doc = await adapter.load(schedule.targetId);
      const verdict = await evaluate(schedule, adapter, doc, now);

      if (verdict.cancel) {
        await transition(schedule, sweepMatch(schedule, now), { state: "cancelled", reason: verdict.cancel, note: verdict.cancel, event: "auto-cancelled", now });
      } else if (verdict.skip) {
        await transition(schedule, sweepMatch(schedule, now), { state: "skipped", reason: verdict.skip, note: verdict.skip, event: "skipped", now });
      } else if (verdict.hold && schedule.state === "pending") {
        await transition(schedule, sweepMatch(schedule, now), { state: "held", reason: verdict.hold, note: verdict.hold, event: "held", now });
      } else if (verdict.ok && schedule.state === "held") {
        const note = "Resumed: the changes that held it were approved or rejected.";
        await transition(schedule, sweepMatch(schedule, now), { state: "pending", reason: "", note, event: "resumed", now });
      }
    } catch (error) {
      log(`sweep failed for ${schedule._id}:`, error.message);
    }
  }
}

// Claim one due schedule. The single findOneAndUpdate is the lock: only one
// server can win it.
async function claimNext(now, workerId) {
  return ScheduledAction.findOneAndUpdate(
    {
      state: "pending",
      active: true,
      runAt: { $lte: now },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
    },
    { $set: { lockedBy: workerId, lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
    // Time order; same time → the one created first (a content change made
    // with "Save & schedule" runs before its publish).
    { sort: { runAt: 1, createdAt: 1, _id: 1 }, new: true }
  ).lean();
}

const mine = (workerId) => ({ lockedBy: workerId, active: true });

async function execute(schedule, workerId, now) {
  const adapter = getAdapter(schedule.module);
  if (!adapter) {
    return transition(schedule, mine(workerId), { state: "failed", reason: "Unknown module.", note: "Unknown module.", event: "failed", now });
  }

  // A run that crashed mid-way leaves its lock to expire and is claimed again;
  // after too many tries it is given up.
  if (schedule.attempts > MAX_ATTEMPTS) {
    const why = `Gave up after ${MAX_ATTEMPTS} attempts.${schedule.lastError ? ` Last error: ${schedule.lastError}` : ""}`;
    return transition(schedule, mine(workerId), { state: "failed", reason: why, note: why, event: "failed", now });
  }

  // Expiry: an overdue publish whose unpublish time has also passed would put
  // an expired offer live. Skip both.
  const w = wordsFor(adapter);
  if (schedule.action === "publish") {
    const unpublish = await ScheduledAction.findOne({ module: schedule.module, targetId: schedule.targetId, action: "unpublish", active: true }).lean();
    if (unpublish && unpublish.runAt.getTime() <= now.getTime()) {
      const why = `Not ${w.published}: its ${w.unpublish} time (${fmtIST(unpublish.runAt)}) had already passed when it came to run.`;
      await transition(schedule, mine(workerId), { state: "skipped", reason: why, note: why, event: "skipped", now });
      const why2 = `Skipped: the ${w.publish} before it was skipped because both times had passed.`;
      await transition(unpublish, { active: true }, { state: "skipped", reason: why2, note: why2, event: "skipped", now });
      return null;
    }
  }

  const doc = await adapter.load(schedule.targetId);
  const verdict = await evaluate(schedule, adapter, doc, now, true);
  if (verdict.cancel) return transition(schedule, mine(workerId), { state: "cancelled", reason: verdict.cancel, note: verdict.cancel, event: "auto-cancelled", now });
  if (verdict.skip) {
    await transition(schedule, mine(workerId), { state: "skipped", reason: verdict.skip, note: verdict.skip, event: "skipped", now });
    if (verdict.alsoSkip) {
      const why = `Not ${w.published}: the ${w.unpublish} after it (${fmtIST(schedule.runAt)}) came first, so the offer window had passed.`;
      await transition(verdict.alsoSkip, { active: true }, { state: "skipped", reason: why, note: why, event: "skipped", now });
    }
    return null;
  }
  if (verdict.hold) {
    return transition(schedule, mine(workerId), { state: "held", reason: verdict.hold, note: verdict.hold, event: "held", now, extra: { lockedBy: null, lockedUntil: null } });
  }

  if (schedule.action === "update") return executeUpdate(schedule, adapter, doc, workerId, now);
  if (schedule.action === "create") return executeCreate(schedule, adapter, workerId, now);

  const result = schedule.action === "publish" ? await adapter.publish(schedule) : await adapter.unpublish(schedule);

  if (!result) {
    // The item changed between the check and the write. Let the next sweep
    // decide what that means; release the lock without counting the attempt.
    await ScheduledAction.updateOne({ _id: schedule._id, lockedBy: workerId }, { $set: { lockedBy: null, lockedUntil: null }, $inc: { attempts: -1 } });
    log(`${schedule._id}: item changed during the run; will re-check next minute.`);
    return null;
  }

  const verb = schedule.action === "publish" ? (schedule.withChanges ? `${w.Published} with the waiting changes` : w.Published) : w.Unpublished;
  const lateBy = now.getTime() - new Date(schedule.runAt).getTime();
  const late = lateBy > 5 * 60 * 1000 ? ` Ran ${Math.round(lateBy / 60000)} min after the scheduled time (${fmtIST(schedule.runAt)}).` : "";
  // Anything worth knowing now that it ran (e.g. a sub-destination whose parent
  // is still a draft). Never affects the result.
  let runWarnings = [];
  if (typeof adapter.warnings === "function") {
    try {
      runWarnings = await adapter.warnings(result.after, schedule.action, now);
    } catch {
      runWarnings = [];
    }
  }
  const note = `${verb}.${late}${runWarnings.length ? ` Note: ${runWarnings.join(" ")}` : ""}`;

  // The change itself, on the package's own Audit Log trail.
  logSystemAction({
    schedule,
    actionType: "STATUS_CHANGE",
    moduleName: adapter.auditModuleName,
    entityId: schedule.targetId,
    documentTitle: adapter.title(result.after),
    description: `${verb} by schedule (scheduled by ${schedule.createdBy?.name || "unknown"} for ${fmtIST(schedule.runAt)}).`,
    oldValue: result.before,
    newValue: result.after,
  });

  return transition(schedule, mine(workerId), {
    state: "done",
    reason: "",
    note,
    event: schedule.action === "publish" ? "published" : "unpublished",
    now,
    extra: { executedAt: now, lastError: "" },
  });
}

// A scheduled content change: save a full copy of the item as it is now, then
// write only the changed fields. If the write fails, the copy is removed again
// so retries don't fill the history with duplicates.
async function executeUpdate(schedule, adapter, doc, workerId, now) {
  const version = await saveVersion({
    module: schedule.module,
    doc,
    kind: "before-scheduled-change",
    changedBy: schedule.createdBy,
    scheduleId: schedule._id,
    changedFields: schedule.changedFields || [],
    title: adapter.title(doc),
    at: now,
  });
  let result;
  try {
    result = await adapter.applyContent(schedule);
  } catch (error) {
    await ContentVersion.deleteOne({ _id: version._id }).catch(() => {});
    throw error;
  }
  if (!result) {
    await ContentVersion.deleteOne({ _id: version._id }).catch(() => {});
    return transition(schedule, mine(workerId), { state: "cancelled", reason: "The item was deleted.", note: "The item was deleted.", event: "auto-cancelled", now });
  }

  const fields = (schedule.changedFields || []).join(", ");
  const pending = result.after?.pendingUpdates?.updatedBy;
  const lateBy = now.getTime() - new Date(schedule.runAt).getTime();
  const late = lateBy > 5 * 60 * 1000 ? ` Ran ${Math.round(lateBy / 60000)} min after the scheduled time (${fmtIST(schedule.runAt)}).` : "";
  const note =
    `Applied changes to: ${fields}. A copy of the previous content was saved.${late}` +
    (pending ? ` Note: changes from ${pending} are still waiting for approval; approving them later may overwrite some of these fields.` : "");

  logSystemAction({
    schedule,
    actionType: "UPDATE",
    moduleName: adapter.auditModuleName,
    entityId: schedule.targetId,
    documentTitle: adapter.title(result.after),
    description: `Scheduled content change applied (${fields}), scheduled by ${schedule.createdBy?.name || "unknown"} for ${fmtIST(schedule.runAt)}.`,
    oldValue: result.before,
    newValue: result.after,
  });

  return transition(schedule, mine(workerId), {
    state: "done",
    reason: "",
    note,
    event: "updated",
    now,
    extra: { executedAt: now, lastError: "" },
  });
}

// A scheduled creation: make the item with the reserved id, as the section's
// Create form would.
async function executeCreate(schedule, adapter, workerId, now) {
  const created = await adapter.create(schedule);
  const lateBy = now.getTime() - new Date(schedule.runAt).getTime();
  const late = lateBy > 5 * 60 * 1000 ? ` Ran ${Math.round(lateBy / 60000)} min after the scheduled time (${fmtIST(schedule.runAt)}).` : "";

  logSystemAction({
    schedule,
    actionType: "CREATE",
    moduleName: adapter.auditModuleName,
    entityId: schedule.targetId,
    documentTitle: adapter.title(created) || schedule.targetTitle,
    description: `Created by schedule: ${schedule.targetTitle} (scheduled by ${schedule.createdBy?.name || "unknown"} for ${fmtIST(schedule.runAt)}).`,
    newValue: created,
  });

  return transition(schedule, mine(workerId), {
    state: "done",
    reason: "",
    note: `Created.${late}`,
    event: "item-created",
    now,
    extra: { executedAt: now, lastError: "" },
  });
}

// 2. Run everything that is due.
export async function runDue(now = new Date(), workerId = "test", maxPerTick = 50) {
  for (let i = 0; i < maxPerTick; i += 1) {
    const schedule = await claimNext(now, workerId);
    if (!schedule) return;
    try {
      await execute(schedule, workerId, now);
    } catch (error) {
      const message = String(error?.message || error).slice(0, 500);
      log(`${schedule._id}: attempt ${schedule.attempts} failed:`, message);
      if (schedule.attempts >= MAX_ATTEMPTS) {
        const why = `Gave up after ${schedule.attempts} attempts. Last error: ${message}`;
        await transition(schedule, mine(workerId), { state: "failed", reason: why, note: why, event: "failed", now, extra: { lastError: message } });
      } else {
        // Retry later: release the lock but keep it "locked" until the backoff ends.
        await ScheduledAction.updateOne(
          { _id: schedule._id, lockedBy: workerId },
          {
            $set: { lockedBy: null, lockedUntil: new Date(now.getTime() + schedule.attempts * RETRY_STEP_MS), lastError: message },
            $push: { history: historyEntry(now, "attempt-failed", null, "pending", "pending", `Attempt ${schedule.attempts} of ${MAX_ATTEMPTS} failed: ${message}. Will retry.`) },
          }
        );
        logSystemAction({
          schedule,
          actionType: "OTHER",
          moduleName: "Schedules",
          entityId: schedule._id,
          documentTitle: `${schedule.action} · ${schedule.targetTitle}`,
          description: `Scheduled ${schedule.action} of "${schedule.targetTitle}" attempt ${schedule.attempts} failed: ${message}`,
        });
      }
    }
  }
}

export async function runScheduleTick({ now = new Date(), workerId = "test" } = {}) {
  await sweepActive(now);
  await runDue(now, workerId);
}

let started = false;
export function startScheduledPublishingCron() {
  if (!isSchedulesEnabled()) {
    log("scheduled publishing is OFF (set SCHEDULES_ENABLED=true to turn it on).");
    return;
  }
  if (started) return;
  started = true;
  // An earlier version of the "one active publish/unpublish" index also
  // blocked several content updates for one item. Remove it if present
  // (scheduling's own collection only).
  ScheduledAction.collection.dropIndex(OLD_UNIQUE_INDEX).catch(() => {});
  const workerId = `${os.hostname()}:${process.pid}:${crypto.randomUUID().slice(0, 8)}`;
  let running = false;
  cron.schedule("* * * * *", async () => {
    if (running) return; // never overlap two ticks on one server
    running = true;
    try {
      await runScheduleTick({ now: new Date(), workerId });
    } catch (error) {
      log("tick failed:", error.message);
    } finally {
      running = false;
    }
  });
  log(`scheduled publishing is ON (worker ${workerId}).`);
}
