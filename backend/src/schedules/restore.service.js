import mongoose from "mongoose";
import { ContentVersion } from "../models/ContentVersion.js";
import { ContentRestore } from "../models/ContentRestore.js";
import { getAdapter } from "./adapters/index.js";
import { ScheduleError, canApproveIn, canSchedule, isAdminActor, stored } from "./schedule.service.js";
import { listVersions, saveVersion } from "./versions.js";

// Saved copies and restoring them.
//
// Restore puts an item's content back the way a saved copy has it. It changes
// content only: never the status (draft/published), the batch list, or any
// changes waiting for approval. Before writing, the current content is saved as
// a copy, so a restore can itself be undone. Each restore is recorded for good
// in ContentRestore, in the Audit Log, and the person must type their sign-in
// email to confirm.

// Who may restore: admins always. Staff need Scheduling, and in sections with
// an approval step (packages) also that section's approve permission — a
// restore goes live at once, so it must not become a way around approval.
export const canRestoreIn = (actor, adapter) =>
  isAdminActor(actor) || (canSchedule(actor) && (!adapter?.approvalPermission || canApproveIn(actor, adapter)));

const asId = (id, what) => {
  if (!id || !mongoose.isValidObjectId(id)) throw new ScheduleError(400, `Invalid ${what}.`);
  return new mongoose.Types.ObjectId(String(id));
};

const adapterFor = (module) => {
  const adapter = getAdapter(module);
  if (!adapter) throw new ScheduleError(400, "Unknown section.");
  return adapter;
};

// The copy's content, without the fields a restore never writes.
// An adapter may list fields a restore never writes (`restoreSkip`).
const restorableDiff = (adapter, live, snapshot) => {
  const diff = adapter.diffContent(live, snapshot || {});
  const skip = adapter.restoreSkip || [];
  if (!skip.length) return diff;
  const fields = diff.fields.filter((f) => !skip.includes(f));
  const pick = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => fields.includes(k)));
  return { ...diff, fields, changes: pick(diff.changes), baseValues: pick(diff.baseValues) };
};

const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

const versionSummary = (v, live, adapter) => ({
  _id: v._id,
  module: v.module,
  targetId: v.targetId,
  targetTitle: v.targetTitle,
  kind: v.kind,
  changedBy: v.changedBy,
  scheduleId: v.scheduleId,
  changedFields: v.changedFields,
  savedAt: v.savedAt,
  // Fields that restoring this copy would change on the live item now.
  restoreFields: live ? restorableDiff(adapter, live, v.snapshot).fields : [],
});

// Saved copies of one item, newest first (at most 10), without the full
// content, plus which fields each would change if restored now.
export async function listVersionSummaries({ module, targetId, actor }) {
  const adapter = adapterFor(module);
  if (!canSchedule(actor)) throw new ScheduleError(403, "You don't have the Scheduling permission.");
  const live = mongoose.isValidObjectId(targetId) ? await adapter.load(targetId) : null;
  const versions = await listVersions(module, targetId);
  return {
    canRestore: canRestoreIn(actor, adapter),
    exists: !!live,
    items: versions.map((v) => versionSummary(v, live, adapter)),
  };
}

// One saved copy, with each field it would change: its value in the copy and
// the live value now.
export async function getVersionDetail({ versionId, actor }) {
  if (!canSchedule(actor)) throw new ScheduleError(403, "You don't have the Scheduling permission.");
  const version = await ContentVersion.findById(asId(versionId, "saved copy")).lean();
  if (!version) throw new ScheduleError(404, "That saved copy no longer exists (only the newest 10 are kept).");
  const adapter = adapterFor(version.module);
  const live = await adapter.load(version.targetId);
  const diff = live ? restorableDiff(adapter, live, version.snapshot) : { fields: [], changes: {}, baseValues: {} };
  return {
    ...versionSummary(version, live, adapter),
    canRestore: canRestoreIn(actor, adapter),
    exists: !!live,
    fields: diff.fields.map((field) => ({ field, copy: plain(diff.changes[field]), live: plain(diff.baseValues[field]) })),
  };
}

export async function listRestores({ module, targetId, actor }) {
  adapterFor(module);
  if (!canSchedule(actor)) throw new ScheduleError(403, "You don't have the Scheduling permission.");
  if (!mongoose.isValidObjectId(targetId)) return [];
  return ContentRestore.find({ module, targetId }).sort({ restoredAt: -1 }).limit(50).lean();
}

/**
 * Put a saved copy back.
 * @param {{ versionId: string, email: string, note?: string, actor: object, meta?: { ipAddress?: string, userAgent?: string }, now?: Date }} args
 *   actor: { id, name, role, permissions, email } — email is the signed-in account's, read from the database.
 * @returns {{ restore, before, after, fields }}
 */
export async function restoreVersion({ versionId, email, note = "", actor, meta = {}, now = new Date() }) {
  const version = await ContentVersion.findById(asId(versionId, "saved copy")).lean();
  if (!version) throw new ScheduleError(404, "That saved copy no longer exists (only the newest 10 are kept).");
  const adapter = adapterFor(version.module);
  if (!adapter.restoreContent) throw new ScheduleError(400, "Restoring isn't available in this section.");
  if (!canRestoreIn(actor, adapter)) {
    throw new ScheduleError(
      403,
      adapter.approvalPermission
        ? `Restoring needs the Scheduling permission and permission to approve ${adapter.label.toLowerCase()} changes.`
        : "You don't have the Scheduling permission."
    );
  }

  const typed = String(email || "").trim().toLowerCase();
  const accountEmail = String(actor?.email || "").trim().toLowerCase();
  if (!typed) throw new ScheduleError(400, "Type your sign-in email to confirm.");
  if (!accountEmail || typed !== accountEmail) throw new ScheduleError(400, "That email doesn't match the account you're signed in with. Nothing was changed.");

  const before = await adapter.load(version.targetId);
  if (!before) throw new ScheduleError(404, `This ${adapter.label.toLowerCase()} has been deleted, so it can't be restored.`);

  const diff = restorableDiff(adapter, before, version.snapshot);
  if (!diff.fields.length) throw new ScheduleError(400, "The live content already matches this saved copy. Nothing was changed.");

  const by = stored(actor);
  const title = adapter.title(before);

  // 1. Save the current content first, so this restore can be undone.
  const backup = await saveVersion({
    module: version.module,
    doc: before,
    kind: "before-restore",
    changedBy: by,
    changedFields: diff.fields,
    title,
    at: now,
  });

  // 2. Write only if nothing changed since it was read.
  let after;
  try {
    after = await adapter.restoreContent({ targetId: version.targetId, changes: diff.changes, expectUpdatedAt: before.updatedAt, before });
  } catch (error) {
    await ContentVersion.deleteOne({ _id: backup._id }).catch(() => {});
    throw new ScheduleError(400, `The saved copy couldn't be restored: ${error.message}. Nothing was changed.`);
  }
  if (!after) {
    await ContentVersion.deleteOne({ _id: backup._id }).catch(() => {});
    throw new ScheduleError(409, `The ${adapter.label.toLowerCase()} was changed by someone just now. Nothing was restored — reopen and try again.`);
  }

  // 3. Permanent record.
  const restore = await ContentRestore.create({
    module: version.module,
    targetId: version.targetId,
    targetTitle: adapter.title(after) || title,
    versionId: version._id,
    versionSavedAt: version.savedAt,
    backupVersionId: backup._id,
    restoredBy: by,
    confirmedEmail: typed,
    changedFields: diff.fields,
    note: String(note || "").slice(0, 300),
    ipAddress: String(meta.ipAddress || "").slice(0, 100),
    userAgent: String(meta.userAgent || "").slice(0, 300),
    restoredAt: now,
  });

  return { restore, before, after, fields: diff.fields, adapter };
}
