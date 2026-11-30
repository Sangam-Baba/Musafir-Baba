import { Batch } from "../models/Batch.js";
import { Package } from "../models/Package.js";
import mongoose from "mongoose";

// ?package={id} (sent by the package edit screen): attach the new batch(es)
// to that package at once, so they no longer depend on the package form being
// saved afterwards (and a stale form or pending edit can't drop them).
// Without it nothing changes (the new-package screen links on create).
const linkToPackage = async (req, ids) => {
  const packageId = req.query.package;
  if (!packageId || !mongoose.Types.ObjectId.isValid(packageId) || !ids.length) return;
  await Package.updateOne({ _id: packageId }, { $addToSet: { batch: { $each: ids } } });
};

const createBatch = async (req, res) => {
  try {
    if (Array.isArray(req.body)) {
      const batches = req.body;
      for (const batch of batches) {
        if (
          !batch.name ||
          !batch.startDate ||
          !batch.endDate ||
          batch.quad === undefined ||
          batch.triple === undefined ||
          batch.double === undefined ||
          batch.child === undefined
        ) {
          return res
            .status(400)
            .json({ success: false, message: "All fields are required for all batches" });
        }
      }
      const createdBatches = await Batch.insertMany(batches);
      await linkToPackage(req, createdBatches.map((b) => b._id));
      return res.status(201).json({
        success: true,
        message: "Batches created successfully",
        data: createdBatches,
      });
    }

    const { name, startDate, endDate, quad, triple, double, child } = req.body;
    if (
      !name ||
      !startDate ||
      !endDate ||
      quad === undefined ||
      triple === undefined ||
      double === undefined ||
      child === undefined
    ) {
      return res
        .status(400)
        .json({ success: false, message: "All fields are required" });
    }
    const batch = new Batch({
      name,
      startDate,
      endDate,
      quad,
      triple,
      double,
      child,
      ...req.body,
    });
    await batch.save();
    await linkToPackage(req, [batch._id]);
    res.status(201).json({
      success: true,
      message: "Batch created successfully",
      data: batch,
    });
  } catch (error) {
    console.log("batch creation failed: ", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const updateBatch = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const batch = await Batch.findByIdAndUpdate(id, req.body, { new: true });
    if (!batch) {
      return res
        .status(404)
        .json({ success: false, message: "Batch not found" });
    }
    res.status(200).json({
      success: true,
      message: "Batch updated successfully",
      data: batch,
    });
  } catch (error) {
    console.log("batch update failed: ", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const deleteBatch = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const batch = await Batch.findByIdAndDelete(id);
    if (!batch) {
      return res
        .status(404)
        .json({ success: false, message: "Batch not found" });
    }
    // and from every package that listed it (a deleted batch can't be shown)
    await Package.updateMany({ batch: batch._id }, { $pull: { batch: batch._id } });
    res.status(200).json({
      success: true,
      message: "Batch deleted successfully",
      data: batch,
    });
  } catch (error) {
    console.log("batch delete failed: ", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const getAllBatch = async (req, res) => {
  try {
    const batches = await Batch.find();
    if (!batches) {
      return res
        .status(404)
        .json({ success: false, message: "Batch not found" });
    }
    res.status(200).json({
      success: true,
      message: "Batch fetched successfully",
      data: batches,
    });
  } catch (error) {
    console.log("batch getting failed: ", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const getBatchById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const batch = await Batch.findById(id);
    if (!batch) {
      return res
        .status(404)
        .json({ success: false, message: "Batch not found" });
    }
    res.status(200).json({
      success: true,
      message: "Batch fetched successfully",
      data: batch,
    });
  } catch (error) {
    console.log("batch getting failed: ", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const getBatchByIds = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !ids.length) {
      return res.status(400).json({ success: false, message: "Invalid Ids" });
    }
    const batches = await Batch.find({ _id: { $in: ids } })
      .select("_id name startDate endDate")
      .lean()
      .exec();
    if (!batches) {
      return res
        .status(404)
        .json({ success: false, message: "Batch not found" });
    }
    res.status(200).json({
      success: true,
      message: "Batch fetched successfully",
      data: batches,
    });
  } catch (error) {
    console.log("batch getting by Ids failed: ", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const duplicateBatch = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid Id" });
    }
    const batch = await Batch.findById(id);
    if (!batch) {
      return res
        .status(404)
        .json({ success: false, message: "Batch not found" });
    }
    const newBatch = await Batch.create({
      ...batch.toObject(),
      _id: undefined,
      name: `${batch.name} (Copy)`,
      createdAt: undefined,
      updatedAt: undefined,
    });
    await linkToPackage(req, [newBatch._id]);
    res.status(200).json({
      success: true,
      message: "Batch duplicated successfully",
      data: newBatch,
    });
  } catch (error) {
    console.log("Duplicate batch creation failed", error.message);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};
export {
  createBatch,
  updateBatch,
  getAllBatch,
  deleteBatch,
  getBatchById,
  getBatchByIds,
  duplicateBatch,
};
