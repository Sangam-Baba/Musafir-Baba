import mongoose from "mongoose";
import { RidePricingConfig, RIDE_PRICING_CONFIG_KEY } from "../models/RidePricingConfig.js";
import { RideVehicleDetail, FUEL_TYPES, AC_TYPES, TRANSMISSIONS } from "../models/RideVehicleDetail.js";

// Car details for rate-card vehicle types (website price cards only). Reads
// the rate card, never writes it; the quote / booking / app flows don't use
// any of this.

const fail = (res, status, message) => res.status(status).json({ success: false, message });

const savedVehicleTypes = async () => {
  const config = await RidePricingConfig.findOne({ key: RIDE_PRICING_CONFIG_KEY }).select("vehicleTypes").lean();
  return config?.vehicleTypes || [];
};

const text = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const oneOf = (v, list) => (list.includes(v) ? v : "");

// Only these fields, cleaned — never anything else from the request
export function buildDetail(body = {}) {
  const images = (Array.isArray(body.images) ? body.images : [])
    .map((img) => ({ url: text(img?.url, 2000), alt: text(img?.alt, 200) }))
    .filter((img) => /^https?:\/\//i.test(img.url))
    .slice(0, 12);
  const features = (Array.isArray(body.features) ? body.features : String(body.features || "").split(","))
    .map((f) => text(String(f), 60))
    .filter(Boolean)
    .slice(0, 20);
  // empty / missing = not shown (Number("") would be 0)
  const luggage = body.luggage === "" || body.luggage === null || body.luggage === undefined ? NaN : Number(body.luggage);
  return {
    images,
    exampleModels: text(body.exampleModels, 200),
    fuelType: oneOf(body.fuelType, FUEL_TYPES),
    acType: oneOf(body.acType, AC_TYPES),
    transmission: oneOf(body.transmission, TRANSMISSIONS),
    luggage: Number.isFinite(luggage) && luggage >= 0 && luggage <= 50 ? Math.round(luggage) : undefined,
    features,
    description: text(body.description, 1000),
  };
}

// @route GET /api/admin/ride-pricing/vehicle-details   (same access as Ride Pricing)
export const getVehicleDetails = async (req, res) => {
  try {
    const data = await RideVehicleDetail.find().lean();
    res.status(200).json({ success: true, data, options: { fuelTypes: FUEL_TYPES, acTypes: AC_TYPES, transmissions: TRANSMISSIONS } });
  } catch {
    fail(res, 500, "Server Error");
  }
};

// @route PUT /api/admin/ride-pricing/vehicle-details/:vehicleTypeId
// The vehicle type must exist in the saved rate card. No delete route:
// clearing the fields is how details are removed.
export const saveVehicleDetail = async (req, res) => {
  try {
    const { vehicleTypeId } = req.params;
    if (!mongoose.isValidObjectId(vehicleTypeId)) return fail(res, 404, "Vehicle type not found");
    const types = await savedVehicleTypes();
    if (!types.some((t) => String(t._id) === String(vehicleTypeId))) {
      return fail(res, 404, "Vehicle type not found. Save the rate card first, then add its details.");
    }
    const detail = buildDetail(req.body);
    const update = { $set: { vehicleTypeId, ...detail } };
    if (detail.luggage === undefined) {
      delete update.$set.luggage;
      update.$unset = { luggage: "" };
    }
    const data = await RideVehicleDetail.findOneAndUpdate({ vehicleTypeId }, update, {
      new: true,
      upsert: true,
      runValidators: true,
      setDefaultsOnInsert: true,
    }).lean();
    res.status(200).json({ success: true, message: "Vehicle details saved", data });
  } catch (error) {
    if (error?.name === "ValidationError") return fail(res, 400, Object.values(error.errors)[0]?.message || "Invalid details");
    fail(res, 500, "Server Error");
  }
};

// @route GET /api/ride-vehicle-details   (public, website price cards)
// Details of the active rate-card vehicle types keyed by the vehicle name the
// quote returns as `category`. Never fails the page: errors give {}.
export const getPublicVehicleDetails = async (req, res) => {
  res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  try {
    const types = (await savedVehicleTypes()).filter((t) => t.isActive);
    const details = await RideVehicleDetail.find({ vehicleTypeId: { $in: types.map((t) => t._id) } }).lean();
    const byId = new Map(details.map((d) => [String(d.vehicleTypeId), d]));
    const data = {};
    for (const t of types) {
      const d = byId.get(String(t._id));
      if (!d) continue;
      data[t.name] = {
        images: d.images || [],
        exampleModels: d.exampleModels || "",
        fuelType: d.fuelType || "",
        acType: d.acType || "",
        transmission: d.transmission || "",
        ...(typeof d.luggage === "number" ? { luggage: d.luggage } : {}),
        features: d.features || [],
        description: d.description || "",
      };
    }
    res.status(200).json({ success: true, data });
  } catch {
    res.status(200).json({ success: true, data: {} });
  }
};
