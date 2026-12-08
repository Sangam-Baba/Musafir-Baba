import mongoose from "mongoose";
import { NavMenuItem } from "../models/navMenu.js";

const EDITABLE = ["label", "href", "icon", "isActive", "columns", "promo", "viewAll"];

const pickEditable = (body = {}) => {
  const out = {};
  for (const key of EDITABLE) if (key in body) out[key] = body[key];
  return out;
};

const validationMessage = (error) =>
  error?.name === "ValidationError"
    ? Object.values(error.errors)
        .map((e) => e.message)
        .join(", ")
    : null;

// Public: what the website navbar renders. Fetched server-side by Next.js
// and cached there (tag "nav-menu"), so this isn't hit per page view.
export const getPublicNavMenu = async (_req, res) => {
  try {
    const items = await NavMenuItem.find({ isActive: true })
      .sort({ order: 1, createdAt: 1 })
      .select("label href icon columns promo viewAll")
      .lean();
    res.status(200).json({ success: true, data: items });
  } catch (error) {
    console.log("Nav menu fetch failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// Admin: every item, including hidden ones.
export const getAllNavMenu = async (_req, res) => {
  try {
    const items = await NavMenuItem.find().sort({ order: 1, createdAt: 1 }).lean();
    res.status(200).json({ success: true, data: items });
  } catch (error) {
    console.log("Nav menu admin fetch failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const getNavMenuById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const item = await NavMenuItem.findById(id).lean();
    if (!item) return res.status(404).json({ success: false, message: "Menu item not found" });
    res.status(200).json({ success: true, data: item });
  } catch (error) {
    console.log("Nav menu get by id failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const createNavMenuItem = async (req, res) => {
  try {
    const last = await NavMenuItem.findOne().sort({ order: -1 }).select("order").lean();
    const item = await NavMenuItem.create({
      ...pickEditable(req.body),
      order: (last?.order ?? -1) + 1,
    });
    res.status(201).json({ success: true, data: item });
  } catch (error) {
    const msg = validationMessage(error);
    if (msg) return res.status(400).json({ success: false, message: msg });
    console.log("Nav menu create failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const updateNavMenuItem = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const item = await NavMenuItem.findByIdAndUpdate(
      id,
      { $set: pickEditable(req.body) },
      { new: true, runValidators: true }
    );
    if (!item) return res.status(404).json({ success: false, message: "Menu item not found" });
    res.status(200).json({ success: true, data: item });
  } catch (error) {
    const msg = validationMessage(error);
    if (msg) return res.status(400).json({ success: false, message: msg });
    console.log("Nav menu update failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

export const deleteNavMenuItem = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const item = await NavMenuItem.findByIdAndDelete(id);
    if (!item) return res.status(404).json({ success: false, message: "Menu item not found" });
    res.status(200).json({ success: true, message: "Menu item deleted" });
  } catch (error) {
    console.log("Nav menu delete failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

// Body: { ids: [id, id, ...] } in the new display order.
export const reorderNavMenu = async (req, res) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || !ids.every((id) => mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({ success: false, message: "ids must be a list of item ids" });
    }
    await NavMenuItem.bulkWrite(
      ids.map((id, index) => ({
        updateOne: { filter: { _id: id }, update: { $set: { order: index } } },
      }))
    );
    res.status(200).json({ success: true, message: "Order saved" });
  } catch (error) {
    console.log("Nav menu reorder failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};
