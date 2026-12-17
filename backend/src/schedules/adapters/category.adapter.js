import { Category } from "../../models/Category.js";
import { Package } from "../../models/Package.js";
import { NavMenuItem } from "../../models/navMenu.js";
import { diffContent } from "../diff.js";

// Categories adapter for scheduled publishing.
//
// Nothing in the existing category code is imported or changed. Categories
// have no draft/published status: they are Active or Inactive (`isActive`).
// The website shows a category only when isActive is exactly true (see
// getCategory / getCategoryBySlug), so that is the rule used here too. "Publish" here = Activate and
// "Unpublish" = Deactivate. The job writes only `isActive`, and only if the
// category is still in the state it expects (checked inside the same update).
// Who may schedule: the usual rule (admins, or staff with Scheduling). The
// category routes themselves allow admins and staff with the Category
// permission (inferred from the URL by the role check).

const isActive = (doc) => doc?.isActive === true;

export const categoryAdapter = {
  module: "category",
  label: "Category",
  labelPlural: "categories",
  auditModuleName: "Category",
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
    return Category.findById(id).lean();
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
    if (isActive(doc)) return { cancel: "The category was activated by hand before the scheduled time." };
    return { ok: true };
  },

  async publish(schedule) {
    const before = await Category.findById(schedule.targetId).lean();
    if (!before) return null;
    const after = await Category.findOneAndUpdate({ _id: schedule.targetId, isActive: { $ne: true } }, { isActive: true }, { new: true, runValidators: true }).lean();
    return after ? { before, after } : null;
  },

  async unpublish(schedule) {
    const before = await Category.findById(schedule.targetId).lean();
    if (!before) return null;
    const after = await Category.findOneAndUpdate(
      { _id: schedule.targetId, isActive: true },
      { isActive: false },
      { new: true, runValidators: true }
    ).lean();
    return after ? { before, after } : null;
  },

  // Never blocking: what a deactivation takes off the website.
  async warnings(doc, action) {
    if (action !== "unpublish") return [];
    const out = [];
    const [mainCount, otherCount] = await Promise.all([
      Package.countDocuments({ mainCategory: doc._id, status: "published" }),
      Package.countDocuments({ otherCategory: doc._id, mainCategory: { $ne: doc._id }, status: "published" }),
    ]);
    if (mainCount) {
      out.push(`${mainCount} live package${mainCount === 1 ? " has" : "s have"} it as the main category; the category page /holidays/${doc.slug} will stop opening.`);
    }
    if (otherCount) out.push(`${otherCount} more live package${otherCount === 1 ? " lists" : "s list"} it as an extra category.`);

    if (doc.slug) {
      // Navbar links are stored as plain hrefs, relative or full.
      const escaped = doc.slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const linkRe = new RegExp(`/holidays/${escaped}(?=["/?#])`);
      const menus = await NavMenuItem.find({ isActive: { $ne: false } }).lean();
      const linking = menus.filter((m) => linkRe.test(JSON.stringify(m))).map((m) => m.label);
      if (linking.length) out.push(`The navbar links to it (in: ${linking.join(", ")}); those links will lead to a missing page until it is active again.`);
    }
    return out;
  },

  // ---- Scheduled content changes ------------------------------------------
  // Active / inactive is changed only by activate/deactivate schedules.
  contentSkip: ["isActive"],

  diffContent(doc, data) {
    return diffContent(Category, doc, data, this.contentSkip);
  },

  // Writes only the changed fields, the way the edit form's PATCH does.
  async applyContent(schedule) {
    const before = await Category.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = { ...(schedule.changes || {}) };
    delete update.isActive;
    const after = await Category.findOneAndUpdate({ _id: schedule.targetId }, update, { new: true }).lean();
    return after ? { before, after } : null;
  },

  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    const update = { ...(changes || {}) };
    delete update.isActive;
    return Category.findOneAndUpdate({ _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) }, update, { new: true }).lean();
  },
};
