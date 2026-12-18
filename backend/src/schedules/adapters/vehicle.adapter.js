import mongoose from "mongoose";
import slugify from "slugify";
import { Vehicle } from "../../models/Vehicle.js";
import { diffContent } from "../diff.js";

// Vehicles (rentals) adapter for scheduled publishing.
//
// Nothing in the existing vehicle code is imported or changed.
//
// Status: draft / published. A vehicle shows on the website only when
// "published" (getVehicleBySlug, getAllPublishedVehicle, filters).
//
// The model's findOneAndUpdate hook rebuilds the slug from the title when an
// update has a title but no slug, and resets canonicalUrl. So:
//  - publish / unpublish change ONLY the status with updateOne (that hook does
//    not run for it): slug and canonical URL stay as they are.
//  - scheduled content changes use findOneAndUpdate and always include the
//    vehicle's slug, exactly like the edit form (it always sends the slug), and
//    run the same "permalink already used at this destination" check as
//    updateVehicle in controllers/vehicle.controller.js (copied below).

// COPY of normaliseSlug / slugTakenAtLocation in controllers/vehicle.controller.js.
const normaliseSlug = (value) => (value ? slugify(String(value), { lower: true, strict: true }) : "");
const slugTakenAtLocation = async ({ slug, location, excludeId }) => {
  if (!slug || !location || !mongoose.isValidObjectId(location)) return false;
  const query = { slug, location };
  if (excludeId) query._id = { $ne: excludeId };
  return Boolean(await Vehicle.exists(query));
};
const DUPLICATE_SLUG_MESSAGE = "Another vehicle at this destination already uses this permalink. Please change the permalink.";

async function setStatus(id, fromStatus, toStatus) {
  const before = await Vehicle.findById(id).lean();
  if (!before) return null;
  const statusFilter = fromStatus === "draft" ? { $in: ["draft", null] } : fromStatus;
  const res = await Vehicle.updateOne({ _id: id, status: statusFilter }, { $set: { status: toStatus } }, { runValidators: true });
  if (!res.matchedCount) return null;
  const after = await Vehicle.findById(id).lean();
  return after ? { before, after } : null;
}

// The update the edit form would send for these changes: never the status,
// always the slug.
const prepare = (changes, live) => {
  const update = { ...(changes || {}) };
  delete update.status;
  if (!("slug" in update) || !update.slug) update.slug = live.slug;
  return update;
};

export const vehicleAdapter = {
  module: "vehicle",
  label: "Vehicle",
  labelPlural: "vehicles",
  auditModuleName: "Vehicle",
  approvalPermission: null,

  async load(id) {
    return Vehicle.findById(id).lean();
  },

  title(doc) {
    return doc?.vehicleName || doc?.title || "";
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
    if (doc.status === "published") return { cancel: "The vehicle was published by hand before the scheduled time." };
    return { ok: true };
  },

  async publish(schedule) {
    return setStatus(schedule.targetId, "draft", "published");
  },

  async unpublish(schedule) {
    return setStatus(schedule.targetId, "published", "draft");
  },

  async warnings() {
    return [];
  },

  // ---- Scheduled content changes ------------------------------------------
  contentSkip: ["status"],

  diffContent(doc, data) {
    return diffContent(Vehicle, doc, data, this.contentSkip);
  },

  // Same check as updateVehicle: only when the slug or the location changes.
  async validateContent(targetId, changes) {
    if (!changes) return;
    const existing = await Vehicle.findById(targetId).select("slug location").lean();
    if (!existing) return;
    // (the update always carries the slug, as the edit form's does)
    const nextSlug = changes.slug ? normaliseSlug(changes.slug) : existing.slug;
    const nextLocation = changes.location || existing.location;
    const changed = nextSlug !== existing.slug || String(nextLocation ?? "") !== String(existing.location ?? "");
    if (changed && (await slugTakenAtLocation({ slug: nextSlug, location: nextLocation, excludeId: targetId }))) {
      throw new Error(DUPLICATE_SLUG_MESSAGE);
    }
  },

  async applyContent(schedule) {
    const before = await Vehicle.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = prepare(schedule.changes, before);
    await this.validateContent(schedule.targetId, update);
    const after = await Vehicle.findOneAndUpdate({ _id: schedule.targetId }, update, { new: true }).lean();
    return after ? { before, after } : null;
  },

  // Writes only if nothing changed since `before` was read.
  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const live = await Vehicle.findById(targetId).lean();
    if (!live) return null;
    const update = prepare(changes, live);
    await this.validateContent(targetId, update);
    return Vehicle.findOneAndUpdate({ _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update, { new: true }).lean();
  },
};
