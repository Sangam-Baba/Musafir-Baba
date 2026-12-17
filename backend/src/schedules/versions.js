import mongoose from "mongoose";
import { ContentVersion, MAX_VERSIONS_PER_ITEM } from "../models/ContentVersion.js";

// Save a full copy of `doc` before it is changed, then trim to the newest
// MAX_VERSIONS_PER_ITEM copies for that item.
export async function saveVersion({ module, doc, kind, changedBy = null, scheduleId = null, changedFields = [], title = "", at = new Date() }) {
  const version = await ContentVersion.create({
    module,
    targetId: doc._id,
    targetTitle: title,
    snapshot: JSON.parse(JSON.stringify(doc)),
    kind,
    changedBy,
    scheduleId,
    changedFields,
    savedAt: at,
  });
  const extra = await ContentVersion.find({ module, targetId: doc._id })
    .sort({ savedAt: -1, _id: -1 })
    .skip(MAX_VERSIONS_PER_ITEM)
    .select("_id")
    .lean();
  if (extra.length) await ContentVersion.deleteMany({ _id: { $in: extra.map((v) => v._id) } });
  return version;
}

export async function listVersions(module, targetId) {
  if (!mongoose.isValidObjectId(targetId)) return [];
  return ContentVersion.find({ module, targetId }).sort({ savedAt: -1, _id: -1 }).limit(MAX_VERSIONS_PER_ITEM).lean();
}
