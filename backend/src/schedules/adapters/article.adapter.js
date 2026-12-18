import slugify from "slugify";
import { Blog } from "../../models/Blog.js";
import { News } from "../../models/News.js";
import { diffContent } from "../diff.js";

// Blogs and News adapters for scheduled publishing (the two work the same way).
//
// Nothing in the existing blog/news code is imported or changed.
//
// Status: draft / published / archived. Only "published" opens on the website
// (getBlogBySlug / getNewsBySlug). A scheduled publish works from draft or
// archived; a scheduled unpublish sets "draft" (owner decision).
//
// The models' findOneAndUpdate hook rewrites slug and canonicalUrl on every
// such write. Publish / unpublish change ONLY the status, so they use
// updateOne (which that hook does not run for) and leave canonicalUrl alone.
// Scheduled content changes use findOneAndUpdate, exactly as the edit form's
// PATCH does, so slug and canonical URL behave as they do when saving by hand.
//
// views / likes / comments are counters kept by the website; a scheduled
// change or a restore never writes them.

const COUNTERS = ["views", "likes", "comments"];

function makeArticleAdapter({ Model, module, label, labelPlural, auditModuleName, listWhere }) {
  // The model's findOneAndUpdate hook reads the matching document first and
  // fails if none matches. A conditional write whose condition no longer holds
  // therefore throws instead of returning null; this turns that case back into
  // "changed in the meantime" (null) and lets every other error through.
  async function conditionalUpdate(filter, update) {
    try {
      return await Model.findOneAndUpdate(filter, update, { new: true, runValidators: true }).lean();
    } catch (error) {
      if (!(await Model.exists(filter))) return null;
      throw error;
    }
  }

  // Status-only write, only if the item still has the expected status.
  async function setStatus(id, fromStatus, toStatus) {
    const before = await Model.findById(id).lean();
    if (!before) return null;
    const statusFilter = fromStatus === "draft" ? { $in: ["draft", null] } : fromStatus;
    const res = await Model.updateOne({ _id: id, status: statusFilter }, { $set: { status: toStatus } }, { runValidators: true });
    if (!res.matchedCount) return null;
    const after = await Model.findById(id).lean();
    return after ? { before, after } : null;
  }

  const stripFields = (update) => {
    const out = { ...(update || {}) };
    delete out.status;
    for (const k of COUNTERS) delete out[k];
    return out;
  };

  // Same as the item apart from what the website changes by itself.
  const contentKey = (doc) => {
    if (!doc) return null;
    const copy = { ...doc };
    for (const k of [...COUNTERS, "updatedAt", "__v"]) delete copy[k];
    return JSON.stringify(copy);
  };

  return {
    module,
    label,
    labelPlural,
    auditModuleName,
    approvalPermission: null,

    async load(id) {
      return Model.findById(id).lean();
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
      if (doc.status === "published") return { cancel: `The ${label.toLowerCase()} was published by hand before the scheduled time.` };
      const expected = schedule.expected?.status;
      if (expected && (doc.status || "draft") !== expected) {
        return { cancel: `The ${label.toLowerCase()} status was changed by hand before the scheduled time.` };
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
      return [
        `Its page will stop opening, but ${listWhere} still show${listWhere.endsWith("s") ? "" : "s"} drafts as cards (that's how they work today), so a reader who clicks its card gets a “not found” page.`,
      ];
    },

    // ---- Scheduled content changes ----------------------------------------
    contentSkip: ["status", ...COUNTERS],

    diffContent(doc, data) {
      return diffContent(Model, doc, data, this.contentSkip);
    },

    // Checked when a content change is scheduled, and again when it runs: a
    // new slug must not belong to another item (it would fail on save).
    async validateContent(targetId, changes) {
      if (changes && typeof changes.slug === "string" && changes.slug.trim()) {
        const slug = slugify(changes.slug, { lower: true, strict: true });
        const taken = await Model.exists({ slug, _id: { $ne: targetId } });
        if (taken) throw new Error(`Another ${label.toLowerCase()} already uses the slug “${slug}”.`);
      }
    },

    // Writes only the changed fields, the way the edit form's PATCH does.
    async applyContent(schedule) {
      const before = await Model.findById(schedule.targetId).lean();
      if (!before) return null;
      const update = stripFields(schedule.changes);
      await this.validateContent(schedule.targetId, update);
      const after = await conditionalUpdate({ _id: schedule.targetId }, update);
      return after ? { before, after } : null;
    },

    // Writes only if nothing changed since `before` was read. A page view or a
    // like (counters only) in between is not a change, so it is retried.
    async restoreContent({ targetId, changes, expectUpdatedAt, before }) {
      const update = stripFields(changes);
      await this.validateContent(targetId, update);
      let expect = expectUpdatedAt;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const after = await conditionalUpdate({ _id: targetId, ...(expect ? { updatedAt: new Date(expect) } : {}) }, update);
        if (after || !expect || !before) return after;
        const now = await Model.findById(targetId).lean();
        if (!now || contentKey(now) !== contentKey(before)) return null;
        expect = now.updatedAt;
      }
      return null;
    },
  };
}

export const blogAdapter = makeArticleAdapter({
  Model: Blog,
  module: "blog",
  label: "Blog",
  labelPlural: "blogs",
  auditModuleName: "Blog",
  listWhere: "the Blog list page and the home page's stories section",
});

export const newsAdapter = makeArticleAdapter({
  Model: News,
  module: "news",
  label: "News",
  labelPlural: "news",
  auditModuleName: "News",
  listWhere: "the News list page and the news sidebars",
});
