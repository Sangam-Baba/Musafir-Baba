import mongoose from "mongoose";
import slugify from "slugify";
import { WebPage } from "../../models/WebPage.js";
import { Visa } from "../../models/Visa.js";
import { diffContent } from "../diff.js";

// WebPages adapter for scheduled publishing.
//
// Nothing in the existing webpage code is imported or changed.
//
// Status: draft / published. A page opens on the website only when its own
// status is "published" (getWebPageBySlug); its parent's status doesn't matter.
//
// The model's findOneAndUpdate hooks:
//  - pre: needs `slug` in every update (without it, it throws: it refers to a
//    variable that doesn't exist). The edit form always sends the slug.
//  - post: when the update has a slug or parent, rebuilds fullSlug (and a
//    default canonicalUrl) for the page and all its children.
// So:
//  - publish / unpublish change ONLY the status with updateOne, which those
//    hooks do not run for: URLs, canonical URL and child pages stay as they are.
//  - scheduled content changes use findOneAndUpdate and always include the
//    page's slug, exactly like the edit form's PATCH, so the hooks do what they
//    do when saving by hand.

const isObjectId = (v) => v && mongoose.Types.ObjectId.isValid(String(v));

// Same as the item apart from what isn't content.
const contentKey = (doc) => {
  if (!doc) return null;
  const copy = { ...doc };
  for (const k of ["updatedAt", "__v"]) delete copy[k];
  return JSON.stringify(copy);
};

async function setStatus(id, fromStatus, toStatus) {
  const before = await WebPage.findById(id).lean();
  if (!before) return null;
  const statusFilter = fromStatus === "draft" ? { $in: ["draft", null] } : fromStatus;
  const res = await WebPage.updateOne({ _id: id, status: statusFilter }, { $set: { status: toStatus } }, { runValidators: true });
  if (!res.matchedCount) return null;
  const after = await WebPage.findById(id).lean();
  return after ? { before, after } : null;
}

// The full URL path a page would get (same rules as the model's hooks).
async function fullSlugFor({ slug, parent, parentModel }) {
  const own = slugify(String(slug || ""), { lower: true, strict: true });
  if (!isObjectId(parent)) return own;
  if (parentModel === "Visa") {
    const visa = await Visa.findById(parent).select("slug").lean();
    return visa ? `visa/${visa.slug}/${own}` : own;
  }
  const page = await WebPage.findById(parent).select("fullSlug").lean();
  return page ? `${page.fullSlug}/${own}` : own;
}

export const webPageAdapter = {
  module: "webpage",
  label: "WebPage",
  labelPlural: "webpages",
  auditModuleName: "WebPage",
  approvalPermission: null,

  async load(id) {
    return WebPage.findById(id).lean();
  },

  title(doc) {
    return doc?.title || "";
  },

  isPublished(doc) {
    return doc?.status === "published";
  },

  pendingAt() {
    return null;
  },

  snapshotForPublish(doc) {
    return { status: doc.status || "draft", pendingAt: null, withChanges: false };
  },

  checkPublish(schedule, doc) {
    if (doc.status === "published") return { cancel: "The webpage was published by hand before the scheduled time." };
    const expected = schedule.expected?.status;
    if (expected && (doc.status || "draft") !== expected) {
      return { cancel: "The webpage status was changed by hand before the scheduled time." };
    }
    return { ok: true };
  },

  async publish(schedule) {
    return setStatus(schedule.targetId, schedule.expected?.status || "draft", "published");
  },

  async unpublish(schedule) {
    return setStatus(schedule.targetId, "published", "draft");
  },

  // Never blocking.
  async warnings(doc, action) {
    if (action !== "unpublish") return [];
    const out = [];
    const children = await WebPage.find({ parent: doc._id, status: "published" }).select("title").limit(6).lean();
    if (children.length) {
      const names = children.slice(0, 5).map((c) => c.title).join(", ");
      out.push(`Its live child pages (${names}${children.length > 5 ? ", …" : ""}) stay live and keep opening; only this page is hidden.`);
    }
    return out;
  },

  // ---- Scheduled content changes ------------------------------------------
  // fullSlug is worked out by the model from slug + parent; never written directly.
  contentSkip: ["status", "fullSlug"],

  diffContent(doc, data) {
    return diffContent(WebPage, doc, data, this.contentSkip);
  },

  // Checked when a content change is scheduled, and again when it runs.
  async validateContent(targetId, changes) {
    if (!changes) return;
    const touchesUrl = "slug" in changes || "parent" in changes || "parentModel" in changes;
    if (!touchesUrl) return;
    const live = await WebPage.findById(targetId).select("slug parent parentModel").lean();
    if (!live) return;
    const next = {
      slug: "slug" in changes ? changes.slug : live.slug,
      parent: "parent" in changes ? changes.parent : live.parent,
      parentModel: "parentModel" in changes ? changes.parentModel : live.parentModel,
    };
    if (!String(next.slug || "").trim()) throw new Error("The slug can't be empty.");

    // A page under itself (or under one of its own children) would loop forever.
    if (isObjectId(next.parent) && (next.parentModel || "WebPage") === "WebPage") {
      let cursor = String(next.parent);
      for (let depth = 0; cursor && depth < 50; depth += 1) {
        if (cursor === String(targetId)) throw new Error("A webpage can't be placed under itself or one of its own child pages.");
        const up = await WebPage.findById(cursor).select("parent parentModel").lean();
        cursor = up && (up.parentModel || "WebPage") === "WebPage" && up.parent ? String(up.parent) : null;
      }
    }

    const fullSlug = await fullSlugFor(next);
    const taken = await WebPage.exists({ fullSlug, _id: { $ne: targetId } });
    if (taken) throw new Error(`Another webpage already uses the address /${fullSlug}.`);
  },

  // Writes only the changed fields plus the page's slug, the way the edit
  // form's PATCH does (it always sends the slug).
  async applyContent(schedule) {
    const before = await WebPage.findById(schedule.targetId).lean();
    if (!before) return null;
    const update = { ...(schedule.changes || {}) };
    delete update.status;
    delete update.fullSlug;
    if (!("slug" in update)) update.slug = before.slug;
    await this.validateContent(schedule.targetId, update);
    // Not .lean(): the model's post hook needs the full document (as with the edit form).
    const after = await WebPage.findOneAndUpdate({ _id: schedule.targetId }, update, { new: true });
    // The post hooks may have rebuilt the URL after the write; read it back.
    const fresh = after ? await WebPage.findById(schedule.targetId).lean() : null;
    return fresh ? { before, after: fresh } : null;
  },

  // Writes only if nothing changed since `before` was read.
  async restoreContent({ targetId, changes, expectUpdatedAt, before }) {
    const update = { ...(changes || {}) };
    delete update.status;
    delete update.fullSlug;
    const live = await WebPage.findById(targetId).select("slug").lean();
    if (!live) return null;
    if (!("slug" in update)) update.slug = live.slug;
    await this.validateContent(targetId, update);
    let expect = expectUpdatedAt;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const after = await WebPage.findOneAndUpdate({ _id: targetId, ...(expect ? { updatedAt: new Date(expect) } : {}) }, update, { new: true });
      if (after) return WebPage.findById(targetId).lean();
      if (!expect || !before) return null;
      const now = await WebPage.findById(targetId).lean();
      if (!now || contentKey(now) !== contentKey(before)) return null;
      expect = now.updatedAt;
    }
    return null;
  },
};
