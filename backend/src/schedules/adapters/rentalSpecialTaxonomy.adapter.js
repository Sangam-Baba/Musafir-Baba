import { RentalSpecialType } from "../../models/RentalSpecialType.js";
import { RentalSpecialSubCategory } from "../../models/RentalSpecialSubCategory.js";
import { RentalSpecialPage } from "../../models/RentalSpecialPage.js";

// Special Types and Special Sub-categories (rentals): scheduled Activate /
// Deactivate only (owner decision). Their only content is a name, and renaming
// changes URLs and has clash rules, so names are changed by hand.
//
// Nothing in the existing special-type code is imported or changed. An
// inactive special type hides every page under /rental/{type}; an inactive
// sub-category hides every page under it (lookupSpecialPage /
// liveSpecialPages). The job writes only `status` (updateOne), and only if it
// is still what it expects.

const WORDS = {
  Publish: "Activate",
  publish: "activate",
  Unpublish: "Deactivate",
  unpublish: "deactivate",
  Published: "Activated",
  published: "activated",
  Unpublished: "Deactivated (its pages are hidden from the website)",
  unpublishedByHand: "deactivated",
  live: "active",
  aDraft: "inactive",
  draft: "inactive",
};

const isActive = (doc) => doc?.status === "active";

// Live pages (active page, and active type / sub-category apart from `skip`).
async function livePagesUnder(filter, skip) {
  const pages = await RentalSpecialPage.find({ ...filter, status: "active" })
    .select("title slug specialType subCategory")
    .populate("specialType", "name slug status")
    .populate("subCategory", "name slug status")
    .lean();
  return pages.filter(
    (p) =>
      (skip === "type" || p.specialType?.status === "active") &&
      (skip === "sub" || !p.subCategory || p.subCategory.status === "active"),
  );
}

const pathOf = (p) => `/rental/${p.specialType?.slug || "?"}${p.subCategory ? `/${p.subCategory.slug}` : ""}${p.slug ? `/${p.slug}` : ""}`;

function makeAdapter({ Model, module, label, labelPlural, auditModuleName, pagesFilter, skip }) {
  async function setStatus(id, toActive) {
    const before = await Model.findById(id).lean();
    if (!before) return null;
    const filter = toActive ? { _id: id, status: { $ne: "active" } } : { _id: id, status: "active" };
    const res = await Model.updateOne(filter, { $set: { status: toActive ? "active" : "inactive" } }, { runValidators: true });
    if (!res.matchedCount) return null;
    const after = await Model.findById(id).lean();
    return after ? { before, after } : null;
  }

  return {
    module,
    label,
    labelPlural,
    auditModuleName,
    approvalPermission: null,
    words: WORDS,

    async load(id) {
      return Model.findById(id).lean();
    },

    title(doc) {
      return doc?.name || "";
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
      if (isActive(doc)) return { cancel: `The ${label.toLowerCase()} was activated by hand before the scheduled time.` };
      return { ok: true };
    },

    async publish(schedule) {
      return setStatus(schedule.targetId, true);
    },

    async unpublish(schedule) {
      return setStatus(schedule.targetId, false);
    },

    // Never blocking: the live pages a deactivation takes off the website.
    async warnings(doc, action) {
      if (action !== "unpublish") return [];
      const pages = await livePagesUnder(pagesFilter(doc), skip);
      if (!pages.length) return [];
      const some = pages.slice(0, 5).map(pathOf).join(", ");
      return [`${pages.length} live page${pages.length === 1 ? "" : "s"} will be hidden while it is inactive: ${some}${pages.length > 5 ? ", …" : ""}.`];
    },
  };
}

export const rentalSpecialTypeAdapter = makeAdapter({
  Model: RentalSpecialType,
  module: "rental-special-type",
  label: "Special type",
  labelPlural: "special types",
  auditModuleName: "RentalSpecialType",
  pagesFilter: (doc) => ({ specialType: doc._id }),
  skip: "type",
});

export const rentalSpecialSubCategoryAdapter = makeAdapter({
  Model: RentalSpecialSubCategory,
  module: "rental-special-subcategory",
  label: "Special sub-category",
  labelPlural: "special sub-categories",
  auditModuleName: "RentalSpecialSubCategory",
  pagesFilter: (doc) => ({ subCategory: doc._id }),
  skip: "sub",
});
