import mongoose from "mongoose";

// One special rental page (no city in the URL):
//   slug ""      -> /rental/{special-type}         (landing page)
//   slug "xyz"   -> /rental/{special-type}/xyz     (detail page)
// Both show one banner, the ride search with prices (start point + where to,
// set by the admin) and the content. One page per type + slug.
const searchPointSchema = new mongoose.Schema(
  {
    address: { type: String, trim: true },
    lat: Number,
    lng: Number,
  },
  { _id: false },
);

const rentalSpecialPageSchema = new mongoose.Schema(
  {
    specialType: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RentalSpecialType",
      required: true,
    },
    // Optional: /rental/{special-type}/{sub-category}[/{slug}]. Pages saved
    // before sub-categories existed simply don't have it (= none).
    subCategory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RentalSpecialSubCategory",
      default: null,
    },
    slug: { type: String, default: "" },
    title: { type: String, trim: true }, // H1
    bannerImage: {
      url: String,
      alt: String,
    },
    content: String, // rich HTML
    // Optional extras (older pages simply don't have them):
    overviewHeading: { type: String, trim: true }, // empty -> "Overview"
    hideOverviewHeading: { type: Boolean, default: false }, // true -> overview shown without its heading
    overview: String, // rich HTML, shown above the price table
    pricesTitle: { type: String, trim: true }, // empty -> "Prices for this route"
    pricesContent: String, // rich HTML, shown under the price heading, above the table
    // "Related pages" section (bottom of the page). Heading empty -> "Related pages".
    // relatedPages: picked by hand, only used on pages with a permalink; the
    // type / sub-category landing pages list the pages below them automatically.
    relatedHeading: { type: String, trim: true },
    relatedPages: [
      {
        kind: { type: String, enum: ["vehicle", "special"], required: true },
        ref: { type: mongoose.Schema.Types.ObjectId, required: true },
        _id: false,
      },
    ],
    searchFrom: { type: searchPointSchema, default: () => ({ address: "Delhi" }) },
    searchTo: { type: searchPointSchema, default: () => ({}) },
    metaTitle: String,
    metaDescription: String,
    keywords: [String],
    faqs: [
      {
        question: { type: String },
        answer: { type: String },
      },
    ],
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Author",
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
  },
  { timestamps: true },
);

// One page per type + sub-category + slug (a missing sub-category counts as
// none). Replaces the old { specialType, slug } index, which
// rentalSpecial.controller.js drops by itself (dropOldPageIndex).
rentalSpecialPageSchema.index({ specialType: 1, subCategory: 1, slug: 1 }, { unique: true });

export const RentalSpecialPage = mongoose.model(
  "RentalSpecialPage",
  rentalSpecialPageSchema,
  "rental_special_pages",
);
