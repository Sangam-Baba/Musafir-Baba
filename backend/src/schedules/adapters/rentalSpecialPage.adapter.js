import mongoose from "mongoose";
import slugify from "slugify";
import { RentalSpecialPage } from "../../models/RentalSpecialPage.js";
import { RentalSpecialType } from "../../models/RentalSpecialType.js";
import { RentalSpecialSubCategory } from "../../models/RentalSpecialSubCategory.js";
import { Vehicle } from "../../models/Vehicle.js";
import { diffContent } from "../diff.js";

// Special rental pages adapter for scheduled publishing. One adapter for all
// pages in rental_special_pages:
//   Special Pages                  /rental/{type}[/{sub}]/{permalink}
//   Category + Sub-category Pages  /rental/{type}/{sub}      (sub, no permalink)
//   a special type's own page      /rental/{type}            (no sub, no permalink)
//
// Nothing in the existing special-page code is imported or changed. A page is
// Active or Inactive (`status`); the website shows it only when the page, its
// special type and (if any) its sub-category are all active (lookupSpecialPage).
// "Publish" = Activate, "Unpublish" = Deactivate.
//
// Activate / deactivate change only `status` (updateOne).
//
// Scheduled content changes write what updateSpecialPage in
// controllers/rentalSpecial.controller.js writes, after the same checks
// (pageFields / validatePage are COPIED below; IF YOU CHANGE THOSE, CHANGE THIS
// TOO). A page's ADDRESS (special type, sub-category, permalink) is never
// changed by a schedule: changing it moves the page and creates or removes
// Category + Sub-category pages, so it stays a by-hand change ("Save changes").
// With the address unchanged, the combo-page sync updateSpecialPage runs
// afterwards has nothing to do, so it isn't needed here.

const ADDRESS = ["specialType", "subCategory", "slug"];

// ---- COPY of helpers in controllers/rentalSpecial.controller.js -----------
const toSlug = (value) => slugify(String(value ?? ""), { lower: true, strict: true });
const isId = (v) => mongoose.isValidObjectId(v);
const point = (p) => {
  if (!p || typeof p !== "object") return undefined;
  const out = { address: typeof p.address === "string" ? p.address.trim() : "" };
  if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) Object.assign(out, { lat: p.lat, lng: p.lng });
  return out;
};
const relatedPageRefs = (list) => {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((r) => (r?.kind === "vehicle" || r?.kind === "special") && isId(r?.ref))
    .map((r) => ({ kind: r.kind, ref: String(r.ref) }))
    .filter((r) => !seen.has(`${r.kind}:${r.ref}`) && seen.add(`${r.kind}:${r.ref}`))
    .slice(0, 30);
};
const pageFields = (body = {}) => {
  const fields = {};
  for (const key of ["specialType", "title", "bannerImage", "content", "overviewHeading", "overview", "pricesTitle", "pricesContent", "metaTitle", "metaDescription", "keywords", "faqs", "status"]) {
    if (body[key] !== undefined) fields[key] = body[key];
  }
  if (body.hideOverviewHeading !== undefined) fields.hideOverviewHeading = body.hideOverviewHeading === true;
  if (body.relatedHeading !== undefined) fields.relatedHeading = typeof body.relatedHeading === "string" ? body.relatedHeading.trim().slice(0, 200) : "";
  if (body.relatedPages !== undefined) fields.relatedPages = relatedPageRefs(body.relatedPages);
  if (body.slug !== undefined) fields.slug = toSlug(body.slug);
  if (body.searchFrom !== undefined) fields.searchFrom = point(body.searchFrom);
  if (body.searchTo !== undefined) fields.searchTo = point(body.searchTo);
  if (body.author !== undefined) fields.author = isId(body.author) ? body.author : null;
  if (body.subCategory !== undefined) fields.subCategory = isId(body.subCategory) ? body.subCategory : null;
  return fields;
};
const validatePage = async ({ specialType, subCategory, slug }) => {
  if (!isId(specialType)) return "Please select a special type";
  if (!(await RentalSpecialType.exists({ _id: specialType }))) return "Special type not found";
  if (!subCategory) {
    if (slug && (await RentalSpecialSubCategory.exists({ slug }))) {
      return "This permalink is a sub-category. For the page /rental/{special-type}/{sub-category}, use Category + Sub-category Pages; otherwise choose another permalink.";
    }
    return null;
  }
  if (!(await RentalSpecialSubCategory.exists({ _id: subCategory }))) return "Sub-category not found";
  if (slug && (await Vehicle.exists({ slug, status: "published" }))) {
    return "A vehicle already uses this permalink. Please choose another permalink.";
  }
  return null;
};
// ---- end copy ---------------------------------------------------------------

const sameId = (a, b) => String(a ?? null) === String(b ?? null);
const isActive = (doc) => doc?.status === "active";
const kindOf = (doc) => (doc?.slug ? "page" : doc?.subCategory ? "combo" : "landing");

async function setStatus(id, toActive) {
  const before = await RentalSpecialPage.findById(id).lean();
  if (!before) return null;
  const filter = toActive ? { _id: id, status: { $ne: "active" } } : { _id: id, status: "active" };
  const res = await RentalSpecialPage.updateOne(filter, { $set: { status: toActive ? "active" : "inactive" } }, { runValidators: true });
  if (!res.matchedCount) return null;
  const after = await RentalSpecialPage.findById(id).lean();
  return after ? { before, after } : null;
}

// The fields a scheduled change may write: the save's own clean-up, minus the
// status and the address.
const prepare = (changes) => {
  const fields = pageFields(changes || {});
  delete fields.status;
  for (const k of ADDRESS) delete fields[k];
  return fields;
};

export const rentalSpecialPageAdapter = {
  module: "rental-special-page",
  label: "Special page",
  labelPlural: "special pages",
  auditModuleName: "RentalSpecialPage",
  approvalPermission: null,
  words: {
    Publish: "Activate",
    publish: "activate",
    Unpublish: "Deactivate",
    unpublish: "deactivate",
    Published: "Activated",
    published: "activated",
    Unpublished: "Deactivated (hidden from the website)",
    unpublishedByHand: "deactivated",
    live: "active",
    aDraft: "inactive",
    draft: "inactive",
  },

  async load(id) {
    return RentalSpecialPage.findById(id).lean();
  },

  title(doc) {
    return doc?.title || doc?.slug || "Special page";
  },

  // "/rental/wedding-car/delhi/luxury" (+ the page's heading)
  async describe(doc) {
    const [type, sub] = await Promise.all([
      isId(doc?.specialType) ? RentalSpecialType.findById(doc.specialType).select("slug").lean() : null,
      isId(doc?.subCategory) ? RentalSpecialSubCategory.findById(doc.subCategory).select("slug").lean() : null,
    ]);
    const path = type ? `/rental/${type.slug}${sub ? `/${sub.slug}` : ""}${doc.slug ? `/${doc.slug}` : ""}` : "";
    return [doc?.title, path].filter(Boolean).join(" · ") || this.title(doc);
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
    const out = [];
    if (action === "publish") {
      const [type, sub] = await Promise.all([
        isId(doc.specialType) ? RentalSpecialType.findById(doc.specialType).select("name status").lean() : null,
        isId(doc.subCategory) ? RentalSpecialSubCategory.findById(doc.subCategory).select("name status").lean() : null,
      ]);
      if (type && type.status !== "active") out.push(`Its special type “${type.name}” is inactive, so the page stays hidden until that type is active too.`);
      if (sub && sub.status !== "active") out.push(`Its sub-category “${sub.name}” is inactive, so the page stays hidden until that sub-category is active too.`);
    }
    if (action === "unpublish") {
      const kind = kindOf(doc);
      if (kind === "combo") out.push("The pages below it (/rental/{special-type}/{sub-category}/{permalink}) stay live and keep opening; only this page is hidden.");
      if (kind === "landing") out.push("The pages below this special type stay live and keep opening; only /rental/{special-type} itself is hidden.");
    }
    return out;
  },

  // ---- Scheduled content changes ------------------------------------------
  contentSkip: ["status"],
  // A restore brings back content only, never an old address.
  restoreSkip: ADDRESS,

  // Compared after the save's own clean-up, so only real changes count.
  diffContent(doc, data) {
    return diffContent(RentalSpecialPage, doc, pageFields(data || {}), this.contentSkip);
  },

  // The address can't be scheduled; the rest gets the same checks as "Save changes".
  async validateContent(targetId, changes) {
    const live = await RentalSpecialPage.findById(targetId).select("specialType subCategory slug").lean();
    if (!live) return;
    const fields = pageFields(changes || {});
    const moved =
      ("specialType" in fields && !sameId(fields.specialType, live.specialType)) ||
      ("subCategory" in fields && !sameId(fields.subCategory, live.subCategory)) ||
      ("slug" in fields && (fields.slug || "") !== (live.slug || ""));
    if (moved) {
      throw new Error("A page's address (special type, sub-category or permalink) can't be scheduled. Change it with Save changes, then schedule the rest.");
    }
    const invalid = await validatePage({ specialType: live.specialType, subCategory: live.subCategory ?? null, slug: live.slug ?? "" });
    if (invalid) throw new Error(invalid);
  },

  async applyContent(schedule) {
    const before = await RentalSpecialPage.findById(schedule.targetId).lean();
    if (!before) return null;
    await this.validateContent(schedule.targetId, schedule.changes);
    const update = prepare(schedule.changes);
    const after = await RentalSpecialPage.findOneAndUpdate({ _id: schedule.targetId }, update, { new: true, runValidators: true }).lean();
    return after ? { before, after } : null;
  },

  // Writes only if nothing changed since it was read. A saved copy from before
  // an address change restores its content only, never the old address.
  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const update = prepare(changes);
    return RentalSpecialPage.findOneAndUpdate({ _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update, {
      new: true,
      runValidators: true,
    }).lean();
  },
};
