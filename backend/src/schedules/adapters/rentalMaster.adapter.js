import slugify from "slugify";
import { VehiclePickUpDestination } from "../../models/VehiclePickUpDestination.js";
import { VehicleType } from "../../models/VehicleType.js";
import { RentalSpecialType } from "../../models/RentalSpecialType.js";
import { renameVehiclesOfType } from "../../controllers/vehicleTypeRename.js";
import { diffContent } from "../diff.js";

// Cities (Pickup Points) and Vehicle Types (rentals): scheduled CONTENT changes
// only (owner decision). Their Active / Inactive status doesn't hide anything
// on the website today (/rental/{city} and /rental/{type} open either way), so
// no activate / deactivate schedules are offered.
//
// Nothing in the existing master-data code is changed. Both are saved by the
// generic PATCH /master-data/... handler (findByIdAndUpdate(id, body)), whose
// model hooks rebuild the slug from the NAME whenever an update has a name.
// The edit forms always send the name, so a scheduled change always includes
// it too: the slug and canonical URL then behave exactly as on a manual save.
//
// Vehicle types also go through two existing steps on PATCH: a name used by a
// special type is refused (refuseSpecialTypeName, copied below), and after a
// rename the type's vehicles get the new name (renameVehiclesOfType, called
// as is from controllers/vehicleTypeRename.js).

const toSlug = (value) => slugify(String(value ?? ""), { lower: true, strict: true });

// The update the edit form would send: never the status, always the name.
const prepare = (changes, live) => {
  const update = { ...(changes || {}) };
  delete update.status;
  if (!update.name) update.name = live.name;
  return update;
};

// Same write as the generic master-data PATCH (no extra options).
const write = (Model, filter, update) => Model.findOneAndUpdate(filter, update, { new: true }).lean();

// ---- Cities -----------------------------------------------------------------

export const rentalCityAdapter = {
  module: "rental-city",
  label: "City",
  labelPlural: "cities",
  auditModuleName: "VehiclePickUpDestination",
  approvalPermission: null,
  canPublish: false,

  async load(id) {
    return VehiclePickUpDestination.findById(id).lean();
  },

  title(doc) {
    return doc?.name || "";
  },

  isPublished() {
    return true;
  },

  contentSkip: ["status"],

  diffContent(doc, data) {
    return diffContent(VehiclePickUpDestination, doc, data, this.contentSkip);
  },

  // A new name must not belong to another city (it would fail on save).
  async validateContent(targetId, changes) {
    if (!changes?.name) return;
    const name = String(changes.name).trim();
    const slug = toSlug(name);
    const taken = await VehiclePickUpDestination.exists({ _id: { $ne: targetId }, $or: [{ name }, { slug }] });
    if (taken) throw new Error(`Another city already uses the name “${name}”.`);
  },

  async applyContent(schedule) {
    const before = await VehiclePickUpDestination.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = prepare(schedule.changes, before);
    await this.validateContent(schedule.targetId, update);
    const after = await write(VehiclePickUpDestination, { _id: schedule.targetId }, update);
    return after ? { before, after } : null;
  },

  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const live = await VehiclePickUpDestination.findById(targetId).lean();
    if (!live) return null;
    const update = prepare(changes, live);
    await this.validateContent(targetId, update);
    return write(VehiclePickUpDestination, { _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update);
  },
};

// ---- Vehicle types ------------------------------------------------------------

// After a rename, the type's vehicles follow (as syncVehicleTypeName does).
// Like there, a failure is logged and never fails the type update itself.
async function followRename(before, after) {
  if (!before?.name || !after?.name || before.name === after.name) return;
  try {
    await renameVehiclesOfType(before.name, after.name);
  } catch (error) {
    console.error("[schedules] vehicle type rename sync failed:", error?.message);
  }
}

export const vehicleTypeAdapter = {
  module: "vehicle-type",
  label: "Vehicle type",
  labelPlural: "vehicle types",
  auditModuleName: "VehicleType",
  approvalPermission: null,
  canPublish: false,

  async load(id) {
    return VehicleType.findById(id).lean();
  },

  title(doc) {
    return doc?.name || "";
  },

  isPublished() {
    return true;
  },

  contentSkip: ["status"],

  diffContent(doc, data) {
    return diffContent(VehicleType, doc, data, this.contentSkip);
  },

  // COPY of refuseSpecialTypeName (controllers/rentalSpecial.controller.js),
  // plus "already exists" (the save would fail on the unique name / slug).
  async validateContent(targetId, changes) {
    if (!changes?.name) return;
    const name = String(changes.name).trim();
    const slug = toSlug(name);
    if (slug && (await RentalSpecialType.exists({ slug }))) {
      throw new Error("A special type already uses this name. Please choose another name.");
    }
    const taken = await VehicleType.exists({ _id: { $ne: targetId }, $or: [{ name }, { slug }] });
    if (taken) throw new Error(`Another vehicle type already uses the name “${name}”.`);
  },

  async applyContent(schedule) {
    const before = await VehicleType.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = prepare(schedule.changes, before);
    await this.validateContent(schedule.targetId, update);
    const after = await write(VehicleType, { _id: schedule.targetId }, update);
    if (after) await followRename(before, after);
    return after ? { before, after } : null;
  },

  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const live = await VehicleType.findById(targetId).lean();
    if (!live) return null;
    const update = prepare(changes, live);
    await this.validateContent(targetId, update);
    const after = await write(VehicleType, { _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update);
    if (after) await followRename(live, after);
    return after;
  },
};
