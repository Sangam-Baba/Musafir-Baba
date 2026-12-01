import mongoose from "mongoose";
import slugify from "slugify";
import { VehicleType } from "../models/VehicleType.js";
import { Vehicle } from "../models/Vehicle.js";
import "../models/VehiclePickUpDestination.js";

// Vehicles keep their type as a copy of the type's name (vehicle.vehicleType),
// which also builds their URL /rental/{city}/{type}/{slug}. Renaming a type in
// Master Data used to leave its vehicles on the old name (old URL, and the
// type no longer shown in their edit form).
//
// Runs before the existing PATCH /master-data/type/:id handler (unchanged):
// when the name changes and that update succeeds (200), the vehicles of the
// old name get the new one before the response is sent. Their old URLs keep
// working: the vehicle page redirects any other path to the current one.
// Anything unexpected is logged and never fails the type update itself.

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const toSlug = (v) => slugify(String(v ?? ""), { lower: true, strict: true });

export async function renameVehiclesOfType(oldName, newName) {
  const vehicles = await Vehicle.find({ vehicleType: new RegExp(`^${escapeRegex(oldName)}$`, "i") })
    .select("_id slug location")
    .populate("location", "slug")
    .lean();
  if (!vehicles.length) return 0;
  const type = toSlug(newName) || "other";
  await Vehicle.bulkWrite(
    vehicles.map((v) => ({
      updateOne: {
        filter: { _id: v._id },
        // canonicalUrl: same value the Vehicle model builds on every save
        update: { $set: { vehicleType: newName, canonicalUrl: `/rental/${v.location?.slug || "any"}/${type}/${v.slug}` } },
      },
    })),
  );
  return vehicles.length;
}

export const syncVehicleTypeName = async (req, res, next) => {
  try {
    const newName = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (newName && mongoose.isValidObjectId(req.params.id)) {
      const old = await VehicleType.findById(req.params.id).select("name").lean();
      if (old?.name && old.name !== newName) {
        const send = res.json.bind(res);
        res.json = (body) => {
          if (res.statusCode !== 200 || !body?.success) return send(body);
          renameVehiclesOfType(old.name, body?.data?.name || newName)
            .catch((error) => console.error("Vehicle type rename sync failed:", error?.message))
            .finally(() => send(body));
          return res;
        };
      }
    }
  } catch (error) {
    console.error("Vehicle type rename check failed:", error?.message);
  }
  return next();
};
