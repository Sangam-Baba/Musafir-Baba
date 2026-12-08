import mongoose from "mongoose";

// One document per top-level tab in the website's main navbar
// ("Travel Destinations", "Holiday Packages", ...). The dropdown is
// derived from the content: a single column with no promo renders as the
// small list dropdown, more columns or a promo card renders the wide one.

// Internal paths ("/holidays") or absolute https links only — rules out
// javascript: and other schemes in admin-entered hrefs.
const HREF_RE = /^(\/(?!\/)|https:\/\/)/;
const hrefField = {
  type: String,
  trim: true,
  required: true,
  maxlength: 300,
  validate: {
    validator: (v) => HREF_RE.test(v),
    message: "Link must start with / or https://",
  },
};

const linkSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, required: true, maxlength: 60 },
    href: hrefField,
    icon: { type: String, trim: true, maxlength: 40, default: "" },
    description: { type: String, trim: true, maxlength: 80, default: "" },
    badge: { type: String, trim: true, maxlength: 14, default: "" },
  },
  { _id: false }
);

const columnSchema = new mongoose.Schema(
  {
    heading: { type: String, trim: true, maxlength: 40, default: "" },
    links: {
      type: [linkSchema],
      validate: {
        validator: (v) => v.length >= 1 && v.length <= 12,
        message: "Each column needs 1 to 12 links",
      },
    },
  },
  { _id: false }
);

const promoSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, required: true, maxlength: 60 },
    subtitle: { type: String, trim: true, maxlength: 100, default: "" },
    image: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
      validate: {
        validator: (v) => !v || /^https:\/\//.test(v),
        message: "Image must be an https URL",
      },
    },
    href: hrefField,
    ctaLabel: { type: String, trim: true, maxlength: 24, default: "" },
  },
  { _id: false }
);

const viewAllSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, required: true, maxlength: 40 },
    href: hrefField,
    icon: { type: String, trim: true, maxlength: 40, default: "" },
  },
  { _id: false }
);

const navMenuItemSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, required: true, maxlength: 40 },
    href: hrefField,
    icon: { type: String, trim: true, maxlength: 40, default: "" },
    order: { type: Number, default: 0, index: true },
    isActive: { type: Boolean, default: true },
    columns: {
      type: [columnSchema],
      default: [],
      validate: {
        validator: (v) => v.length <= 4,
        message: "At most 4 columns",
      },
    },
    promo: { type: promoSchema, default: null },
    viewAll: { type: viewAllSchema, default: null },
  },
  { timestamps: true }
);

export const NavMenuItem = mongoose.model("NavMenuItem", navMenuItemSchema);
