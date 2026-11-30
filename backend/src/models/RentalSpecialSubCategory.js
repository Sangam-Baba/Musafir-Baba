import mongoose from "mongoose";

// Optional sub-category of special pages, e.g. "Delhi" in
// /rental/{special-type}/{sub-category}[/{slug}]. Not tied to any special
// type: one list, usable under every type. A separate, new collection:
// nothing in the existing rental pages reads it. Its slug is unique and may
// never equal a permalink of a page without a sub-category (checked in
// rentalSpecial.controller.js), so /rental/{special-type}/{x} always means
// exactly one thing.
const rentalSpecialSubCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    slug: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
  },
  { timestamps: true },
);

export const RentalSpecialSubCategory = mongoose.model(
  "RentalSpecialSubCategory",
  rentalSpecialSubCategorySchema,
  "rental_special_subcategories",
);
