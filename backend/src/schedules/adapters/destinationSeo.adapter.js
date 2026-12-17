import mongoose from "mongoose";
import { DestinationSeo } from "../../models/Destination-Seo.js";
import { Destination } from "../../models/Destination.js";
import { Category } from "../../models/Category.js";
import { diffContent } from "../diff.js";

// Destinations Meta (the /holidays/{category}/{destination} SEO pages)
// adapter for scheduled publishing.
//
// Nothing in the existing destination-SEO code is imported or changed. These
// pages have no draft/published status, so they support:
//   - scheduled content changes ("Save & schedule"), with saved copies/restore;
//   - scheduled creation of a new page ("Create & schedule"). The page is
//     created at the chosen time, the way the Create form's POST does it. If a
//     page for the same destination and category exists by then, the schedule
//     goes on hold (one page per destination + category).

const asId = (v) => (v && mongoose.isValidObjectId(String(v)) ? String(v) : null);

async function namesFor(destinationId, categoryId) {
  const [destination, category] = await Promise.all([
    asId(destinationId) ? Destination.findById(destinationId).select("name state").lean() : null,
    asId(categoryId) ? Category.findById(categoryId).select("name slug").lean() : null,
  ]);
  return { destination, category };
}

const titleOf = (category, destination) => `${category?.name || "?"} · ${destination?.name || "?"}`;

export const destinationSeoAdapter = {
  module: "destination-seo",
  label: "Destinations Meta page",
  labelPlural: "Destinations Meta pages",
  auditModuleName: "DestinationSeo",
  approvalPermission: null,
  // No draft/published status: no publish / unpublish schedules.
  canPublish: false,

  async load(id) {
    return DestinationSeo.findById(id).lean();
  },

  // Title used in lists: "Category · Destination". The SEO doc itself only has
  // ids, so this reads the names (falls back to the meta title).
  async describe(doc) {
    const { destination, category } = await namesFor(doc?.destinationId, doc?.categoryId);
    return destination || category ? titleOf(category, destination) : doc?.metaTitle || "";
  },

  title(doc) {
    return doc?.metaTitle || "";
  },

  isPublished() {
    return true;
  },

  // ---- Scheduled content changes ------------------------------------------
  contentSkip: [],

  diffContent(doc, data) {
    return diffContent(DestinationSeo, doc, data, this.contentSkip);
  },

  // Writes only the changed fields, the way the edit form's PATCH does.
  async applyContent(schedule) {
    const before = await DestinationSeo.findById(schedule.targetId).lean();
    if (!before) return null;
    const after = await DestinationSeo.findOneAndUpdate({ _id: schedule.targetId }, { ...(schedule.changes || {}) }, { new: true }).lean();
    return after ? { before, after } : null;
  },

  async restoreContent({ targetId, changes, expectUpdatedAt }) {
    return DestinationSeo.findOneAndUpdate(
      { _id: targetId, ...(expectUpdatedAt ? { updatedAt: new Date(expectUpdatedAt) } : {}) },
      { ...(changes || {}) },
      { new: true }
    ).lean();
  },

  // ---- Scheduled creation -------------------------------------------------
  // Same required fields as createDestinationSeo. Throws a readable error, or
  // returns the title to show for the schedule.
  async prepareCreate(data) {
    const { destinationId, categoryId, metaTitle, metaDescription } = data || {};
    if (!destinationId || !categoryId || !metaTitle || !metaDescription) {
      throw new Error("Destination, category, meta title and meta description are required.");
    }
    const { destination, category } = await namesFor(destinationId, categoryId);
    if (!destination) throw new Error("That destination doesn't exist.");
    if (!category) throw new Error("That category doesn't exist.");
    if (await DestinationSeo.exists({ destinationId, categoryId })) {
      throw new Error(`A Destinations Meta page for ${titleOf(category, destination)} already exists. Edit that one instead.`);
    }
    // Make sure it would save (types, enums) before accepting the schedule.
    await new DestinationSeo({ ...data }).validate();
    return { title: titleOf(category, destination) };
  },

  // Is a scheduled creation still OK to run? { ok } | { hold } | { cancel }.
  async checkCreate(schedule) {
    const { destinationId, categoryId } = schedule.changes || {};
    if (await DestinationSeo.exists({ _id: schedule.targetId })) return { cancel: "This page has already been created." };
    const { destination, category } = await namesFor(destinationId, categoryId);
    if (!destination) return { cancel: "The destination was deleted, so the page can't be created." };
    if (!category) return { cancel: "The category was deleted, so the page can't be created." };
    if (await DestinationSeo.exists({ destinationId, categoryId })) {
      return { hold: `A Destinations Meta page for ${titleOf(category, destination)} was created in the meantime. Edit that one and cancel this, or delete it and this will resume.` };
    }
    return { ok: true };
  },

  // Create the page with the id reserved when it was scheduled, exactly as
  // createDestinationSeo does (new DestinationSeo({ ...req.body }).save()).
  async create(schedule) {
    const doc = new DestinationSeo({ ...(schedule.changes || {}), _id: schedule.targetId });
    await doc.save();
    return doc.toObject();
  },
};
