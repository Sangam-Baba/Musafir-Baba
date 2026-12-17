import mongoose from "mongoose";

// A permanent record of every restore of a saved copy (who, when, which copy,
// the email they typed to confirm, which fields changed). Never trimmed, unlike
// the saved copies themselves. Part of scheduled publishing; no existing model
// changed.
const actorSchema = new mongoose.Schema(
  {
    id: { type: mongoose.Schema.Types.ObjectId, default: null },
    name: { type: String, default: "" },
    role: { type: String, default: "" },
  },
  { _id: false }
);

const contentRestoreSchema = new mongoose.Schema(
  {
    module: { type: String, required: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
    targetTitle: { type: String, default: "" },
    // The copy that was put back.
    versionId: { type: mongoose.Schema.Types.ObjectId, required: true },
    versionSavedAt: { type: Date, default: null },
    // A copy of the content as it was just before the restore (can itself be restored).
    backupVersionId: { type: mongoose.Schema.Types.ObjectId, default: null },
    restoredBy: { type: actorSchema, required: true },
    // The sign-in email the person typed to confirm (checked against their account).
    confirmedEmail: { type: String, default: "" },
    changedFields: { type: [String], default: [] },
    note: { type: String, default: "" },
    ipAddress: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    restoredAt: { type: Date, required: true },
  },
  { timestamps: true }
);

contentRestoreSchema.index({ module: 1, targetId: 1, restoredAt: -1 });

export const ContentRestore = mongoose.model("ContentRestore", contentRestoreSchema);
