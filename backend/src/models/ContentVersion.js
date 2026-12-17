import mongoose from "mongoose";

// A full copy of an item's content, saved just before a scheduled change (or,
// later, a restore) replaces it. Only the newest MAX_VERSIONS_PER_ITEM copies
// per item are kept. Part of scheduled publishing; no existing model changed.
export const MAX_VERSIONS_PER_ITEM = 10;

const actorSchema = new mongoose.Schema(
  {
    id: { type: mongoose.Schema.Types.ObjectId, default: null },
    name: { type: String, default: "" },
    role: { type: String, default: "" },
  },
  { _id: false }
);

const contentVersionSchema = new mongoose.Schema(
  {
    module: { type: String, required: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
    targetTitle: { type: String, default: "" },
    // The item exactly as it was before the change.
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    // Why the copy was taken, e.g. "before-scheduled-change".
    kind: { type: String, required: true },
    // The change that replaced this content: who made it and which schedule.
    changedBy: { type: actorSchema, default: null },
    scheduleId: { type: mongoose.Schema.Types.ObjectId, default: null },
    changedFields: { type: [String], default: [] },
    savedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

contentVersionSchema.index({ module: 1, targetId: 1, savedAt: -1 });

export const ContentVersion = mongoose.model("ContentVersion", contentVersionSchema);
