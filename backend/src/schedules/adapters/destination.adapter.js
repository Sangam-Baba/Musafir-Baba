import { Destination } from "../../models/Destination.js";
import { Package } from "../../models/Package.js";
import mongoose from "mongoose";
import { diffContent } from "../diff.js";

// Copy of validateParent() in controllers/destination.controller.js (the
// existing edit runs it before saving a parent change). Returns an error
// message or null. IF YOU CHANGE validateParent, CHANGE THIS TOO.
const validateParent = async (parentId, selfId) => {
  if (!parentId) return null;
  if (!mongoose.Types.ObjectId.isValid(parentId)) return "Invalid parent destination";
  if (selfId && parentId.toString() === selfId.toString()) return "A destination cannot be its own parent";
  const parent = await Destination.findById(parentId).select("parent").lean();
  if (!parent) return "Parent destination not found";
  if (parent.parent) return "Parent must be a top-level destination";
  if (selfId) {
    const hasChildren = await Destination.exists({ parent: selfId });
    if (hasChildren) return "This destination has sub-destinations, so it cannot become one";
  }
  return null;
};

// Destinations adapter for scheduled publishing.
//
// Nothing in the existing destination code is imported or changed. A
// destination's draft/published switch is just its `status` field, which the
// edit form writes through PATCH /destination/:id; the job writes the same
// field, and only if the destination still has the status it expects (checked
// inside the same update), so a change made a moment earlier always wins.
// Destinations have no approval step.

const fmtIST = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export const destinationAdapter = {
  module: "destination",
  label: "Destination",
  // Audit Log module name, as the global audit plugin uses for Destination.
  auditModuleName: "Destination",
  approvalPermission: null,

  async load(id) {
    return Destination.findById(id).lean();
  },

  title(doc) {
    return doc?.name || "";
  },

  isPublished(doc) {
    return doc?.status === "published";
  },

  pendingAt() {
    return null;
  },

  snapshotForPublish(doc) {
    return { status: doc.status || "draft", pendingAt: null, withChanges: false };
  },

  checkPublish(schedule, doc) {
    if (doc.status === "published") return { cancel: "The destination was published by hand before the scheduled time." };
    if (schedule.expected?.status && doc.status !== schedule.expected.status) {
      return { cancel: "The destination's status was changed by hand before the scheduled time." };
    }
    return { ok: true };
  },

  async publish(schedule) {
    const before = await Destination.findById(schedule.targetId).lean();
    if (!before) return null;
    const after = await Destination.findOneAndUpdate(
      { _id: schedule.targetId, status: schedule.expected?.status || "draft" },
      { status: "published" },
      { new: true, runValidators: true }
    ).lean();
    return after ? { before, after } : null;
  },

  async unpublish(schedule) {
    const before = await Destination.findById(schedule.targetId).lean();
    if (!before) return null;
    const after = await Destination.findOneAndUpdate({ _id: schedule.targetId, status: "published" }, { status: "draft" }, { new: true, runValidators: true }).lean();
    return after ? { before, after } : null;
  },

  // Things worth knowing when scheduling (shown to the person, recorded in the
  // schedule's history). They never block the schedule.
  // `findPublishAt(id)` gives the time of an active scheduled publish, if any.
  async warnings(doc, action, runAt, { findPublishAt, findUnpublishAt } = {}) {
    const out = [];
    if (action === "publish" && doc.parent) {
      const parent = await Destination.findById(doc.parent).select("name status").lean();
      if (parent && parent.status !== "published") {
        const parentAt = findPublishAt ? await findPublishAt(parent._id) : null;
        if (!parentAt) {
          out.push(`Its parent destination “${parent.name}” is a draft, so this sub-destination's page stays hidden until “${parent.name}” is published.`);
        } else if (parentAt.getTime() > runAt.getTime()) {
          out.push(`Its parent destination “${parent.name}” is scheduled to publish later (${fmtIST(parentAt)}); this page stays hidden until then.`);
        }
      }
      if (parent && parent.status === "published" && findUnpublishAt) {
        const parentOff = await findUnpublishAt(parent._id);
        if (parentOff && parentOff.getTime() <= runAt.getTime()) {
          out.push(`Its parent destination “${parent.name}” is scheduled to unpublish earlier (${fmtIST(parentOff)}), so this page will be hidden.`);
        }
      }
    }
    if (action === "unpublish") {
      if (!doc.parent) {
        const children = await Destination.find({ parent: doc._id, status: "published" }).select("name").limit(6).lean();
        if (children.length) {
          const names = children.slice(0, 5).map((c) => c.name).join(", ");
          out.push(`Its live sub-destinations (${names}${children.length > 5 ? ", …" : ""}) will be hidden too while it is a draft.`);
        }
      }
      const livePackages = await Package.countDocuments({ destination: doc._id, status: "published" });
      if (livePackages) out.push(`${livePackages} live package${livePackages === 1 ? " uses" : "s use"} this destination; their destination page will no longer open.`);
    }
    return out;
  },

  // ---- Scheduled content changes ------------------------------------------
  // Status is changed only by publish/unpublish schedules.
  contentSkip: ["status"],

  diffContent(doc, data) {
    return diffContent(Destination, doc, data, this.contentSkip);
  },

  // Checked when a content change is scheduled, and again when it runs.
  async validateContent(targetId, changes) {
    if (changes && "parent" in changes) {
      const error = await validateParent(changes.parent, targetId);
      if (error) throw new Error(error);
    }
  },

  // Writes only the changed fields, the way the edit form's PATCH does.
  async applyContent(schedule) {
    const before = await Destination.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = { ...(schedule.changes || {}) };
    delete update.status;
    await this.validateContent(schedule.targetId, update);
    const after = await Destination.findOneAndUpdate({ _id: schedule.targetId }, update, { new: true, runValidators: true }).lean();
    return after ? { before, after } : null;
  },

  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const update = { ...(changes || {}) };
    delete update.status;
    await this.validateContent(targetId, update);
    return Destination.findOneAndUpdate({ _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update, {
      new: true,
      runValidators: true,
    }).lean();
  },
};
