import slugify from "slugify";
import { Visa } from "../../models/Visa.js";
import { WebPage } from "../../models/WebPage.js";
import { diffContent } from "../diff.js";

// Visa adapter for scheduled publishing.
//
// Nothing in the existing visa code is imported or changed. A visa has no
// draft/published status: it is Active or Inactive (`isActive`). Its page opens
// on the website only when isActive is true (getVisaBySlug), so that is the
// rule here. "Publish" = Activate and "Unpublish" = Deactivate.
//
// The model's findOneAndUpdate hook resets canonicalUrl to /visa/<slug> on
// every such write that doesn't change it. Activate / deactivate change ONLY
// isActive, so they use updateOne (which that hook does not run for) and leave
// the canonical URL alone. Scheduled content changes use findOneAndUpdate
// exactly as the edit form's PATCH does (updateVisa), so slug and canonical URL
// behave as they do when saving by hand.

const isActive = (doc) => doc?.isActive === true;

// The model's hook reads the matching document with optional chaining, so a
// conditional write whose condition no longer holds just returns null.
const update = (filter, data) => Visa.findOneAndUpdate(filter, data, { new: true, runValidators: true }).lean();

// Same as the item apart from what isn't content.
const contentKey = (doc) => {
  if (!doc) return null;
  const copy = { ...doc };
  for (const k of ["updatedAt", "__v"]) delete copy[k];
  return JSON.stringify(copy);
};

async function setActive(id, from, to) {
  const before = await Visa.findById(id).lean();
  if (!before) return null;
  const filter = from ? { _id: id, isActive: true } : { _id: id, isActive: { $ne: true } };
  const res = await Visa.updateOne(filter, { $set: { isActive: to } }, { runValidators: true });
  if (!res.matchedCount) return null;
  const after = await Visa.findById(id).lean();
  return after ? { before, after } : null;
}

// What the edit form's PATCH does to the body before writing (updateVisa).
const prepare = (changes) => {
  const out = { ...(changes || {}) };
  delete out.isActive;
  if (out.author === "") out.author = null;
  return out;
};

export const visaAdapter = {
  module: "visa",
  label: "Visa",
  labelPlural: "visas",
  auditModuleName: "Visa",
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
    return Visa.findById(id).lean();
  },

  title(doc) {
    return doc?.title || doc?.country || "";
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
    if (isActive(doc)) return { cancel: "The visa was activated by hand before the scheduled time." };
    return { ok: true };
  },

  async publish(schedule) {
    return setActive(schedule.targetId, false, true);
  },

  async unpublish(schedule) {
    return setActive(schedule.targetId, true, false);
  },

  // Never blocking: what a deactivation leaves behind.
  async warnings(doc, action) {
    if (action !== "unpublish") return [];
    const out = [
      "Its page will stop opening, but the Visa list page and the home page's visa sections still show inactive visas as cards (that's how they work today), so a visitor who clicks its card gets an error page.",
    ];
    const children = await WebPage.find({ parent: doc._id, parentModel: "Visa", status: "published" }).select("title").limit(6).lean();
    if (children.length) {
      const names = children.slice(0, 5).map((c) => c.title).join(", ");
      out.push(`Its live pages under /visa/${doc.slug}/ (${names}${children.length > 5 ? ", …" : ""}) stay live and keep opening.`);
    }
    return out;
  },

  // ---- Scheduled content changes ------------------------------------------
  // Active / inactive is changed only by activate/deactivate schedules.
  contentSkip: ["isActive"],

  diffContent(doc, data) {
    return diffContent(Visa, doc, data, this.contentSkip);
  },

  // Checked when a content change is scheduled, and again when it runs: a new
  // slug must not belong to another visa (it would fail on save). The existing
  // edit stores the slug as sent, so check that and its slugified form.
  async validateContent(targetId, changes) {
    if (changes && typeof changes.slug === "string" && changes.slug.trim()) {
      const slug = slugify(changes.slug, { lower: true, strict: true });
      const taken = await Visa.exists({ slug: { $in: [changes.slug, slug] }, _id: { $ne: targetId } });
      if (taken) throw new Error(`Another visa already uses the slug “${slug}”.`);
    }
  },

  // Writes only the changed fields, the way the edit form's PATCH does.
  async applyContent(schedule) {
    const before = await Visa.findById(schedule.targetId).lean();
    if (!before) return null;
    const data = prepare(schedule.changes);
    await this.validateContent(schedule.targetId, data);
    const after = await update({ _id: schedule.targetId }, data);
    return after ? { before, after } : null;
  },

  // Writes only if nothing changed since `before` was read.
  async restoreContent({ targetId, changes, expectUpdatedAt, before }) {
    const data = prepare(changes);
    await this.validateContent(targetId, data);
    let expect = expectUpdatedAt;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const after = await update({ _id: targetId, ...(expect ? { updatedAt: new Date(expect) } : {}) }, data);
      if (after || !expect || !before) return after;
      const now = await Visa.findById(targetId).lean();
      if (!now || contentKey(now) !== contentKey(before)) return null;
      expect = now.updatedAt;
    }
    return null;
  },
};
