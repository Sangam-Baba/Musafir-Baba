import mongoose from "mongoose";
import slugify from "slugify";
import { RentalSpecialType } from "../models/RentalSpecialType.js";
import { RentalSpecialPage } from "../models/RentalSpecialPage.js";
import { RentalSpecialSubCategory } from "../models/RentalSpecialSubCategory.js";
import { Vehicle } from "../models/Vehicle.js";
import { VehicleType } from "../models/VehicleType.js";
import { VehiclePickUpDestination } from "../models/VehiclePickUpDestination.js";

// Special rental types + pages (/rental/{special-type}[/{slug}]).
// New collections only; existing models are only read (to block slug clashes
// with vehicle types and cities, which own the same URL positions).

const toSlug = (value) => slugify(String(value ?? ""), { lower: true, strict: true });
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isId = (v) => mongoose.isValidObjectId(v);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const serverError = (res) => fail(res, 500, "Server Error");

/* ---------------------------------------------------------------- types */

// A vehicle type or city with this slug (or a name their slug lookups would
// match) owns /rental/{slug} first, so the name is refused.
const takenBy = async (Model, slug) => {
  const regex = new RegExp(`^${escapeRegex(slug.replace(/-/g, " "))}$`, "i");
  return Boolean((await Model.exists({ slug })) || (await Model.exists({ name: regex })));
};

const typeFields = async (body = {}, res) => {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return fail(res, 400, "Please enter a name");
  const slug = toSlug(name);
  if (!slug) return fail(res, 400, "Please enter a name with letters or numbers");
  if (await takenBy(VehicleType, slug)) {
    return fail(res, 409, "A vehicle type already uses this name. Please choose another name.");
  }
  if (await takenBy(VehiclePickUpDestination, slug)) {
    return fail(res, 409, "A city (pickup destination) already uses this name. Please choose another name.");
  }
  const status = body.status === "inactive" ? "inactive" : "active";
  return { name, slug, status };
};

export const getAllSpecialTypes = async (req, res) => {
  try {
    const query = req.query.all ? {} : { status: "active" };
    const data = await RentalSpecialType.find(query).sort({ createdAt: -1 }).lean();
    res.status(200).json({ success: true, data });
  } catch {
    serverError(res);
  }
};

export const getSpecialTypeById = async (req, res) => {
  try {
    if (!isId(req.params.id)) return fail(res, 404, "Special type not found");
    const data = await RentalSpecialType.findById(req.params.id).lean();
    if (!data) return fail(res, 404, "Special type not found");
    res.status(200).json({ success: true, data });
  } catch {
    serverError(res);
  }
};

export const createSpecialType = async (req, res) => {
  try {
    const fields = await typeFields(req.body, res);
    if (res.headersSent) return;
    const data = await RentalSpecialType.create(fields);
    res.status(201).json({ success: true, message: "Special type created", data });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, "This special type already exists");
    serverError(res);
  }
};

export const updateSpecialType = async (req, res) => {
  try {
    if (!isId(req.params.id)) return fail(res, 404, "Special type not found");
    const fields = await typeFields(req.body, res);
    if (res.headersSent) return;
    const data = await RentalSpecialType.findByIdAndUpdate(req.params.id, fields, {
      new: true,
      runValidators: true,
    });
    if (!data) return fail(res, 404, "Special type not found");
    res.status(200).json({ success: true, message: "Special type updated", data });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, "This special type already exists");
    serverError(res);
  }
};

export const deleteSpecialType = async (req, res) => {
  try {
    if (!isId(req.params.id)) return fail(res, 404, "Special type not found");
    if (await RentalSpecialPage.exists({ specialType: req.params.id })) {
      return fail(res, 409, "Pages still use this special type. Delete or move those pages first.");
    }
    const data = await RentalSpecialType.findByIdAndDelete(req.params.id);
    if (!data) return fail(res, 404, "Special type not found");
    res.status(200).json({ success: true, message: "Special type deleted" });
  } catch {
    serverError(res);
  }
};

/* -------------------------------------------------------- sub-categories */

// /rental/{special-type}/{sub-category}[/{slug}]. Sub-categories are not tied
// to a special type: one list, usable under every type. So a sub-category's
// slug must not equal the permalink of any page without a sub-category (in
// any type), or /rental/{special-type}/{x} could mean two things.
const SUB_TAKEN = "A sub-category with this name already exists.";

const subCategoryFields = async (body = {}, res, id = null) => {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return fail(res, 400, "Please enter a name");
  const slug = toSlug(name);
  if (!slug) return fail(res, 400, "Please enter a name with letters or numbers");
  if (await RentalSpecialSubCategory.exists({ _id: { $ne: id }, slug })) {
    return fail(res, 409, SUB_TAKEN);
  }
  if (await RentalSpecialPage.exists({ subCategory: null, slug })) {
    return fail(res, 409, "A special page already uses this name as its permalink. Please choose another name.");
  }
  const status = body.status === "inactive" ? "inactive" : "active";
  return { name, slug, status };
};

export const getAllSubCategories = async (req, res) => {
  try {
    const query = req.query.all ? {} : { status: "active" };
    const data = await RentalSpecialSubCategory.find(query).sort({ createdAt: -1 }).lean();
    res.status(200).json({ success: true, data });
  } catch {
    serverError(res);
  }
};

export const getSubCategoryById = async (req, res) => {
  try {
    if (!isId(req.params.id)) return fail(res, 404, "Sub-category not found");
    const data = await RentalSpecialSubCategory.findById(req.params.id).lean();
    if (!data) return fail(res, 404, "Sub-category not found");
    res.status(200).json({ success: true, data });
  } catch {
    serverError(res);
  }
};

export const createSubCategory = async (req, res) => {
  try {
    const fields = await subCategoryFields(req.body, res);
    if (res.headersSent) return;
    const data = await RentalSpecialSubCategory.create(fields);
    res.status(201).json({ success: true, message: "Sub-category created", data });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, SUB_TAKEN);
    serverError(res);
  }
};

export const updateSubCategory = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) return fail(res, 404, "Sub-category not found");
    if (!(await RentalSpecialSubCategory.exists({ _id: id }))) return fail(res, 404, "Sub-category not found");
    const fields = await subCategoryFields(req.body, res, id);
    if (res.headersSent) return;
    const data = await RentalSpecialSubCategory.findByIdAndUpdate(id, fields, { new: true, runValidators: true });
    res.status(200).json({ success: true, message: "Sub-category updated", data });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, SUB_TAKEN);
    serverError(res);
  }
};

export const deleteSubCategory = async (req, res) => {
  try {
    if (!isId(req.params.id)) return fail(res, 404, "Sub-category not found");
    if (await RentalSpecialPage.exists({ subCategory: req.params.id })) {
      return fail(res, 409, "Pages still use this sub-category. Delete or move those pages first.");
    }
    const data = await RentalSpecialSubCategory.findByIdAndDelete(req.params.id);
    if (!data) return fail(res, 404, "Sub-category not found");
    res.status(200).json({ success: true, message: "Sub-category deleted" });
  } catch {
    serverError(res);
  }
};

/* ---------------------------------------------------------------- pages */

const PAGE_TAKEN = "A special page with this special type and permalink already exists.";

const point = (p) => {
  if (!p || typeof p !== "object") return undefined;
  const out = { address: typeof p.address === "string" ? p.address.trim() : "" };
  if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) Object.assign(out, { lat: p.lat, lng: p.lng });
  return out;
};

// Hand-picked related pages: { kind, ref } only, valid ids, no repeats, max 30
const relatedPageRefs = (list) => {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((r) => (r?.kind === "vehicle" || r?.kind === "special") && isId(r?.ref))
    .map((r) => ({ kind: r.kind, ref: String(r.ref) }))
    .filter((r) => !seen.has(`${r.kind}:${r.ref}`) && seen.add(`${r.kind}:${r.ref}`))
    .slice(0, 30);
};

// Only the fields admins edit -- never _id/timestamps from the client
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

// key = { specialType, subCategory (id or null), slug }. Pages without a
// sub-category go through exactly the checks they always had, plus one: their
// permalink may not equal a sub-category (sub-categories work under every type).
const validatePage = async ({ specialType, subCategory, slug }) => {
  if (!isId(specialType)) return "Please select a special type";
  if (!(await RentalSpecialType.exists({ _id: specialType }))) return "Special type not found";
  if (!subCategory) {
    if (slug && (await RentalSpecialSubCategory.exists({ slug }))) {
      return "This permalink is a sub-category. For the page /rental/{special-type}/{sub-category}, use Category + Sub-category Pages; otherwise choose another permalink.";
    }
    return null;
  }
  if (!(await RentalSpecialSubCategory.exists({ _id: subCategory }))) {
    return "Sub-category not found";
  }
  // /rental/{type}/{sub}/{slug} is also the vehicle detail URL shape, and a
  // published vehicle with this slug would be shown there instead
  if (slug && (await Vehicle.exists({ slug, status: "published" }))) {
    return "A vehicle already uses this permalink. Please choose another permalink.";
  }
  return null;
};

const populatePage = (query) =>
  query.populate("specialType", "name slug status").populate("subCategory", "name slug status");

/* ------------------------------------- category + sub-category pages */

// /rental/{type}/{sub} ("combo" page: a sub-category and no permalink) is
// managed automatically: it exists exactly while at least one page
// /rental/{type}/{sub}/{permalink} exists. Admins only edit it.
const isCombo = (page) => Boolean(page?.subCategory) && !page?.slug;
const COMBO_AUTO = "The page /rental/{special-type}/{sub-category} is created automatically. Edit it under Category + Sub-category Pages.";

// Pages were unique per { specialType, slug }; now per { specialType,
// subCategory, slug } (that index is built by the model). Drops the old one,
// once per server process, on this collection only. Any failure is ignored
// and retried next time; saving then simply reports "already exists".
let oldIndexGone = null;
const dropOldPageIndex = () =>
  (oldIndexGone ??= (async () => {
    try {
      const old = (await RentalSpecialPage.collection.indexes()).find(
        (i) => JSON.stringify(i.key) === JSON.stringify({ specialType: 1, slug: 1 }),
      );
      if (old) await RentalSpecialPage.collection.dropIndex(old.name);
    } catch {
      oldIndexGone = null;
    }
  })());

// Create or remove the combo page of this type + sub-category so it matches
// whether any page sits below it. Never throws: the admin's own save has
// already succeeded and must not be reported as failed.
const syncComboPage = async (specialType, subCategory, template = {}) => {
  if (!specialType || !subCategory) return;
  try {
    const key = { specialType, subCategory };
    const hasPages = await RentalSpecialPage.exists({ ...key, slug: { $ne: "" } });
    const combo = await RentalSpecialPage.findOne({ ...key, slug: "" }).select("_id").lean();
    if (hasPages && !combo) {
      await dropOldPageIndex();
      await RentalSpecialPage.create({
        ...key,
        slug: "",
        status: "active",
        ...(template.searchFrom?.address ? { searchFrom: template.searchFrom } : {}),
      });
    } else if (!hasPages && combo) {
      await RentalSpecialPage.deleteOne({ _id: combo._id });
    }
  } catch (error) {
    if (error?.code !== 11000) console.error("Special combo page sync failed:", error?.message);
  }
};

// Pages saved with a sub-category before combo pages were automatic
let combosBackfilled = null;
const backfillComboPages = () =>
  (combosBackfilled ??= (async () => {
    try {
      await dropOldPageIndex();
      const pairs = await RentalSpecialPage.aggregate([
        { $match: { subCategory: { $ne: null }, slug: { $ne: "" } } },
        { $group: { _id: { specialType: "$specialType", subCategory: "$subCategory" } } },
      ]);
      for (const { _id } of pairs) await syncComboPage(_id.specialType, _id.subCategory);
    } catch {
      combosBackfilled = null;
    }
  })());

export const getAllSpecialPages = async (req, res) => {
  try {
    await backfillComboPages();
    const data = await populatePage(RentalSpecialPage.find().sort({ createdAt: -1 })).lean();
    res.status(200).json({ success: true, data });
  } catch {
    serverError(res);
  }
};

export const getSpecialPageById = async (req, res) => {
  try {
    if (!isId(req.params.id)) return fail(res, 404, "Special page not found");
    const data = await RentalSpecialPage.findById(req.params.id).lean();
    if (!data) return fail(res, 404, "Special page not found");
    res.status(200).json({ success: true, data });
  } catch {
    serverError(res);
  }
};

export const createSpecialPage = async (req, res) => {
  try {
    const fields = pageFields(req.body);
    fields.slug = fields.slug ?? "";
    fields.subCategory = fields.subCategory ?? null;
    const key = { specialType: fields.specialType, subCategory: fields.subCategory, slug: fields.slug };
    if (isCombo(key)) return fail(res, 400, COMBO_AUTO);
    const invalid = await validatePage(key);
    if (invalid) return fail(res, 400, invalid);
    if (await RentalSpecialPage.exists(key)) {
      return fail(res, 409, PAGE_TAKEN);
    }
    if (key.subCategory) await dropOldPageIndex();
    const data = await RentalSpecialPage.create(fields);
    if (key.subCategory) await syncComboPage(key.specialType, key.subCategory, fields);
    res.status(201).json({ success: true, message: "Special page created", data });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, PAGE_TAKEN);
    serverError(res);
  }
};

export const updateSpecialPage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) return fail(res, 404, "Special page not found");
    const existing = await RentalSpecialPage.findById(id).select("specialType subCategory slug").lean();
    if (!existing) return fail(res, 404, "Special page not found");
    const fields = pageFields(req.body);
    const key = {
      specialType: fields.specialType ?? existing.specialType,
      subCategory: fields.subCategory !== undefined ? fields.subCategory : existing.subCategory ?? null,
      slug: fields.slug ?? existing.slug ?? "",
    };
    // A combo page keeps its type + sub-category and stays without permalink;
    // other pages can't become one
    if (isCombo(existing)) {
      const same =
        String(key.specialType) === String(existing.specialType) &&
        String(key.subCategory) === String(existing.subCategory) &&
        !key.slug;
      if (!same) return fail(res, 400, "This page's special type and sub-category can't be changed. It is created automatically.");
    } else if (isCombo(key)) {
      return fail(res, 400, COMBO_AUTO);
    }
    const invalid = await validatePage(key);
    if (invalid) return fail(res, 400, invalid);
    if (await RentalSpecialPage.exists({ _id: { $ne: id }, ...key })) return fail(res, 409, PAGE_TAKEN);
    if (key.subCategory) await dropOldPageIndex();
    const data = await RentalSpecialPage.findByIdAndUpdate(id, fields, { new: true, runValidators: true });
    if (!isCombo(existing)) {
      await syncComboPage(key.specialType, key.subCategory, data);
      const moved =
        String(existing.specialType) !== String(key.specialType) ||
        String(existing.subCategory ?? null) !== String(key.subCategory ?? null);
      if (moved) await syncComboPage(existing.specialType, existing.subCategory);
    }
    res.status(200).json({ success: true, message: "Special page updated", data });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, PAGE_TAKEN);
    serverError(res);
  }
};

export const deleteSpecialPage = async (req, res) => {
  try {
    if (!isId(req.params.id)) return fail(res, 404, "Special page not found");
    const page = await RentalSpecialPage.findById(req.params.id).select("specialType subCategory slug").lean();
    if (!page) return fail(res, 404, "Special page not found");
    if (isCombo(page)) {
      return fail(res, 400, "This page is removed automatically when no page is left below it.");
    }
    await RentalSpecialPage.deleteOne({ _id: page._id });
    // the last page below /rental/{type}/{sub} takes that page with it
    if (page.subCategory) await syncComboPage(page.specialType, page.subCategory);
    res.status(200).json({ success: true, message: "Special page deleted" });
  } catch {
    serverError(res);
  }
};

/* -------------------------------------------------------- related pages */

// Public URLs, same rules as the website (frontend/src/lib/rentalUrl.ts,
// rentalSpecial.ts specialRentalPath)
const vehiclePath = (v) =>
  `/rental/${toSlug(v.location?.slug) || toSlug(v.location?.name) || "any"}/${toSlug(v.vehicleType) || "other"}/${v.slug}`;
const specialPath = (p) =>
  `/rental/${p.specialType.slug}${p.subCategory ? `/${p.subCategory.slug}` : ""}${p.slug ? `/${p.slug}` : ""}`;
const humanize = (slug = "") => slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const specialTitle = (p) =>
  p.title || (p.slug ? humanize(p.slug) : p.subCategory ? p.subCategory.name : p.specialType.name);
// One "Related pages" card: title, link, picture, small label and date
const vehicleLink = (v) => ({
  title: v.title || v.vehicleName || v.slug,
  href: vehiclePath(v),
  image: v.gallery?.find((g) => g?.url)?.url || "",
  label: v.location?.name ? `Rental · ${v.location.name}` : "Rental",
  date: v.updatedAt || null,
});
const specialLink = (p) => ({
  title: specialTitle(p),
  href: specialPath(p),
  image: p.bannerImage?.url || "",
  label: p.subCategory ? `${p.specialType.name} · ${p.subCategory.name}` : p.specialType.name,
  date: p.updatedAt || null,
});

// Live (public) special pages matching `filter`: active page, active type and
// (when it has one) active sub-category
const liveSpecialPages = async (filter) => {
  const pages = await RentalSpecialPage.find({ ...filter, status: "active" })
    .select("specialType subCategory slug title bannerImage updatedAt")
    .populate("specialType", "name slug status")
    .populate("subCategory", "name slug status")
    .sort({ createdAt: 1 })
    .lean();
  return pages.filter(
    (p) => p.specialType?.status === "active" && (!p.subCategory || p.subCategory.status === "active") && (p.slug || p.subCategory),
  );
};

// GET /rental-special/link-options  (admin: the pages that can be picked as
// related pages) -> { vehicles: [{_id,title,path}], pages: [{_id,title,path}] }
export const getRelatedPageOptions = async (req, res) => {
  try {
    const [vehicles, pages] = await Promise.all([
      Vehicle.find({ status: "published" })
        .select("title vehicleName slug vehicleType location")
        .populate("location", "name slug")
        .sort({ createdAt: -1 })
        .lean(),
      liveSpecialPages({}),
    ]);
    res.status(200).json({
      success: true,
      data: {
        vehicles: vehicles.filter((v) => v.slug).map((v) => ({ _id: v._id, title: v.title || v.vehicleName || v.slug, path: vehiclePath(v) })),
        pages: pages.map((p) => ({ _id: p._id, title: specialTitle(p), path: specialPath(p) })),
      },
    });
  } catch {
    serverError(res);
  }
};

// The "Related pages" links of a page, as [{ title, href, image, label, date }]:
//  - page with a permalink: the admin's picks, in their order (only live ones)
//  - /rental/{type}: the pages directly below it (/{type}/{slug}, /{type}/{sub})
//  - /rental/{type}/{sub}: the pages below it (/{type}/{sub}/{slug})
// Never throws: any failure simply gives no links.
const relatedLinks = async (page) => {
  try {
    if (page.slug) {
      const refs = page.relatedPages || [];
      if (!refs.length) return [];
      const ids = (kind) => refs.filter((r) => r.kind === kind).map((r) => r.ref);
      const [vehicles, pages] = await Promise.all([
        ids("vehicle").length
          ? Vehicle.find({ _id: { $in: ids("vehicle") }, status: "published" })
              .select("title vehicleName slug vehicleType location gallery updatedAt")
              .populate("location", "name slug")
              .lean()
          : [],
        ids("special").length ? liveSpecialPages({ _id: { $in: ids("special") } }) : [],
      ]);
      const byKey = new Map([
        ...vehicles.filter((v) => v.slug).map((v) => [`vehicle:${v._id}`, vehicleLink(v)]),
        ...pages.map((p) => [`special:${p._id}`, specialLink(p)]),
      ]);
      const own = specialPath(page);
      return refs.map((r) => byKey.get(`${r.kind}:${r.ref}`)).filter((l) => l && l.href !== own);
    }
    const typeId = page.specialType._id;
    const below = page.subCategory
      ? await liveSpecialPages({ specialType: typeId, subCategory: page.subCategory._id, slug: { $ne: "" } })
      : await liveSpecialPages({
          specialType: typeId,
          $or: [
            { subCategory: null, slug: { $ne: "" } },
            { subCategory: { $ne: null }, slug: "" },
          ],
        });
    return below.slice(0, 100).map(specialLink);
  } catch {
    return [];
  }
};

/* --------------------------------------------------------------- public */

// Same default author as vehicle pages when none is picked
const withDefaultAuthor = async (page) => {
  if (page.author) return page;
  const { Author } = await import("../models/Authors.js");
  const fallback = await Author.findOne({ name: /Abhishek Rai/i }).select("name role about avatar socialLinks").lean();
  return fallback ? { ...page, author: fallback } : page;
};

// Public: GET /rental-special/lookup?type={seg}&slug={seg?}
// The active page for those URL segments, or 404. Used by the rental pages
// only after their own lookup found nothing, so it never changes a vehicle,
// type or city URL.
export const lookupSpecialPage = async (req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    const { type } = req.query;
    const slug = typeof req.query.slug === "string" ? req.query.slug : "";
    if (typeof type !== "string" || !type) return fail(res, 404, "Special page not found");
    const specialType = await RentalSpecialType.findOne({ slug: toSlug(type), status: "active" }).lean();
    if (!specialType) return fail(res, 404, "Special page not found");
    const findPage = (subCategory, pageSlug) =>
      RentalSpecialPage.findOne({
        specialType: specialType._id,
        subCategory, // null also matches pages saved before sub-categories existed
        slug: pageSlug,
        status: "active",
      })
        .populate("specialType", "name slug")
        .populate("subCategory", "name slug")
        .populate("author", "name role about avatar socialLinks")
        .lean();
    const findSub = (subSlug) =>
      RentalSpecialSubCategory.findOne({ slug: subSlug, status: "active" })
        .select("_id")
        .lean();

    let page = null;
    const sub = typeof req.query.sub === "string" ? toSlug(req.query.sub) : "";
    if (sub) {
      // /rental/{type}/{sub}/{slug}
      const subCategory = slug ? await findSub(sub) : null;
      if (subCategory) page = await findPage(subCategory._id, toSlug(slug));
    } else {
      // /rental/{type} and /rental/{type}/{slug}: the same page as always
      page = await findPage(null, toSlug(slug));
      // else /rental/{type}/{sub}: that sub-category's own landing page
      if (!page && toSlug(slug)) {
        const subCategory = await findSub(toSlug(slug));
        if (subCategory) page = await findPage(subCategory._id, "");
      }
    }
    if (!page) return fail(res, 404, "Special page not found");
    const [withAuthor, related] = await Promise.all([withDefaultAuthor(page), relatedLinks(page)]);
    const { relatedPages, ...data } = withAuthor; // the raw picks stay internal
    res.status(200).json({ success: true, data: { ...data, related } });
  } catch {
    serverError(res);
  }
};

/* ------------------------------------------------------- route match */

// City of an address, for comparing routes: its first part ("Shimla, Himachal
// Pradesh, …" -> "shimla"), accents removed ("Haridwār" -> "haridwar"),
// lowercase, letters/digits only. "New Delhi" counts as Delhi.
const CITY_ALIASES = { "new delhi": "delhi" };
export const cityKey = (address) => {
  const first = String(address ?? "").split(",")[0];
  const key = first
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return CITY_ALIASES[key] || key;
};
const DEFAULT_FROM_CITY = "delhi"; // a page without a start point searches from Delhi (frontend DEFAULT_FROM)

// Public: GET /rental-special/match?from={address}&to={address}
// -> { data: { path } } for the live special page whose saved route has the
// same cities, else { data: null }. Pages with a permalink win over landing
// pages, then the oldest. Read only; used by the rental search box to open
// that page instead of the generic /rental/cab-search.
export const matchSpecialPage = async (req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    const from = cityKey(typeof req.query.from === "string" ? req.query.from : "");
    const to = cityKey(typeof req.query.to === "string" ? req.query.to : "");
    if (!from || !to) return res.status(200).json({ success: true, data: null });
    const pages = await RentalSpecialPage.find({ status: "active", "searchTo.address": { $nin: [null, ""] } })
      .select("specialType subCategory slug searchFrom searchTo")
      .populate("specialType", "slug status")
      .populate("subCategory", "slug status")
      .sort({ createdAt: 1 })
      .lean();
    const live = pages.filter(
      (p) =>
        p.specialType?.status === "active" &&
        (!p.subCategory || p.subCategory.status === "active") &&
        (cityKey(p.searchFrom?.address) || DEFAULT_FROM_CITY) === from &&
        cityKey(p.searchTo?.address) === to,
    );
    const best = live.find((p) => p.slug) || live[0];
    res.status(200).json({ success: true, data: best ? { path: specialPath(best) } : null });
  } catch {
    serverError(res);
  }
};

/* ------------------------------------------------- vehicle-type guard */

// Runs before the existing vehicle-type create / update (registered in
// masterData.routes.js ahead of them): refuses a vehicle type name whose slug
// a special type already uses, so /rental/{slug} can't belong to both. It
// only reads; anything unexpected (no name, a database error) simply passes
// on to the existing handler unchanged.
export const refuseSpecialTypeName = async (req, res, next) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name : "";
    const slug = toSlug(name);
    if (slug && (await RentalSpecialType.exists({ slug }))) {
      return res.status(409).json({
        success: false,
        message: "A special type already uses this name. Please choose another name.",
      });
    }
  } catch {
    // fall through to the existing handler
  }
  return next();
};
