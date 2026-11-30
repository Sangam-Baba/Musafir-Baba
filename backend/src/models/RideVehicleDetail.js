import mongoose from "mongoose";

// Display details of one rate-card vehicle type (photos, fuel, AC, ...), shown
// on the website's rental price cards. A separate collection on purpose: the
// rate card (RidePricingConfig), ride quotes, bookings and the MBGo / MBConnect
// apps never read it, so nothing about pricing or dispatch can change.
// Linked by the rate-card vehicle's _id (kept across rate-card saves).

export const FUEL_TYPES = ["Petrol", "Diesel", "CNG", "Electric", "Petrol / CNG", "Petrol / Diesel"];
export const AC_TYPES = ["AC", "Non-AC"];
export const TRANSMISSIONS = ["Manual", "Automatic", "Manual / Automatic"];

const rideVehicleDetailSchema = new mongoose.Schema(
  {
    vehicleTypeId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
    images: [
      {
        url: { type: String, required: true },
        alt: { type: String, trim: true },
        _id: false,
      },
    ],
    exampleModels: { type: String, trim: true }, // e.g. "Swift, WagonR or similar"
    fuelType: { type: String, enum: ["", ...FUEL_TYPES], default: "" },
    acType: { type: String, enum: ["", ...AC_TYPES], default: "" },
    transmission: { type: String, enum: ["", ...TRANSMISSIONS], default: "" },
    luggage: { type: Number, min: 0, max: 50 }, // bags
    features: { type: [String], default: [] }, // e.g. "Music system", "Charging point"
    description: { type: String, trim: true },
  },
  { timestamps: true },
);

export const RideVehicleDetail =
  mongoose.models.RideVehicleDetail ||
  mongoose.model("RideVehicleDetail", rideVehicleDetailSchema, "ride_vehicle_details");
