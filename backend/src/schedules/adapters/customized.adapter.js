import { CustomizedTourPackage } from "../../models/CustomizedTourPackage.js";
import { Author } from "../../models/Authors.js";
import { diffContent } from "../diff.js";

// Customized Packages adapter for scheduled publishing.
//
// Nothing in the existing customized-package code is imported or changed.
// The publish steps for waiting changes are a deliberate COPY of
// approveCustomizedTourUpdates in controllers/customizedTourPackage.controller.js,
// so that file did not have to be touched. tests/schedules/customized.parity.test.js
// checks the two give the same result. IF YOU CHANGE
// approveCustomizedTourUpdates, CHANGE publish() HERE TOO.
//
// Scheduling follows the same rules as packages (owner decision): schedules by
// staff without "Approve package changes" wait for approval.

const sameTime = (a, b) => (a ? new Date(a).getTime() : null) === (b ? new Date(b).getTime() : null);

// The model's findOneAndUpdate hook reads the matching document first and
// fails if none matches. A conditional write whose condition no longer holds
// therefore throws instead of returning null; this turns that case back into
// "changed in the meantime" (null) and lets every other error through.
async function conditionalUpdate(filter, update) {
  try {
    return await CustomizedTourPackage.findOneAndUpdate(filter, update, { new: true, runValidators: true }).lean();
  } catch (error) {
    if (!(await CustomizedTourPackage.exists(filter))) return null;
    throw error;
  }
}

export const customizedAdapter = {
  module: "customized",
  label: "Customized package",
  labelPlural: "customized packages",
  auditModuleName: "CustomizedTourPackage",
  approvalPermission: "holidays-approve",

  async load(id) {
    return CustomizedTourPackage.findById(id).lean();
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

  snapshotForPublish(doc) {
    const pendingAt = this.pendingAt(doc);
    return { status: doc.status || "draft", pendingAt, withChanges: !!pendingAt };
  },

  // Same rules as packages.
  checkPublish(schedule, doc) {
    const expectedPendingAt = schedule.expected?.pendingAt || null;
    const livePendingAt = this.pendingAt(doc);

    if (!expectedPendingAt) {
      if (doc.status === "published") return { cancel: "The customized package was published by hand before the scheduled time." };
      if (livePendingAt) {
        return { hold: "Changes were sent for approval after this was scheduled. Reschedule to confirm they should go live, or cancel." };
      }
      return { ok: true };
    }
    if (!livePendingAt) {
      return { cancel: "The waiting changes were approved, rejected, or replaced before the scheduled time." };
    }
    if (!sameTime(livePendingAt, expectedPendingAt)) {
      return { hold: "The waiting changes were edited after this was scheduled. Reschedule to confirm the new version, or cancel." };
    }
    if (schedule.expected?.status && doc.status !== schedule.expected.status) {
      return { cancel: "The customized package's status was changed by hand before the scheduled time." };
    }
    return { ok: true };
  },

  // With waiting changes: exactly what "Approve" does. Without: status only,
  // as choosing Published on the edit form of a draft does.
  async publish(schedule) {
    const before = await CustomizedTourPackage.findById(schedule.targetId).lean();
    if (!before) return null;

    let updateData = { status: "published" };
    // --- copy of approveCustomizedTourUpdates ---
    if (before.pendingUpdates && before.pendingUpdates.data) {
      updateData = { ...before.pendingUpdates.data, status: "published" };
      if (!updateData.author || updateData.author === "") {
        const defaultAuthor = await Author.findOne({ name: /Abhishek Rai/i });
        updateData.author = defaultAuthor ? defaultAuthor._id : null;
      }
    }
    updateData.pendingUpdates = null;
    // --- end copy ---

    const expectedPendingAt = schedule.expected?.pendingAt || null;
    const filter = {
      _id: schedule.targetId,
      status: schedule.expected?.status || "draft",
      ...(expectedPendingAt ? { "pendingUpdates.updatedAt": new Date(expectedPendingAt) } : { pendingUpdates: null }),
    };
    const after = await conditionalUpdate(filter, updateData);
    return after ? { before, after } : null;
  },

  // Status only; waiting changes stay in the approval queue.
  async unpublish(schedule) {
    const before = await CustomizedTourPackage.findById(schedule.targetId).lean();
    if (!before) return null;
    const after = await conditionalUpdate({ _id: schedule.targetId, status: "published" }, { status: "draft" });
    return after ? { before, after } : null;
  },

  // Never blocking. Most website pages show customized packages whether draft
  // or published (existing behaviour, not changed here), so say so.
  async warnings(doc, action) {
    if (action !== "unpublish") return [];
    return [
      "Customized packages stay on most website pages even as drafts (that's how they work today); unpublishing mainly changes the status and hides it from sub-destination pages.",
    ];
  },

  // ---- Scheduled content changes (same as packages) ----------------------
  contentSkip: ["pendingUpdates", "status"],

  diffContent(doc, data) {
    return diffContent(CustomizedTourPackage, doc, data, this.contentSkip);
  },

  async applyContent(schedule) {
    const before = await CustomizedTourPackage.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = { ...(schedule.changes || {}) };
    delete update.pendingUpdates;
    delete update.status;
    if (update.author === "") update.author = null;
    const after = await conditionalUpdate({ _id: schedule.targetId }, update);
    return after ? { before, after } : null;
  },

  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const update = { ...(changes || {}) };
    delete update.pendingUpdates;
    delete update.status;
    if (update.author === "") update.author = null;
    return conditionalUpdate({ _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update);
  },
};
