import { Package } from "../../models/Package.js";
import { Author } from "../../models/Authors.js";
import { diffContent } from "../diff.js";

// Packages adapter for scheduled publishing.
//
// Nothing in the existing package code is imported or changed. The publish
// steps below are a deliberate COPY of approvePackageUpdates({ publish: true })
// in controllers/package.controller.js, so that file did not have to be
// touched. tests/schedules/package.parity.test.js checks the two give the same
// result. IF YOU CHANGE approvePackageUpdates, CHANGE publish() HERE TOO.

// Copy of withoutBatch() in package.controller.js: a package's batch list is
// owned by the batch routes, so approvals never write it.
const withoutBatch = (data = {}) => {
  const { batch, ...rest } = data;
  return rest;
};

const sameTime = (a, b) => (a ? new Date(a).getTime() : null) === (b ? new Date(b).getTime() : null);

export const packageAdapter = {
  module: "package",
  label: "Package",
  // Audit Log module name, same as the global audit plugin uses for Package.
  auditModuleName: "Package",
  // Packages have an approval step: schedules made by staff without "Approve
  // package changes" wait for an admin or an approver before they can run.
  approvalPermission: "holidays-approve",

  async load(id) {
    return Package.findById(id).lean();
  },

  title(doc) {
    return doc?.title || "";
  },

  isPublished(doc) {
    return doc?.status === "published";
  },

  pendingAt(doc) {
    return doc?.pendingUpdates?.updatedAt ? new Date(doc.pendingUpdates.updatedAt) : null;
  },

  // What a new publish schedule would record about the package right now.
  snapshotForPublish(doc) {
    const pendingAt = this.pendingAt(doc);
    return { status: doc.status, pendingAt, withChanges: !!pendingAt };
  },

  // Is a pending/held publish still safe to run as scheduled?
  // Returns { ok: true } | { cancel: reason } | { hold: reason }.
  checkPublish(schedule, doc) {
    const expectedPendingAt = schedule.expected?.pendingAt || null;
    const livePendingAt = this.pendingAt(doc);

    if (!expectedPendingAt) {
      if (doc.status === "published") return { cancel: "The package was published by hand before the scheduled time." };
      if (livePendingAt) {
        return { hold: "Changes were sent for approval after this was scheduled. Reschedule to confirm they should go live, or cancel." };
      }
      return { ok: true };
    }

    if (!livePendingAt) {
      return { cancel: "The waiting changes were approved, rejected, or replaced by a direct admin edit before the scheduled time." };
    }
    if (!sameTime(livePendingAt, expectedPendingAt)) {
      return { hold: "The waiting changes were edited after this was scheduled. Reschedule to confirm the new version, or cancel." };
    }
    if (schedule.expected?.status && doc.status !== schedule.expected.status) {
      return { cancel: "The package's status was changed by hand before the scheduled time." };
    }
    return { ok: true };
  },

  // Publish exactly as "Approve & Publish" does. The write only happens if the
  // package still matches what was scheduled (checked inside the same update),
  // so a change made a moment earlier wins and this changes nothing.
  // Returns { before, after } or null when the package no longer matches.
  async publish(schedule) {
    const before = await Package.findById(schedule.targetId).lean();
    if (!before) return null;

    // --- copy of approvePackageUpdates (publish: true) ---
    let updateData = {};
    if (before.pendingUpdates && before.pendingUpdates.data) {
      updateData = withoutBatch(before.pendingUpdates.data);
      if (!updateData.author || updateData.author === "") {
        const defaultAuthor = await Author.findOne({ name: /Abhishek Rai/i });
        updateData.author = defaultAuthor ? defaultAuthor._id : null;
      }
    }
    updateData.status = "published";
    // --- end copy ---

    const expectedPendingAt = schedule.expected?.pendingAt || null;
    const filter = {
      _id: schedule.targetId,
      status: schedule.expected?.status || "draft",
      ...(expectedPendingAt ? { "pendingUpdates.updatedAt": new Date(expectedPendingAt) } : { pendingUpdates: null }),
    };

    const after = await Package.findOneAndUpdate(
      filter,
      { ...updateData, pendingUpdates: null },
      { new: true, runValidators: true }
    ).lean();
    return after ? { before, after } : null;
  },

  // Unpublish: status only. Any waiting staff edit stays in the approval queue.
  async unpublish(schedule) {
    const before = await Package.findById(schedule.targetId).lean();
    if (!before) return null;
    const after = await Package.findOneAndUpdate(
      { _id: schedule.targetId, status: "published" },
      { status: "draft" },
      { new: true, runValidators: true }
    ).lean();
    return after ? { before, after } : null;
  },

  // ---- Scheduled content changes ------------------------------------------
  // Fields a scheduled content change never writes: the batch list is owned by
  // the batch routes, the waiting-for-approval slot belongs to the approval
  // flow, and status is changed only by publish/unpublish schedules.
  contentSkip: ["batch", "pendingUpdates", "status"],

  diffContent(doc, data) {
    return diffContent(Package, doc, data, this.contentSkip);
  },

  // Apply a scheduled content change: write ONLY the changed fields, the way an
  // admin's direct edit writes them (author "" means none). The waiting-for-
  // approval slot is left alone so nobody's waiting work is lost.
  async applyContent(schedule) {
    const before = await Package.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = { ...withoutBatch(schedule.changes || {}) };
    delete update.pendingUpdates;
    delete update.status;
    if (update.author === "") update.author = null;
    const after = await Package.findOneAndUpdate({ _id: schedule.targetId }, update, { new: true, runValidators: true }).lean();
    return after ? { before, after } : null;
  },

  // Restore a saved copy: write the fields that differ from the copy, the same
  // way applyContent does. Only if the package hasn't changed since it was read
  // (same updatedAt), so an edit made a moment earlier is never overwritten.
  // Returns the updated package, or null if it changed in the meantime.
  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const update = { ...withoutBatch(changes || {}) };
    delete update.pendingUpdates;
    delete update.status;
    if (update.author === "") update.author = null;
    const filter = { _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) };
    return Package.findOneAndUpdate(filter, update, { new: true, runValidators: true }).lean();
  },
};
