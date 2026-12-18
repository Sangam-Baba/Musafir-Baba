import mongoose from "mongoose";
import { RentalCityPage } from "../../models/RentalCityPage.js";
import { VehiclePickUpDestination } from "../../models/VehiclePickUpDestination.js";
import { VehicleType } from "../../models/VehicleType.js";
import { diffContent } from "../diff.js";

// City + Type Pages (rentals) adapter for scheduled publishing.
//
// Nothing in the existing city-page code is imported or changed. A page is
// Active or Inactive (`status`). /rental/{city}/{type} uses the page only when
// it is "active" (getRentalCityPageForPair); otherwise that URL still opens,
// with an automatic heading and title. "Publish" = Activate,
// "Unpublish" = Deactivate.
//
// Scheduled content changes write what updateRentalCityPage in
// controllers/rentalCityPage.controller.js writes, after the same checks
// (pickFields / validatePair / one page per city + type are COPIED below).
// IF YOU CHANGE THOSE, CHANGE THIS TOO.

const PAIR_TAKEN_MESSAGE = "A city + type page for this city and vehicle type already exists. Edit that one instead.";

const EDITABLE = ["location", "vehicleType", "title", "bannerImage", "content", "metaTitle", "metaDescription", "keywords", "faqs", "status"];
const pickFields = (body = {}) => {
  const fields = {};
  for (const key of EDITABLE) if (body[key] !== undefined) fields[key] = body[key];
  return fields;
};

const validatePair = async (location, vehicleType) => {
  if (!mongoose.isValidObjectId(location)) return "Please select a city";
  if (!mongoose.isValidObjectId(vehicleType)) return "Please select a vehicle type";
  const [loc, type] = await Promise.all([VehiclePickUpDestination.exists({ _id: location }), VehicleType.exists({ _id: vehicleType })]);
  if (!loc) return "Destination not found";
  if (!type) return "Vehicle type not found";
  return null;
};

const isActive = (doc) => doc?.status === "active";

async function setStatus(id, toActive) {
  const before = await RentalCityPage.findById(id).lean();
  if (!before) return null;
  const filter = toActive ? { _id: id, status: { $ne: "active" } } : { _id: id, status: "active" };
  const res = await RentalCityPage.updateOne(filter, { $set: { status: toActive ? "active" : "inactive" } }, { runValidators: true });
  if (!res.matchedCount) return null;
  const after = await RentalCityPage.findById(id).lean();
  return after ? { before, after } : null;
}

const prepare = (changes) => {
  const fields = pickFields(changes);
  delete fields.status;
  return fields;
};

export const rentalCityPageAdapter = {
  module: "rental-city-page",
  label: "City + type page",
  labelPlural: "city + type pages",
  auditModuleName: "RentalCityPage",
  approvalPermission: null,
  words: {
    Publish: "Activate",
    publish: "activate",
    Unpublish: "Deactivate",
    unpublish: "deactivate",
    Published: "Activated",
    published: "activated",
    Unpublished: "Deactivated (the page shows its automatic heading)",
    unpublishedByHand: "deactivated",
    live: "active",
    aDraft: "inactive",
    draft: "inactive",
  },

  async load(id) {
    return RentalCityPage.findById(id).lean();
  },

  title(doc) {
    return doc?.title || "City + type page";
  },

  // "Delhi · Traveller" (the page's own heading is often empty).
  async describe(doc) {
    const [loc, type] = await Promise.all([
      mongoose.isValidObjectId(doc?.location) ? VehiclePickUpDestination.findById(doc.location).select("name").lean() : null,
      mongoose.isValidObjectId(doc?.vehicleType) ? VehicleType.findById(doc.vehicleType).select("name").lean() : null,
    ]);
    const pair = [loc?.name, type?.name].filter(Boolean).join(" · ");
    return pair || this.title(doc);
  },

  isPublished(doc) {
    return isActive(doc);
  },

  pendingAt() {
    return null;
  },

  snapshotForPublish(doc) {
    return { status: isActive(doc) ? "active" : "inactive", pendingAt: null, withChanges: false };
  },

  checkPublish(schedule, doc) {
    if (isActive(doc)) return { cancel: "The page was activated by hand before the scheduled time." };
    return { ok: true };
  },

  async publish(schedule) {
    return setStatus(schedule.targetId, true);
  },

  async unpublish(schedule) {
    return setStatus(schedule.targetId, false);
  },

  // Never blocking.
  async warnings(doc, action) {
    if (action !== "unpublish") return [];
    return ["Its URL keeps opening, with an automatic heading and title instead of this page's content."];
  },

  // ---- Scheduled content changes ------------------------------------------
  contentSkip: ["status"],

  diffContent(doc, data) {
    return diffContent(RentalCityPage, doc, pickFields(data), this.contentSkip);
  },

  // Same checks as updateRentalCityPage.
  async validateContent(targetId, changes) {
    if (!changes || !("location" in changes || "vehicleType" in changes)) return;
    const existing = await RentalCityPage.findById(targetId).select("location vehicleType").lean();
    if (!existing) return;
    const location = changes.location ?? existing.location;
    const vehicleType = changes.vehicleType ?? existing.vehicleType;
    const invalid = await validatePair(location, vehicleType);
    if (invalid) throw new Error(invalid);
    if (await RentalCityPage.exists({ _id: { $ne: targetId }, location, vehicleType })) throw new Error(PAIR_TAKEN_MESSAGE);
  },

  async applyContent(schedule) {
    const before = await RentalCityPage.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = prepare(schedule.changes);
    await this.validateContent(schedule.targetId, update);
    const after = await RentalCityPage.findOneAndUpdate({ _id: schedule.targetId }, update, { new: true, runValidators: true }).lean();
    return after ? { before, after } : null;
  },

  // Writes only if nothing changed since it was read.
  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const update = prepare(changes);
    await this.validateContent(targetId, update);
    return RentalCityPage.findOneAndUpdate({ _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update, {
      new: true,
      runValidators: true,
    }).lean();
  },
};
